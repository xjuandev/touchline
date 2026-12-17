import type { EvidenceKind, EvidenceMoment, MatchData, MatchEvent, Player, TeamId } from '../data/types'
import type { SelectedEvidenceFact } from './evidence'
import { clampScope, type AnalysisScope } from './temporal'
import { getRecordedBallActionsAnalytics, getSpatialOccupationAnalytics } from './soccertrack'
import {
  eventTimeSeconds,
  formatClock,
  isSecondHalf,
  phaseLabel,
  playerDistanceKm,
  playerDuelsWon,
  playerMaxSpeed,
  playerPassAccuracy,
  playerPasses,
  playerProgressivePasses,
  playerRating,
  playerSprints,
  possessionAtTime,
  scoreAtTime,
  statAtTime,
} from './match-state'

export interface PeriodSummary {
  goals: number
  shots: number
  corners: number
}

export interface MatchFactSheet {
  match: {
    home: string; away: string; score: string; clock: string; period: string
    homeAttacking: 'left' | 'right'; awayAttacking: 'left' | 'right'
    analysisScope: { from: string; to: string; fromSeconds: number; toSeconds: number; kind: string; windowMinutes?: number }
  }
  possession: [number, number]
  stats: Record<string, [number, number]>
  periods: { firstHalf: PeriodSummary; secondHalf: PeriodSummary }
  players: Array<{ id: string; name: string; number: number; team: TeamId; role: string; position: string; distanceKm: number; topSpeed: number; passAcc: number; sprints: number; passes: number; progressivePasses: number; duelsWon: number; rating: number }>
  events: Array<{ id: string; minute: number; type: string; team: TeamId; title: string; player: string; x?: number; y?: number }>
  evidenceMoments: Array<{ id: string; kind: EvidenceKind; clock: string; timeSeconds: number; eventId?: string; eventTitle?: string; playerIds: string[]; weight?: number }>
  /** Selected evidence for the resolved question (filled by the workspace service). */
  selectedEvidence: SelectedEvidenceFact[]
  /** Grounded SoccerTrack v2 replay facts inside the exact analysis scope (present for dataset-backed matches). */
  dataset?: {
    matchId: string
    dataset: string
    license: string
    attribution: string
    trackingSource: string
    basSource: string
    totalRecordedActionsInScope: number
    eventsInScope: number
    linkedActionLocations: number
    unattributedActions: number
    actionCountsByLabel: Record<string, number>
    keyActionCounts: { pass: number; drive: number; cross: number; shot: number }
    topPlayers: Array<{ label: string; team: string | null; number: number | null; count: number; byLabel: Record<string, number> }>
    spatialOccupation: {
      fromSeconds: number
      toSeconds: number
      frameCount: number
      cols: number
      rows: number
      home: {
        samples: number
        meanX: number | null
        meanY: number | null
        lengthM: number | null
        widthM: number | null
        centralLaneShare: number
        middleThirdShare: number
        centralZoneShare: number
      }
      away: {
        samples: number
        meanX: number | null
        meanY: number | null
        lengthM: number | null
        widthM: number | null
        centralLaneShare: number
        middleThirdShare: number
        centralZoneShare: number
      }
      centralAreas: {
        definition: string
        home: { centralLaneShare: number; middleThirdShare: number; centralZoneShare: number }
        away: { centralLaneShare: number; middleThirdShare: number; centralZoneShare: number }
      }
      blocks: Array<{
        fromSeconds: number
        toSeconds: number
        from: string
        to: string
        home: {
          samples: number
          meanX: number
          meanY: number
          lengthM: number
          widthM: number
          centralLaneShare: number
          centralZoneShare: number
        } | null
        away: {
          samples: number
          meanX: number
          meanY: number
          lengthM: number
          widthM: number
          centralLaneShare: number
          centralZoneShare: number
        } | null
      }>
    }
    limitations: string[]
  }
}

function isShot(e: MatchEvent) {
  return e.type === 'shot' || e.type === 'goal'
}

function summarizePeriod(data: MatchData, firstHalf: boolean): PeriodSummary {
  const events = data.events.filter((e) => (eventTimeSeconds(e) < 45 * 60) === firstHalf)
  return {
    goals: events.filter((e) => e.type === 'goal').length,
    shots: events.filter(isShot).length,
    corners: events.filter((e) => e.type === 'corner').length,
  }
}

export function periodComparison(data: MatchData) {
  return {
    firstHalf: summarizePeriod(data, true),
    secondHalf: summarizePeriod(data, false),
  }
}

export function buildFactSheet(data: MatchData, time: number, scopeInput?: AnalysisScope): MatchFactSheet {
  const scope = clampScope(scopeInput ?? { fromSeconds: 0, toSeconds: time, kind: 'match-to-cutoff' }, data.durationSeconds)
  const cutoff = Math.min(scope.toSeconds, time)
  const [homeGoals, awayGoals] = scoreAtTime(data, cutoff)
  const secondHalf = isSecondHalf(cutoff)
  const scopeFrom = scope.fromSeconds
  const cumulativeStat = (fullValue: number) => {
    const upTo = statAtTime(fullValue, cutoff, data.durationSeconds)
    const before = statAtTime(fullValue, scopeFrom, data.durationSeconds)
    return Math.max(0, upTo - before)
  }
  const linearStat = (fullValue: number, digits = 2) => {
    const factor = 0.1 ** digits
    const span = (value: number) => Math.round(fullValue * Math.min(1, value / data.durationSeconds) / factor) * factor
    return Math.max(0, Math.round((span(cutoff) - span(scopeFrom)) / factor) * factor)
  }
  const orderedEvents = [...data.events]
    .sort((a, b) => eventTimeSeconds(a) - eventTimeSeconds(b))
    .filter((e) => {
      const t = eventTimeSeconds(e)
      return t >= scope.fromSeconds - 1e-6 && t <= cutoff + (cutoff >= data.durationSeconds - 1 ? 2 : 0.001)
    })
  const scopedPeriods = {
    firstHalf: {
      goals: orderedEvents.filter((e) => eventTimeSeconds(e) < 45 * 60 && e.type === 'goal').length,
      shots: orderedEvents.filter((e) => eventTimeSeconds(e) < 45 * 60 && isShot(e)).length,
      corners: orderedEvents.filter((e) => eventTimeSeconds(e) < 45 * 60 && e.type === 'corner').length,
    },
    secondHalf: {
      goals: orderedEvents.filter((e) => eventTimeSeconds(e) >= 45 * 60 && e.type === 'goal').length,
      shots: orderedEvents.filter((e) => eventTimeSeconds(e) >= 45 * 60 && isShot(e)).length,
      corners: orderedEvents.filter((e) => eventTimeSeconds(e) >= 45 * 60 && e.type === 'corner').length,
    },
  }
  const isDatasetReplay = Boolean(data.replay) && data.provenance?.source === 'soccertrack-v2'
  let datasetBlock: MatchFactSheet['dataset']
  let datasetPossession: [number, number] | null = null
  if (isDatasetReplay && data.replay) {
    const replay = data.replay
    const scopeEnd = Math.min(cutoff, data.durationSeconds)
    const spatial = getSpatialOccupationAnalytics(data, scopeFrom, scopeEnd)
    const actions = getRecordedBallActionsAnalytics(data, scopeFrom, scopeEnd)
    // Recorded possession status share from the ball-owner annotations inside this scope.
    let homeSamples = 0
    let awaySamples = 0
    replay.halves.forEach((half, halfIdx) => {
      if (!half.ballOwner) return
      const offset = halfIdx === 0 ? 0 : data.clock.regularHalfSeconds
      const rate = half.sampleRateHz > 0 ? half.sampleRateHz : 5
      for (let k = 0; k < half.sampleCount; k++) {
        const t = offset + k / rate
        if (t < scopeFrom - 1e-6 || t > scopeEnd + 1e-6) continue
        if (halfIdx === 0 && k / rate > data.clock.regularHalfSeconds + 1e-6) continue
        const owner = half.ballOwner[k]
        if (owner === 0) homeSamples++
        else if (owner === 1) awaySamples++
      }
    })
    const totalOwner = homeSamples + awaySamples
    datasetPossession = totalOwner > 0
      ? [Math.round((homeSamples / totalOwner) * 100), Math.round((awaySamples / totalOwner) * 100)]
      : [0, 0]
    datasetBlock = {
      matchId: replay.matchId,
      dataset: 'SoccerTrack v2',
      license: replay.license,
      attribution: replay.attribution,
      trackingSource: replay.halves[0].sourceFile,
      basSource: 'SoccerTrack v2 BAS ball-action events (original half timestamps preserved)',
      totalRecordedActionsInScope: actions.total,
      eventsInScope: orderedEvents.length,
      linkedActionLocations: actions.linkedLocations,
      unattributedActions: actions.unattributed,
      actionCountsByLabel: Object.fromEntries(Object.entries(actions.countsByLabel).filter(([, count]) => count > 0)),
      keyActionCounts: actions.keyCounts,
      topPlayers: actions.players.slice(0, 12).map((p) => ({
        label: p.number != null ? `Player ${p.number}` : p.label,
        team: p.team,
        number: p.number,
        count: p.count,
        byLabel: p.byLabel,
      })),
      spatialOccupation: {
        fromSeconds: spatial.fromSeconds,
        toSeconds: spatial.toSeconds,
        frameCount: spatial.frameCount,
        cols: spatial.cols,
        rows: spatial.rows,
        home: {
          samples: spatial.home.samples,
          meanX: spatial.home.meanX,
          meanY: spatial.home.meanY,
          lengthM: spatial.home.lengthM,
          widthM: spatial.home.widthM,
          centralLaneShare: spatial.home.centralLaneShare,
          middleThirdShare: spatial.home.middleThirdShare,
          centralZoneShare: spatial.home.centralZoneShare,
        },
        away: {
          samples: spatial.away.samples,
          meanX: spatial.away.meanX,
          meanY: spatial.away.meanY,
          lengthM: spatial.away.lengthM,
          widthM: spatial.away.widthM,
          centralLaneShare: spatial.away.centralLaneShare,
          middleThirdShare: spatial.away.middleThirdShare,
          centralZoneShare: spatial.away.centralZoneShare,
        },
        centralAreas: {
          definition:
            'Share of each team’s tracked player-position samples: central lane = middle third of pitch width (y 33.3%–66.7%); middle third = central third of pitch length (x 33.3%–66.7%); central zone = intersection of both. Positional occupancy only, not possession.',
          home: {
            centralLaneShare: spatial.home.centralLaneShare,
            middleThirdShare: spatial.home.middleThirdShare,
            centralZoneShare: spatial.home.centralZoneShare,
          },
          away: {
            centralLaneShare: spatial.away.centralLaneShare,
            middleThirdShare: spatial.away.middleThirdShare,
            centralZoneShare: spatial.away.centralZoneShare,
          },
        },
        blocks: spatial.blocks.map((block) => ({
          fromSeconds: block.startSeconds,
          toSeconds: block.endSeconds,
          from: formatClock(block.startSeconds),
          to: formatClock(block.endSeconds),
          home: block.home ? { ...block.home } : null,
          away: block.away ? { ...block.away } : null,
        })),
      },
      limitations: [
        'Spatial occupation shows the share of tracked player-position samples per zone; it is NOT possession.',
        'Recorded BAS events are used as annotated; no ball positions, pass recipients, pass networks, xG, PPDA or unrecorded actions are inferred.',
        'Action locations are the recorded player location linked at the BAS event frame, never a fabricated ball position.',
        'Player names are unavailable in the prepared metadata; players are identified by team and shirt number.',
        'Player distance, speed, pass accuracy, progressive passes, pressures, recoveries, corners, saves, big chances, shots on target, xG, pass accuracy and ratings are not available from these annotations and are not estimated.',
      ],
    }
  }
  const datasetPlayers = isDatasetReplay
    ? data.players.map((p) => {
        const playerEvents = orderedEvents.filter((e) => e.playerId === p.id)
        return {
          id: p.id, name: p.name, number: p.number, team: p.team, role: p.role, position: p.position,
          distanceKm: 0, topSpeed: 0, passAcc: 0, sprints: 0,
          passes: playerEvents.filter((e) => e.type === 'pass' || e.type === 'high-pass').length,
          progressivePasses: 0,
          duelsWon: playerEvents.filter((e) => e.type === 'tackle').length,
          rating: 0,
        }
      })
    : data.players.map((p) => {
        const scopeDelta = (fn: (player: Player, t: number) => number, digits = 0) => {
          if (scopeFrom <= 0) return fn(p, cutoff)
          const diff = Math.max(0, fn(p, cutoff) - fn(p, scopeFrom))
          const factor = 10 ** digits
          return Math.round(diff * factor) / factor
        }
        return {
          id: p.id, name: p.name, number: p.number, team: p.team, role: p.role, position: p.position,
          distanceKm: scopeDelta(playerDistanceKm, 2), topSpeed: playerMaxSpeed(p), passAcc: playerPassAccuracy(p),
          sprints: scopeDelta(playerSprints), passes: scopeDelta((pl, tt) => playerPasses(pl, tt)),
          progressivePasses: scopeDelta((pl, tt) => playerProgressivePasses(pl, tt)),
          duelsWon: scopeDelta((pl, tt) => playerDuelsWon(pl, tt)), rating: playerRating(p, cutoff),
        }
      })
  const datasetStats: Record<string, [number, number]> = isDatasetReplay
    ? {
        shots: [orderedEvents.filter((e) => e.team === 'home' && isShot(e)).length, orderedEvents.filter((e) => e.team === 'away' && isShot(e)).length] as [number, number],
        shotsOnTarget: [0, 0] as [number, number],
        xg: [0, 0] as [number, number],
        passes: [orderedEvents.filter((e) => e.team === 'home' && (e.type === 'pass' || e.type === 'high-pass')).length, orderedEvents.filter((e) => e.team === 'away' && (e.type === 'pass' || e.type === 'high-pass')).length] as [number, number],
        passAccuracy: [0, 0] as [number, number],
        progressivePasses: [0, 0] as [number, number],
        pressures: [0, 0] as [number, number],
        duelsWon: [orderedEvents.filter((e) => e.team === 'home' && e.type === 'tackle').length, orderedEvents.filter((e) => e.team === 'away' && e.type === 'tackle').length] as [number, number],
        recoveries: [0, 0] as [number, number],
        corners: [0, 0] as [number, number],
        fouls: [orderedEvents.filter((e) => e.team === 'home' && e.type === 'free-kick').length, orderedEvents.filter((e) => e.team === 'away' && e.type === 'free-kick').length] as [number, number],
        saves: [0, 0] as [number, number],
        bigChances: [0, 0] as [number, number],
        distanceKm: [0, 0] as [number, number],
      }
    : {
        shots: [cumulativeStat(data.stats.shots[0]), cumulativeStat(data.stats.shots[1])],
        shotsOnTarget: [cumulativeStat(data.stats.shotsOnTarget[0]), cumulativeStat(data.stats.shotsOnTarget[1])],
        xg: [linearStat(data.stats.xg[0], 2), linearStat(data.stats.xg[1], 2)],
        passes: [cumulativeStat(data.stats.passes[0]), cumulativeStat(data.stats.passes[1])],
        passAccuracy: data.stats.passAccuracy,
        progressivePasses: [cumulativeStat(data.stats.progressivePasses[0]), cumulativeStat(data.stats.progressivePasses[1])],
        pressures: [cumulativeStat(data.stats.pressures[0]), cumulativeStat(data.stats.pressures[1])],
        duelsWon: [cumulativeStat(data.stats.duelsWon[0]), cumulativeStat(data.stats.duelsWon[1])],
        recoveries: [cumulativeStat(data.stats.recoveries[0]), cumulativeStat(data.stats.recoveries[1])],
        corners: [cumulativeStat(data.stats.corners[0]), cumulativeStat(data.stats.corners[1])],
        fouls: [cumulativeStat(data.stats.fouls[0]), cumulativeStat(data.stats.fouls[1])],
        saves: [cumulativeStat(data.stats.saves[0]), cumulativeStat(data.stats.saves[1])],
        bigChances: [cumulativeStat(data.stats.bigChances[0]), cumulativeStat(data.stats.bigChances[1])],
        distanceKm: [linearStat(data.stats.distanceKm[0], 1), linearStat(data.stats.distanceKm[1], 1)],
      }
  const factSheetEvents = isDatasetReplay ? orderedEvents.slice(-100) : orderedEvents
  return {
    match: {
      home: data.home.name,
      away: data.away.name,
      score: `${homeGoals}-${awayGoals}`,
      clock: formatClock(cutoff),
      period: phaseLabel(cutoff),
      homeAttacking: secondHalf ? 'left' : 'right',
      awayAttacking: secondHalf ? 'right' : 'left',
      analysisScope: {
        from: formatClock(scope.fromSeconds),
        to: formatClock(scope.toSeconds),
        fromSeconds: scope.fromSeconds,
        toSeconds: scope.toSeconds,
        kind: scope.kind,
        ...(scope.windowMinutes ? { windowMinutes: scope.windowMinutes } : {}),
      },
    },
    possession: datasetPossession ?? possessionAtTime(data, time),
    stats: datasetStats,
    periods: scopedPeriods,
    players: datasetPlayers,
    events: factSheetEvents.map((e) => ({
      id: e.id, minute: e.minute, type: e.type, team: e.team, title: e.title, player: e.playerName, x: e.x, y: e.y,
    })),
    evidenceMoments: (data.evidenceMoments ?? [])
      .filter((m) => m.timeSeconds >= scope.fromSeconds - 1e-6 && m.timeSeconds <= cutoff + 1e-6)
      .map((m) => {
        const event = m.eventId ? data.events.find((e) => e.id === m.eventId) : undefined
        return {
          id: m.id, kind: m.kind, clock: formatClock(m.timeSeconds), timeSeconds: m.timeSeconds,
          eventId: m.eventId, eventTitle: event?.title, playerIds: m.playerIds, weight: m.weight,
        }
      }),
    selectedEvidence: [],
    ...(datasetBlock ? { dataset: datasetBlock } : {}),
  }
}

function topSpaceByWeight(moments: EvidenceMoment[], limit: number): EvidenceMoment[] {
  return [...moments]
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, limit)
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
}

/** Space evidence inside the trailing window (default 10 minutes). */
export function spaceEvidenceInWindow(moments: EvidenceMoment[], timeSeconds: number, windowSeconds = 600): EvidenceMoment[] {
  const start = Math.max(0, timeSeconds - windowSeconds)
  return moments.filter((m) => m.kind === 'space-behind-right-back' && m.timeSeconds >= start && m.timeSeconds <= timeSeconds)
}

/**
 * Best defensive-space evidence for the trailing window (default 10 minutes, top 3 by grounding weight,
 * returned chronologically). If the window has no tracking evidence yet, falls back to the most recent
 * earlier moments and reports `inWindow: false` so callers can describe the scope honestly.
 */
export function selectSpaceEvidenceMoments(
  moments: EvidenceMoment[],
  timeSeconds: number,
  windowSeconds = 600,
  limit = 3,
  fromSeconds = 0,
): { moments: EvidenceMoment[]; inWindow: boolean } {
  const windowStart = Math.max(fromSeconds - 0.5, timeSeconds - windowSeconds)
  const inWindow = moments.filter(
    (m) => m.kind === 'space-behind-right-back' && m.timeSeconds >= windowStart && m.timeSeconds <= timeSeconds + 0.5,
  )
  if (inWindow.length > 0) return { moments: topSpaceByWeight(inWindow, limit), inWindow: true }
  const prior = moments.filter(
    (m) => m.kind === 'space-behind-right-back' && m.timeSeconds >= fromSeconds - 0.5 && m.timeSeconds <= timeSeconds + 0.5,
  )
  return { moments: topSpaceByWeight(prior, limit), inWindow: false }
}

/** Pressure/recovery evidence moments up to the current replay clock, chronological (two per half when available). */
export function selectPressingEvidenceMoments(moments: EvidenceMoment[], timeSeconds: number, limit = 4, fromSeconds = 0): EvidenceMoment[] {
  return moments
    .filter((m) => m.kind === 'pressing' && m.timeSeconds <= timeSeconds + 0.5 && m.timeSeconds >= fromSeconds - 0.5)
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .slice(0, limit)
}

export function topEvents(data: MatchData, type: MatchEvent['type'], team?: TeamId) {
  return data.events.filter(e => e.type === type && (!team || e.team === team))
}

export function zoneForEvent(e: MatchEvent) {
  if (e.x == null || e.y == null) return 'central'
  if (e.y < 35) return 'top corridor'
  if (e.y > 65) return 'bottom corridor'
  return 'central lane'
}

export function playersByTeam(data: MatchData, team: TeamId): Player[] {
  return data.players.filter(p => p.team === team)
}

export function eventsBefore(data: MatchData, time: number) {
  return data.events.filter(e => eventTimeSeconds(e) <= time)
}
