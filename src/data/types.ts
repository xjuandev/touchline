export type TeamId = 'home' | 'away'
export type PerspectiveId =
  | 'overview'
  | 'in-possession'
  | 'out-of-possession'
  | 'transitions'
  | 'set-pieces'
  | 'player-focus'
  | 'goalkeeper'

export type NavId = 'replay' | 'tactics' | 'analytics' | 'set-pieces' | 'player-analysis'

export interface Player {
  id: string
  name: string
  number: number
  team: TeamId
  position: 'GK' | 'DF' | 'MF' | 'FW'
  role: string
  /** Original SoccerTrack v2 identifiers when this player comes from the dataset replay. */
  dataset?: { playerId: string; role: 'player' | 'goalkeeper' }
  x: number // 0-100 canonical base position (home always attacks left->right)
  y: number // 0-100
}

export interface Team {
  id: TeamId
  name: string
  short: string
  color: string
  colorSoft: string
  secondary: string
  formation: string
  score: number
  logoText: string
}

export type RecordedActionType =
  | 'pass'
  | 'drive'
  | 'header'
  | 'high-pass'
  | 'out'
  | 'cross'
  | 'throw-in'
  | 'shot'
  | 'block'
  | 'tackle'
  | 'goal'

export interface MatchEvent {
  id: string
  minute: number
  second: number
  /** Exact match-clock timestamp in seconds (preserves dataset sub-second BAS timestamps). */
  timeSeconds?: number
  type:
    | 'goal'
    | 'shot'
    | 'save'
    | 'card'
    | 'sub'
    | 'corner'
    | 'free-kick'
    | 'foul'
    | 'tactical'
    | 'recovery'
    | 'transition'
    | RecordedActionType
  team: TeamId
  playerId?: string
  playerName: string
  title: string
  description: string
  x?: number
  y?: number
  outcome?: 'goal' | 'saved' | 'off-target' | 'blocked' | 'won' | 'lost'
  /** SoccerTrack v2 BAS provenance (only present on dataset-recorded actions). */
  bas?: {
    half: 1 | 2
    label: string
    gameTime: string
    positionMs: number
    frame: number
    teamSide: 'left' | 'right'
    rawPlayerId: string | null
    visibility?: string
    /** True when the actor's GSR player location was linked at the event frame. */
    linkedLocation: boolean
  }
  /** Player location linked from GSR at the recorded BAS event frame (never a ball position). */
  actionLocation?: { x: number; y: number; frame: number; half: 1 | 2; kind: 'player' }
}

export interface MatchStats {
  possession: [number, number]
  shots: [number, number]
  shotsOnTarget: [number, number]
  xg: [number, number]
  passes: [number, number]
  passAccuracy: [number, number]
  progressivePasses: [number, number]
  pressures: [number, number]
  duelsWon: [number, number]
  recoveries: [number, number]
  corners: [number, number]
  fouls: [number, number]
  saves: [number, number]
  bigChances: [number, number]
  distanceKm: [number, number]
}

export type EvidenceKind = 'space-behind-right-back' | 'pressing' | 'event' | 'spatial-occupation'

export interface EvidenceMoment {
  id: string
  kind: EvidenceKind
  timeSeconds: number
  team: TeamId
  /** Variant for localized narrative template (tracking-derived moments). */
  variant?: number
  /** Related match event reference when applicable. */
  eventId?: string
  playerIds: string[]
  /** Relative salience used to pick the best moments inside the live window. */
  weight?: number
}

export interface StoppageTimeInfo {
  /** Announced minimum stoppage time in seconds (provider estimate, never used as the final timestamp). */
  announcedSeconds: number
  /** Actual elapsed stoppage time in seconds recorded by the authoritative provider. */
  actualSeconds: number
}

export interface MatchFinalisationInfo {
  /** Stable provider end-of-match event id (emitted once when the match is confirmed finished). */
  eventId: string
  /** Confirmed final timestamp in playing-timeline seconds (includes first-half stoppage offset). */
  timelineSeconds: number
  /** Confirmed final timestamp in match-clock/analysis seconds (includes second-half stoppage). */
  matchSeconds: number
}

/**
 * Authoritative football clock metadata. The playing timeline inserts first-half stoppage
 * before half-time and second-half stoppage after 90:00; the half-time break itself is a
 * real-time pause, not part of the playing timeline.
 */
export interface MatchClockConfig {
  regularHalfSeconds: number
  firstHalfStoppage: StoppageTimeInfo
  secondHalfStoppage: StoppageTimeInfo
  /** Real-time interval between first-half end and second-half kick-off (not playing time). */
  halfTimeBreakSeconds: number
  /** Present only when the provider exposes and confirms an end-of-match state/event. */
  finalisation?: MatchFinalisationInfo
}

export interface MatchReplayHalf {
  half: 1 | 2
  sourceFile: string
  durationSeconds: number
  /** Source GSR frame count at the original 25 fps. */
  frameCount: number
  fps: number
  sampleRateHz: number
  sampleCount: number
  /** Player ids (MatchData.players ids) in the slot order used by `positions`. */
  playerIds: string[]
  /** Flat sampled positions: [sample][slot] -> x,y normalized 0-100 (actual GSR coordinates transformed). */
  positions: number[]
  /** Sampled recorded ball positions normalized 0-100; opacity 0 marks missing ball annotation. */
  ballX: number[]
  ballY: number[]
  ballOpacity: number[]
  /** Recorded ball status code per sampled frame: 0 home, 1 away, 2 out, 3 neutral. */
  ballOwner?: number[]
}

export interface MatchReplayData {
  matchId: string
  fps: number
  sampleRateHz: number
  sampleFrameStep: number
  attribution: string
  sourceUrl: string
  license: string
  halves: [MatchReplayHalf, MatchReplayHalf]
}

export interface MatchData {
  id: string
  home: Team
  away: Team
  players: Player[]
  events: MatchEvent[]
  evidenceMoments: EvidenceMoment[]
  stats: MatchStats
  /** Full engine/analysis duration in match-clock seconds (regular time + second-half stoppage). */
  durationSeconds: number
  period: '1H' | 'HT' | '2H' | 'FT'
  clock: MatchClockConfig
  /** Present for a dataset-backed local replay (SoccerTrack v2); absent for the synthetic fixture. */
  replay?: MatchReplayData
  /** Honest provenance of the match data source. */
  provenance?: {
    source: 'soccertrack-v2' | 'synthetic'
    datasetUrl?: string
    githubUrl?: string
    license?: string
    attribution?: string
    matchId?: string
  }
}
