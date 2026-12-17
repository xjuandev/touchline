import type { EvidenceMoment, MatchClockConfig, MatchData, MatchEvent, MatchReplayData, MatchStats, Player, Team } from './types'
import replayJson from './soccertrack/117093.replay.json'

/**
 * Active match source: SoccerTrack v2 recorded match 117093 (local compact replay prepared by
 * scripts/prepare_soccertrack_match.py from the official dataset annotations).
 *
 * The compact replay holds sampled GSR/pitch-space tracking positions, recorded BAS events with
 * original timestamps, and the recorded match clock/finalisation metadata. The existing
 * getMatchFeed/Analytics/OpenUI contracts consume this same MatchData shape.
 */
export const SOCCERTRACK_ATTRIBUTION =
  "SoccerTrack v2 — A Full-Pitch Panoramic Video Dataset for Game State Reconstruction and Ball Action Spotting. Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: https://atomscott.github.io/SoccerTrack-v2/ Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/ Changes: Selected match annotations were filtered, sampled and transformed into a local replay format for TOUCHLINE. Original identifiers and source timestamps are preserved where applicable."


export const SOCCERTRACK_DATASET_URL = 'https://atomscott.github.io/SoccerTrack-v2/'
export const SOCCERTRACK_GITHUB_URL = 'https://github.com/AtomScott/SoccerTrack-v2'

interface CompactPlayer {
  id: string
  playerIds: string[]
  jersey: number
  team: 'home' | 'away'
  role: string
  position: 'GK' | 'DF' | 'MF' | 'FW'
}

interface CompactHalf {
  half: 1 | 2
  sourceFile: string
  durationSeconds: number
  frameCount: number
  fps: number
  sampleRateHz: number
  sampleCount: number
  playerIds: string[]
  positions: number[]
  ballX: number[]
  ballY: number[]
  ballOpacity: number[]
  ballOwner?: number[]
}

interface CompactReplay {
  schemaVersion: number
  matchId: string
  source: {
    dataset: string
    datasetUrl: string
    githubUrl: string
    license: string
    attribution: string
    homeTeam?: string
    awayTeam?: string
    matchTitle?: string
  }
  clock: {
    regularHalfSeconds: number
    firstHalfDurationSeconds: number
    secondHalfDurationSeconds: number
    firstHalfStoppageActualSeconds: number
    secondHalfStoppageActualSeconds: number
    firstHalfStoppageAnnouncedSeconds: number
    secondHalfStoppageAnnouncedSeconds: number
    halfTimeBreakSeconds: number
    engineDurationSeconds: number
    timelineDurationSeconds: number
    finalisation?: { eventId: string; timelineSeconds: number; matchSeconds: number }
  }
  players: CompactPlayer[]
  halves: CompactHalf[]
  events: MatchEvent[]
  evidenceMoments: EvidenceMoment[]
  stats: MatchStats
}

const compact = replayJson as unknown as CompactReplay

function shortName(name: string, fallback: string): string {
  const clean = name.trim()
  if (!clean) return fallback
  if (/tsukuba/i.test(clean)) return /-?\s*b$/i.test(clean) ? 'TSUB' : 'TSU'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return clean.slice(0, 4).toUpperCase()
  return parts.map((p) => p[0]).join('').slice(0, 4).toUpperCase()
}

const homeName = compact.source.homeTeam || 'Home'
const awayName = compact.source.awayTeam || 'Away'
const homeShort = shortName(homeName, 'HOME')
const awayShort = shortName(awayName, 'AWAY')

export const homeTeam: Team = {
  id: 'home',
  name: homeName,
  short: homeShort,
  color: '#10b981',
  colorSoft: 'rgba(16,185,129,0.16)',
  secondary: '#047857',
  formation: '',
  score: 0,
  logoText: homeShort,
}

export const awayTeam: Team = {
  id: 'away',
  name: awayName,
  short: awayShort,
  color: '#a855f7',
  colorSoft: 'rgba(168,85,247,0.16)',
  secondary: '#6d28d9',
  formation: '',
  score: 0,
  logoText: awayShort,
}

function basePositionOf(player: CompactPlayer): { x: number; y: number } {
  const slot = compact.halves[0].playerIds.indexOf(player.id)
  if (slot >= 0) {
    const offset = slot * 2
    const x = compact.halves[0].positions[offset]
    const y = compact.halves[0].positions[offset + 1]
    if (typeof x === 'number' && x >= 0 && typeof y === 'number' && y >= 0) return { x, y }
  }
  return { x: 50, y: 50 }
}

export const players: Player[] = compact.players.map((p) => {
  const base = basePositionOf(p)
  return {
    id: p.id,
    name: `Player ${p.jersey}`,
    number: p.jersey,
    team: p.team,
    position: p.position,
    role: p.role,
    dataset: { playerId: p.playerIds[0] ?? p.id, role: p.role === 'GK' ? 'goalkeeper' : 'player' },
    x: base.x,
    y: base.y,
  }
})

export const matchEvents: MatchEvent[] = compact.events.map((event) => ({ ...event }))
export const evidenceMoments: EvidenceMoment[] = compact.evidenceMoments.map((moment) => ({ ...moment }))

const clock: MatchClockConfig = {
  regularHalfSeconds: compact.clock.regularHalfSeconds,
  firstHalfStoppage: {
    announcedSeconds: compact.clock.firstHalfStoppageAnnouncedSeconds,
    actualSeconds: compact.clock.firstHalfStoppageActualSeconds,
  },
  secondHalfStoppage: {
    announcedSeconds: compact.clock.secondHalfStoppageAnnouncedSeconds,
    actualSeconds: compact.clock.secondHalfStoppageActualSeconds,
  },
  halfTimeBreakSeconds: compact.clock.halfTimeBreakSeconds,
  ...(compact.clock.finalisation ? { finalisation: compact.clock.finalisation } : {}),
}

const replay: MatchReplayData = {
  matchId: compact.matchId,
  fps: compact.halves[0].fps,
  sampleRateHz: compact.halves[0].sampleRateHz,
  sampleFrameStep: 5,
  attribution: SOCCERTRACK_ATTRIBUTION,
  sourceUrl: SOCCERTRACK_DATASET_URL,
  license: 'CC BY 4.0',
  halves: [
    {
      half: 1,
      sourceFile: compact.halves[0].sourceFile,
      durationSeconds: compact.halves[0].durationSeconds,
      frameCount: compact.halves[0].frameCount,
      fps: compact.halves[0].fps,
      sampleRateHz: compact.halves[0].sampleRateHz,
      sampleCount: compact.halves[0].sampleCount,
      playerIds: compact.halves[0].playerIds,
      positions: compact.halves[0].positions,
      ballX: compact.halves[0].ballX,
      ballY: compact.halves[0].ballY,
      ballOpacity: compact.halves[0].ballOpacity,
      ballOwner: compact.halves[0].ballOwner,
    },
    {
      half: 2,
      sourceFile: compact.halves[1].sourceFile,
      durationSeconds: compact.halves[1].durationSeconds,
      frameCount: compact.halves[1].frameCount,
      fps: compact.halves[1].fps,
      sampleRateHz: compact.halves[1].sampleRateHz,
      sampleCount: compact.halves[1].sampleCount,
      playerIds: compact.halves[1].playerIds,
      positions: compact.halves[1].positions,
      ballX: compact.halves[1].ballX,
      ballY: compact.halves[1].ballY,
      ballOpacity: compact.halves[1].ballOpacity,
      ballOwner: compact.halves[1].ballOwner,
    },
  ],
}

/** The selected SoccerTrack v2 match is a recording, not a live feed. */
export const matchIsLive = false

export const matchData: MatchData = {
  id: compact.matchId,
  home: homeTeam,
  away: awayTeam,
  players,
  events: matchEvents,
  evidenceMoments,
  stats: compact.stats,
  durationSeconds: compact.clock.engineDurationSeconds,
  period: '2H',
  clock,
  replay,
  provenance: {
    source: 'soccertrack-v2',
    datasetUrl: SOCCERTRACK_DATASET_URL,
    githubUrl: SOCCERTRACK_GITHUB_URL,
    license: 'CC BY 4.0',
    attribution: SOCCERTRACK_ATTRIBUTION,
    matchId: compact.matchId,
  },
}
