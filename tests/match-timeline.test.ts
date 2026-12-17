import assert from 'node:assert/strict'
import { matchData, matchIsLive, SOCCERTRACK_ATTRIBUTION } from '../src/data/match'
import {
  eventTimeSeconds,
  formatClock,
  formatStoppageClock,
  formatTimelineClock,
  formatTimelineClockParts,
  matchClockBounds,
  matchSecondsToTimeline,
  timelineToMatchSeconds,
} from '../src/lib/match-state'
import {
  LiveMatchFeed,
  PLAYBACK_SPEEDS,
  advanceReplayTime,
  clampReplayTime,
  staticLiveSnapshot,
  staticRecordedSnapshot,
} from '../src/lib/match/live'
import { buildFactSheet } from '../src/lib/analytics'
import { getMomentumAnalytics, getTerritoryControl } from '../src/lib/momentum'
import { getPressingAnalytics, getPressingWindowAnalytics } from '../src/lib/pressing'
import { getTurnoverAnalytics } from '../src/lib/turnovers'
import { getPassNetwork } from '../src/lib/pass-network'
import { getRecordedBallActionsAnalytics, getSpatialOccupationAnalytics } from '../src/lib/soccertrack'
import { resolveTacticalContext } from '../src/lib/workspaces/context'
import { MemoryWorkspaceRepository } from '../src/lib/workspaces/repository'
import { resolveAndGenerateWorkspace, saveWorkspaceRecord } from '../src/lib/workspaces/service'
import {
  closeSqliteConnections,
  deleteRecentQuestion,
  getProviderOptions,
  getProviderSupportQuestions,
  listRecentQuestions,
  saveRecentQuestion,
  seedProviderOptions,
} from '../src/lib/workspaces/sqlite-store'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mockWorkspaceProvider } from '../src/lib/workspaces/providers/mock'
import { validateOpenUILang } from '../src/lib/workspaces/parser'
import { buildInsightModelMessages, buildInspectionInsightContext, buildMockInspectionInsights } from '../src/lib/inspection-insights'
import manifestJson from '../src/data/soccertrack/manifest.json'

const EXPECTED_ATTRIBUTION =
  'SoccerTrack v2 — A Full-Pitch Panoramic Video Dataset for Game State Reconstruction and Ball Action Spotting. Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: https://atomscott.github.io/SoccerTrack-v2/ Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/ Changes: Selected match annotations were filtered, sampled and transformed into a local replay format for TOUCHLINE. Original identifiers and source timestamps are preserved where applicable.'

const clock = matchData.clock
const bounds = matchClockBounds(clock)

async function main() {
  /* 0. Dataset provenance, attribution and manifest-driven selection. */
  assert.equal(matchData.id, '117093')
  assert.equal(matchData.provenance?.source, 'soccertrack-v2')
  assert.equal(SOCCERTRACK_ATTRIBUTION, EXPECTED_ATTRIBUTION)
  assert.equal(matchData.provenance?.attribution, EXPECTED_ATTRIBUTION)
  assert.equal(matchData.replay?.attribution, EXPECTED_ATTRIBUTION)
  const manifest = manifestJson as unknown as { selectedMatchId: string; attribution: string; matches: Array<{ matchId: string; prepared: boolean; bas: { available: boolean }; gsr: { firstHalf: { available: boolean }; secondHalf: { available: boolean } } }> }
  assert.equal(manifest.attribution, EXPECTED_ATTRIBUTION)
  assert.equal(manifest.selectedMatchId, '117093')
  assert.equal(manifest.matches.length, 10)
  assert.equal(manifest.matches.filter((m) => m.prepared).length, 1)
  assert.equal(manifest.matches.find((m) => m.matchId === '117093')?.prepared, true)
  const selectedManifest = manifest.matches.find((m) => m.matchId === '117093')!
  assert.equal(selectedManifest.bas.available, true)
  assert.equal(selectedManifest.gsr.firstHalf.available, true)
  assert.equal(selectedManifest.gsr.secondHalf.available, true)
  assert.equal(matchData.events.length, 2252)
  assert.equal(matchData.replay?.halves[0].sampleRateHz, 5)
  assert.equal(matchData.players.length, 41)
  assert.ok(matchData.events.every((e) => e.bas != null))
  assert.ok(matchData.events.some((e) => e.actionLocation != null))
  assert.ok(matchData.events.every((e) => e.x === undefined && e.y === undefined))

  /* 1. Football clock, stoppage time, HT boundary and dynamic duration. */
  assert.equal(bounds.firstHalfRegularEnd, 45 * 60)
  assert.equal(bounds.firstHalfEnd, 45 * 60 + 6)
  assert.equal(bounds.secondHalfRegularEnd, bounds.firstHalfEnd + 45 * 60)
  assert.equal(bounds.fullTimeSeconds, bounds.secondHalfRegularEnd + 119)
  assert.equal(bounds.fullTimeSeconds, 5525)
  assert.equal(bounds.engineDurationSeconds, 5519)
  assert.equal(formatStoppageClock(45, 135), '45+02:15')
  assert.equal(formatStoppageClock(90, 272), '90+04:32')
  assert.equal(formatTimelineClock(2700, clock), '45:00')
  assert.equal(formatTimelineClock(2703, clock), '45+00:03')
  assert.equal(formatTimelineClock(bounds.firstHalfEnd + 15 * 60, clock), '60:00')
  assert.equal(formatTimelineClock(bounds.secondHalfRegularEnd, clock), '90:00')
  assert.equal(formatTimelineClock(bounds.secondHalfRegularEnd + 90, clock), '90+01:30')
  assert.equal(formatTimelineClock(bounds.fullTimeSeconds, clock), '90+01:59')
  assert.equal(formatClock(bounds.engineDurationSeconds), '90+01:59')

  // Live stoppage clocks expose regulation time and elapsed added time separately.
  assert.deepEqual(formatTimelineClockParts(2700, clock), { regulation: '45:00', added: null })
  assert.deepEqual(formatTimelineClockParts(2703, clock), { regulation: '45:00', added: '00:03' })
  assert.deepEqual(formatTimelineClockParts(5425, clock), { regulation: '90:00', added: '00:19' })
  assert.deepEqual(formatTimelineClockParts(bounds.fullTimeSeconds, clock), { regulation: '90:00', added: '01:59' })

  /* Mapping round-trip for the regular second half and second-half stoppage. */
  assert.equal(matchSecondsToTimeline(2700, clock), bounds.firstHalfEnd)
  assert.equal(timelineToMatchSeconds(bounds.secondHalfRegularEnd, clock), 5400)
  assert.equal(timelineToMatchSeconds(bounds.fullTimeSeconds, clock), 5519)
  assert.equal(matchSecondsToTimeline(5519, clock), bounds.fullTimeSeconds)

  /* 2. Live provider: regular time does not finalize; second-half stoppage continues;
   * provider-confirmed finalization is idempotent and preserves the recorded final timestamp. */
  let now = 5_000_000
  const feed = new LiveMatchFeed({ clock, now: () => now })
  const s0 = feed.getSnapshot()
  assert.equal(s0.matchClockSeconds, 5160)
  assert.equal(s0.processedThroughSeconds, 5152)
  assert.equal(s0.timelineSeconds, 5166)
  assert.equal(s0.period, 'second-half')
  assert.equal(s0.finalised, false)
  assert.equal(s0.running, true)
  assert.equal(s0.timelineDurationSeconds, 5525)
  assert.equal(staticLiveSnapshot(matchData.durationSeconds, 86 * 60, 8, clock).processedTimelineSeconds, 5158)

  // Reach 90:00 regular time: match continues, not finalised.
  now += 240_000
  const s90 = feed.getSnapshot()
  assert.equal(s90.matchClockSeconds, 5400)
  assert.equal(formatClock(s90.matchClockSeconds), '90:00')
  assert.equal(s90.period, 'second-half')
  assert.equal(s90.finalised, false)
  assert.equal(s90.running, true)
  assert.equal(s90.processedThroughSeconds, 5392)
  assert.equal(formatClock(s90.processedThroughSeconds), '89:52')

  // Continue past 90:00: tracking/data continues into second-half stoppage (not truncated).
  now += 60_000
  const sStoppage = feed.getSnapshot()
  assert.equal(sStoppage.matchClockSeconds, 5460)
  assert.equal(formatClock(sStoppage.matchClockSeconds), '90+01:00')
  assert.equal(sStoppage.processedThroughSeconds, 5452)
  assert.ok(sStoppage.processedTimelineSeconds > bounds.secondHalfRegularEnd)
  assert.equal(sStoppage.finalised, false)
  assert.equal(sStoppage.period, 'second-half')
  assert.equal(sStoppage.running, true)

  // Provider-confirmed full-time at recorded final timestamp 91:59 match clock (timeline 90+01:59).
  now += 59_000
  const sFull = feed.getSnapshot()
  assert.equal(sFull.timelineSeconds, bounds.fullTimeSeconds)
  assert.equal(sFull.matchClockSeconds, 5519)
  assert.equal(formatClock(sFull.matchClockSeconds), '90+01:59')
  assert.equal(sFull.processedThroughSeconds, 5519)
  assert.equal(sFull.processedTimelineSeconds, bounds.fullTimeSeconds)
  assert.equal(sFull.period, 'full-time')
  assert.equal(sFull.finalised, true)
  assert.equal(sFull.running, false)

  // Duplicate finalization is impossible: further clock movement keeps identical final state.
  now += 300_000
  const sFullAgain = feed.getSnapshot()
  assert.deepEqual(sFullAgain, sFull)

  // Without provider finalisation metadata the match is never declared finished.
  const { finalisation: _omitted, ...clockWithoutFinalisation } = clock
  let noFinalNow = 1_000_000
  const noFinalFeed = new LiveMatchFeed({ clock: clockWithoutFinalisation, initialClockSeconds: 90 * 60 + 4 * 60, now: () => noFinalNow })
  noFinalNow += 120_000
  const noFinal = noFinalFeed.getSnapshot()
  assert.equal(noFinal.finalised, false)
  assert.notEqual(noFinal.period, 'full-time')

  /* 3. Half-time break is a period boundary: first-half stoppage plays, HT holds,
   * then second half resumes from the same timeline boundary. */
  let htNow = 8_000_000
  const htFeed = new LiveMatchFeed({ clock, initialClockSeconds: 44 * 60 + 59, now: () => htNow })
  const h0 = htFeed.getSnapshot()
  assert.equal(formatTimelineClock(h0.timelineSeconds, clock), '44:59')
  htNow += 1_000
  const h1 = htFeed.getSnapshot()
  assert.equal(h1.period, 'first-half')
  assert.equal(formatTimelineClock(h1.timelineSeconds, clock), '45:00')
  htNow += 5_000 // 6s total elapsed: still in first-half stoppage
  const hStop = htFeed.getSnapshot()
  assert.equal(hStop.period, 'first-half')
  assert.equal(hStop.running, true)
  assert.equal(formatTimelineClock(hStop.timelineSeconds, clock), '45+00:05')
  htNow += 1_000 // 7s total: first-half stoppage (6s) elapsed -> HT boundary
  const hHT = htFeed.getSnapshot()
  assert.equal(hHT.period, 'half-time')
  assert.equal(hHT.running, false)
  assert.equal(hHT.timelineSeconds, bounds.firstHalfEnd)
  assert.equal(hHT.finalised, false)
  assert.equal(formatStoppageClock(45, clock.firstHalfStoppage.actualSeconds), '45+00:06')
  // Still in the break before the second half starts.
  htNow += 60_000
  const hHT2 = htFeed.getSnapshot()
  assert.equal(hHT2.period, 'half-time')
  assert.equal(hHT2.timelineSeconds, bounds.firstHalfEnd)
  // After the 15-minute provider break, second half resumes from 45:00.
  htNow += (15 * 60 - 60) * 1000
  const h2 = htFeed.getSnapshot()
  assert.equal(h2.period, 'second-half')
  assert.equal(h2.running, true)
  assert.equal(formatTimelineClock(h2.timelineSeconds, clock), '45:00')
  htNow += 2_000
  const h3 = htFeed.getSnapshot()
  assert.equal(formatTimelineClock(h3.timelineSeconds, clock), '45:02')

  /* 4. Playback helpers: rates and clamps. */
  assert.deepEqual([...PLAYBACK_SPEEDS], [1, 2, 4])
  assert.equal(clampReplayTime(9999, 3000, 5400), 3000)
  assert.equal(clampReplayTime(-5, 3000, 5400), 0)
  assert.equal(advanceReplayTime(100, 1, 1, 3000, 5400).time, 101)
  assert.equal(advanceReplayTime(100, 1, 2, 3000, 5400).time, 102)
  assert.equal(advanceReplayTime(100, 1, 4, 3000, 5400).time, 104)
  assert.deepEqual(advanceReplayTime(2999, 1, 4, 3000, 5400), { time: 3000, reachedEdge: true })

  /* 5. Analysis scope boundaries: all analytics use the exact requested window. */
  const first30 = getPressingWindowAnalytics(matchData, 'home', 1800, 0)
  assert.equal(first30.fromSeconds, 0)
  assert.equal(first30.toSeconds, 1800)
  assert.ok(first30.samples > 0 && first30.heat.length > 0)
  assert.ok(first30.actions.every((a) => a.timeSeconds >= 0 && a.timeSeconds <= 1800))
  assert.ok(first30.recoveries.every((p) => p.timeSeconds >= 0 && p.timeSeconds <= 1800))

  const range = getPressingWindowAnalytics(matchData, 'home', 1800, 1200)
  assert.ok(range.actions.every((a) => a.timeSeconds >= 1200 && a.timeSeconds <= 1800))
  assert.ok(range.recoveries.every((p) => p.timeSeconds >= 1200 && p.timeSeconds <= 1800))
  assert.notEqual(range.samples, first30.samples)

  const empty = getPressingWindowAnalytics(matchData, 'home', 1800, 1800)
  assert.equal(empty.samples, 0)
  assert.equal(empty.pressureRate, null)
  assert.equal(empty.highPressShare, null)
  assert.equal(empty.heat.length, 0)
  assert.equal(empty.actions.length, 0)
  assert.equal(empty.recoveries.length, 0)

  // Non-30-second-aligned bounds are not truncated to buckets.
  const nonBucketWindow = getPressingWindowAnalytics(matchData, 'home', 1565, 0)
  assert.equal(nonBucketWindow.toSeconds, 1565)
  assert.ok(nonBucketWindow.recoveries.every((p) => p.timeSeconds <= 1565))
  const momentum = getMomentumAnalytics(matchData, 1565, 1000)
  assert.equal(momentum.endSeconds, 1565)
  assert.ok(momentum.bins.length > 0)
  assert.ok(momentum.bins.every((b) => b.startSeconds >= 1000 && b.endSeconds <= 1565))
  assert.equal(momentum.bins[momentum.bins.length - 1].endSeconds, 1565)
  const territory = getTerritoryControl(matchData, 1565, 1000)
  assert.equal(territory.endSeconds, 1565)
  assert.ok(territory.zones.every((z) => z.samples === 0 || (z.sampleTimeSeconds >= 1000 && z.sampleTimeSeconds <= 1565)))
  const turnovers = getTurnoverAnalytics(matchData, 'home', 1565, 1000)
  assert.equal(turnovers.endSeconds, 1565)
  assert.ok([...turnovers.lost.cells, ...turnovers.won.cells].every((c) => c.sampleTimeSeconds >= 1000 && c.sampleTimeSeconds <= 1565))
  assert.equal(getPassNetwork(matchData, 'home', 1565, 1000).endSeconds, 1565)
  const pressingComparison = getPressingAnalytics(matchData, 'home', 1800, 1200)
  assert.equal(pressingComparison.firstHalf.startSeconds, 1200)
  assert.equal(pressingComparison.firstHalf.endSeconds, 1800)
  assert.equal(pressingComparison.secondHalf.minutes, 0)

  const factSheet = buildFactSheet(matchData, 1800, { fromSeconds: 0, toSeconds: 1800, kind: 'range' })
  assert.ok(factSheet.events.length > 0)
  assert.ok(factSheet.events.every((e) => {
    const source = matchData.events.find((ev) => ev.id === e.id)
    return source != null && eventTimeSeconds(source) <= 1800
  }))
  assert.ok(factSheet.evidenceMoments.every((m) => m.timeSeconds <= 1800))
  assert.ok(factSheet.dataset != null)
  assert.equal(factSheet.dataset?.matchId, '117093')
  assert.ok((factSheet.dataset?.limitations.length ?? 0) > 0)

  /* 6. Query A — first-half spatial occupation from actual pitch-space tracking. */
  const queryA = 'How did both teams occupy space across the pitch during the first half?'
  const queryBText = 'Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?'
  assert.deepEqual(getProviderSupportQuestions('mock', 'en'), [queryA, queryBText])
  assert.deepEqual(getProviderSupportQuestions('openui', 'en'), [queryA, queryBText])
  assert.equal(getProviderOptions('mock', 'en').suggestions.length, 2)
  assert.equal(getProviderOptions('openui', 'en').suggestions.length, 3)
  assert.ok(getProviderOptions('openui', 'en').suggestions.every((s) => Object.keys(s.information).length > 0))
  const spatial = getSpatialOccupationAnalytics(matchData, 0, 2700)
  assert.equal(spatial.available, true)
  assert.equal(spatial.frameCount, 13501)
  assert.ok(spatial.home.samples > 0 && spatial.away.samples > 0)
  assert.ok(spatial.home.cells.reduce((sum, c) => sum + c.count, 0) === spatial.home.samples)
  assert.ok(spatial.away.cells.reduce((sum, c) => sum + c.count, 0) === spatial.away.samples)
  assert.equal(spatial.blocks.length, 9)
  assert.ok(spatial.blocks.every((b) => b.home && b.away))

  const spatialContext = resolveTacticalContext(queryA, 5519, matchData, { fromSeconds: 0, toSeconds: 2700, kind: 'range' })
  assert.equal(spatialContext.intent, 'spatial-occupation')
  assert.ok(spatialContext.requiredCapabilities.includes('spatial-occupation'))
  assert.ok(spatialContext.requiredCapabilities.includes('spatial-over-time'))
  assert.ok(spatialContext.requiredCapabilities.includes('pitch'))
  assert.ok(spatialContext.relevantEvidenceIds.every((id) => id.startsWith('sp-117093')))
  assert.ok(spatialContext.scopeModifiers.some((m) => m.includes('not-possession')))

  const repo = new MemoryWorkspaceRepository()
  const opts = { repository: repo, provider: mockWorkspaceProvider, providerId: 'mock' as const, data: matchData }
  const workspaceA = await resolveAndGenerateWorkspace({ question: queryA, processedThroughSeconds: 5519, locale: 'en' }, opts)
  assert.deepEqual(workspaceA.workspace.analysisScope, { fromSeconds: 0, toSeconds: 2700, kind: 'range' })
  assert.equal(workspaceA.workspace.intent, 'spatial-occupation')
  assert.equal(workspaceA.workspace.definition.missingCapabilities.length, 0)
  for (const name of ['TacticalPitch', 'TeamSpatialOccupationMap', 'SpatialOccupationOverTime', 'EvidenceList']) {
    assert.ok(workspaceA.workspace.definition.components.includes(name), `Query A must include ${name}`)
  }
  assert.ok(workspaceA.workspace.definition.source.includes('not possession'))
  assert.equal(validateOpenUILang(workspaceA.workspace.definition.source).valid, true)
  assert.ok(workspaceA.resolvedContext.relevantEvidenceIds.every((id) => {
    const moment = matchData.evidenceMoments.find((m) => m.id === id)
    return moment != null && moment.kind === 'spatial-occupation' && moment.timeSeconds >= 0 && moment.timeSeconds <= 2700
  }))

  /* 7. Query B — recorded BAS ball actions, original timestamps and honest limitations. */
  const queryB = 'Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?'
  const actions = getRecordedBallActionsAnalytics(matchData, 0, 5519)
  assert.equal(actions.available, true)
  assert.equal(actions.total, 2252)
  assert.equal(actions.linkedLocations, 2244)
  assert.deepEqual(actions.keyCounts, { pass: 951, drive: 889, cross: 45, shot: 23 })
  assert.equal(actions.players[0]?.number, 49)
  assert.equal(actions.players[0]?.count, 157)
  assert.ok(actions.actions.every((a) => a.half === 1 || a.half === 2))
  assert.ok(actions.actions.some((a) => a.linkedLocation != null))
  assert.ok(actions.actions.every((a) => {
    const event = matchData.events.find((e) => e.id === a.id)
    return event != null && event.x === undefined && event.y === undefined && event.bas?.gameTime != null
  }))

  const ballContext = resolveTacticalContext(queryB, 5519, matchData, { fromSeconds: 0, toSeconds: 5519, kind: 'match-to-cutoff' })
  assert.equal(ballContext.intent, 'recorded-ball-actions')
  assert.ok(ballContext.requiredCapabilities.includes('action-timeline'))
  assert.ok(ballContext.requiredCapabilities.includes('player-action-summary'))
  assert.ok(ballContext.requiredCapabilities.includes('action-type-distribution'))
  assert.ok(ballContext.scopeModifiers.some((m) => m.includes('no-ball-positions')))

  const workspaceB = await resolveAndGenerateWorkspace({ question: queryB, processedThroughSeconds: 5519, locale: 'en' }, opts)
  assert.deepEqual(workspaceB.workspace.analysisScope, { fromSeconds: 0, toSeconds: 5519, kind: 'match-to-cutoff' })
  assert.equal(workspaceB.workspace.intent, 'recorded-ball-actions')
  assert.equal(workspaceB.workspace.definition.missingCapabilities.length, 0)
  for (const name of ['TacticalPitch', 'ActionTimeline', 'PlayerActionSummary', 'ActionTypeDistribution', 'EvidenceList']) {
    assert.ok(workspaceB.workspace.definition.components.includes(name), `Query B must include ${name}`)
  }
  assert.ok(workspaceB.workspace.definition.source.includes('"recorded-actions"'))
  assert.ok(workspaceB.workspace.definition.source.includes('No ball positions, pass recipients, pass networks, xG or PPDA are inferred.'))
  assert.equal(validateOpenUILang(workspaceB.workspace.definition.source).valid, true)
  assert.ok(workspaceB.resolvedContext.relevantEvidenceIds.length > 0)
  assert.ok(workspaceB.resolvedContext.relevantEvidenceIds.every((id) => {
    const event = matchData.events.find((e) => e.id === id)
    return event != null && eventTimeSeconds(event) >= 0 && eventTimeSeconds(event) <= 5519
  }))

  /* 8. Legacy unsupported synthetic questions return an honest unsupported error, never fabricated data. */
  await assert.rejects(
    resolveAndGenerateWorkspace({ question: 'Where are we creating our most dangerous chances?', processedThroughSeconds: 5519, locale: 'en' }, {
      repository: new MemoryWorkspaceRepository(),
      provider: mockWorkspaceProvider,
      providerId: 'mock',
      data: matchData,
    }),
    (error: unknown) => (error as { code?: string }).code === 'UNSUPPORTED_QUESTION',
  )

  /* 8a. Natural territory and player/midfield questions map to real SoccerTrack v2 investigations;
        turnover/possession-loss questions without an equivalent stay honest fallbacks. */
  const optionA = resolveTacticalContext(
    'Which team is controlling the central areas, and how has that changed throughout the match?',
    5519,
    matchData,
  )
  assert.equal(optionA.intent, 'spatial-occupation')
  const optionB = resolveTacticalContext(
    'Where are we losing possession, and what happens immediately after each turnover?',
    5519,
    matchData,
  )
  assert.equal(optionB.isFallback, true)
  const optionC = resolveTacticalContext(
    'Which players are driving our midfield progression, and how are they connecting the team?',
    5519,
    matchData,
  )
  assert.equal(optionC.intent, 'recorded-ball-actions')
  const spatialFact = buildFactSheet(matchData, 5519, { fromSeconds: 0, toSeconds: 2700, kind: 'range' }).dataset?.spatialOccupation
  assert.ok(spatialFact != null)
  assert.ok(spatialFact.centralAreas.home.centralLaneShare >= 0 && spatialFact.centralAreas.home.centralLaneShare <= 100)
  assert.ok(spatialFact.centralAreas.away.centralZoneShare >= 0 && spatialFact.centralAreas.away.centralZoneShare <= 100)
  assert.ok(spatialFact.blocks.length > 0 && spatialFact.blocks[0]?.from && spatialFact.blocks[0]?.to)
  assert.ok(spatialFact.centralAreas.definition.includes('not possession'))

  /* 8b. Recorded (non-live) snapshot starts at zero with full data available; provider SQLite seed/recents work. */
  assert.equal(matchIsLive, false)
  const recordedSnapshot = staticRecordedSnapshot(clock)
  assert.equal(recordedSnapshot.recorded, true)
  assert.equal(recordedSnapshot.timelineSeconds, 0)
  assert.equal(recordedSnapshot.processedTimelineSeconds, bounds.fullTimeSeconds)
  assert.equal(recordedSnapshot.processedThroughSeconds, bounds.engineDurationSeconds)
  assert.equal(recordedSnapshot.finalised, false)
  const tempDir = mkdtempSync(join(tmpdir(), 'touchline-sqlite-'))
  try {
    seedProviderOptions('mock', {
      suggestions: [{ locale: 'en', question: 'Mock suggestion?', label: 'Mock suggestion', tag: 'MOCK', information: { intent: 'mock', info: 'seeded' } }],
      supportQuestions: [{ locale: 'en', question: 'Support option?', label: 'Support option', information: { intent: 'support' } }],
    }, tempDir)
    assert.equal(getProviderOptions('mock', 'en', tempDir).suggestions[0].information.info, 'seeded')
    assert.equal(getProviderOptions('mock', 'en', tempDir).supportQuestions.length, 1)
    saveRecentQuestion('mock', { id: 'r1', question: 'First question?', locale: 'en', askedAt: new Date().toISOString(), clockSeconds: 10 }, tempDir)
    saveRecentQuestion('mock', { id: 'r2', question: 'first question?', locale: 'en', askedAt: new Date().toISOString(), clockSeconds: 20, workspaceId: 'ws_1' }, tempDir)
    const recents = listRecentQuestions('mock', 'en', 12, tempDir)
    assert.equal(recents.length, 1)
    assert.equal(recents[0].id, 'r2')
    assert.equal(recents[0].workspaceId, 'ws_1')
    assert.equal(deleteRecentQuestion('mock', 'r2', tempDir), true)
    assert.equal(listRecentQuestions('mock', 'en', 12, tempDir).length, 0)
  } finally {
    closeSqliteConnections()
    rmSync(tempDir, { recursive: true, force: true })
  }

  /* 9. Repeated questions update one saved entry; explicit save is idempotent. */
  const dedupeRepo = new MemoryWorkspaceRepository()
  const dedupeOpts = { repository: dedupeRepo, provider: mockWorkspaceProvider, providerId: 'mock' as const, data: matchData }
  const firstB = await resolveAndGenerateWorkspace({ question: queryB, processedThroughSeconds: 4000, locale: 'en' }, dedupeOpts)
  const secondB = await resolveAndGenerateWorkspace({ question: queryB, processedThroughSeconds: 5519, locale: 'en' }, dedupeOpts)
  assert.equal(firstB.workspace.id, secondB.workspace.id)
  assert.equal(secondB.workspace.version, 2)
  assert.equal((await dedupeRepo.list({ matchId: '117093' })).length, 1)
  const manuallySaved = await saveWorkspaceRecord(secondB.workspace, dedupeRepo)
  assert.equal(manuallySaved.id, secondB.workspace.id)
  assert.equal((await dedupeRepo.list({ matchId: '117093' })).length, 1)

  /* 10. Inspect-moment insights (mock) are grounded and localized for snapshots and recorded actions. */
  const snapshotInsights = buildMockInspectionInsights(matchData, { timeSeconds: 216, evidenceId: 'sp-11709301' }, 'es')
  assert.ok(snapshotInsights.length >= 2 && snapshotInsights.length <= 3)
  assert.ok(snapshotInsights.every((insight) => insight.title.length > 0 && insight.detail.length > 0))
  const eventInsights = buildMockInspectionInsights(matchData, { timeSeconds: 64, eventId: 'e1170930005' }, 'en')
  assert.ok(eventInsights.length >= 2 && eventInsights.length <= 3)
  assert.ok(eventInsights.some((insight) => /recorded|action/i.test(insight.detail)))
  const insightMessages = buildInsightModelMessages(buildInspectionInsightContext(matchData, { timeSeconds: 216, evidenceId: 'sp-11709301' }, 'en'))
  assert.ok(insightMessages.some((message) => message.content.includes('JSON')))

  console.log('Match timeline, stoppage-time, finalization, analysis-scope, dedupe, insight and SoccerTrack query checks passed.')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
