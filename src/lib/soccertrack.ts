import type { MatchData, MatchEvent, Player, TeamId } from '../data/types'

/* ------------------------------------------------------------------ */
/* Spatial occupation (SoccerTrack v2 GSR / pitch-space tracking)      */
/* ------------------------------------------------------------------ */

export interface SpatialOccupationCell {
  col: number
  row: number
  x: number
  y: number
  count: number
  /** Share of this team's tracked player-position samples inside this zone (0-100). */
  share: number
}

export interface SpatialTeamOccupation {
  team: TeamId
  name: string
  short: string
  /** Total tracked player-position samples inside the exact scope. */
  samples: number
  cells: SpatialOccupationCell[]
  maxShare: number
  meanX: number | null
  meanY: number | null
  /** Average tracked team span along pitch length / width in metres. */
  lengthM: number | null
  widthM: number | null
  /** Share of samples in the central lane (middle third of pitch width). */
  centralLaneShare: number
  /** Share of samples in the middle third of pitch length. */
  middleThirdShare: number
  /** Share of samples in the intersection of central lane and middle third. */
  centralZoneShare: number
}

export interface SpatialOccupationBlock {
  startSeconds: number
  endSeconds: number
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
}

export interface SpatialOccupationAnalytics {
  available: boolean
  fromSeconds: number
  toSeconds: number
  cols: number
  rows: number
  frameCount: number
  home: SpatialTeamOccupation
  away: SpatialTeamOccupation
  blocks: SpatialOccupationBlock[]
  trackingSource: string
}

const SPATIAL_COLS = 12
const SPATIAL_ROWS = 8
const BLOCK_SECONDS = 5 * 60

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}

function emptyTeam(team: TeamId, name: string, short: string, cols = SPATIAL_COLS, rows = SPATIAL_ROWS): SpatialTeamOccupation {
  const cells: SpatialOccupationCell[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push({
        col,
        row,
        x: ((col + 0.5) / cols) * 100,
        y: ((row + 0.5) / rows) * 100,
        count: 0,
        share: 0,
      })
    }
  }
  return {
    team,
    name,
    short,
    samples: 0,
    cells,
    maxShare: 0,
    meanX: null,
    meanY: null,
    lengthM: null,
    widthM: null,
    centralLaneShare: 0,
    middleThirdShare: 0,
    centralZoneShare: 0,
  }
}

interface TeamAccumulator {
  counts: Int32Array
  samples: number
  sumX: number
  sumY: number
  lengthM: number
  widthM: number
  framesWithSpread: number
  centralLane: number
  middleThird: number
  centralZone: number
}

function makeAccumulator(cols: number, rows: number): TeamAccumulator {
  return {
    counts: new Int32Array(cols * rows),
    samples: 0,
    sumX: 0,
    sumY: 0,
    lengthM: 0,
    widthM: 0,
    framesWithSpread: 0,
    centralLane: 0,
    middleThird: 0,
    centralZone: 0,
  }
}

interface BlockAccumulator {
  counts: Int32Array
  samples: number
  sumX: number
  sumY: number
  lengthM: number
  widthM: number
  frames: number
  centralLane: number
  centralZone: number
}

function makeBlockAccumulator(cols: number, rows: number): BlockAccumulator {
  return {
    counts: new Int32Array(cols * rows),
    samples: 0,
    sumX: 0,
    sumY: 0,
    lengthM: 0,
    widthM: 0,
    frames: 0,
    centralLane: 0,
    centralZone: 0,
  }
}

export function getSpatialOccupationAnalytics(
  data: MatchData,
  fromSeconds: number,
  toSeconds: number,
): SpatialOccupationAnalytics {
  const from = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, data.durationSeconds)
  const to = clamp(Math.max(from, Number.isFinite(toSeconds) ? toSeconds : from), 0, data.durationSeconds)
  const playersById = new Map(data.players.map((p) => [p.id, p]))
  const replay = data.replay
  const out: SpatialOccupationAnalytics = {
    available: Boolean(replay),
    fromSeconds: from,
    toSeconds: to,
    cols: SPATIAL_COLS,
    rows: SPATIAL_ROWS,
    frameCount: 0,
    home: emptyTeam('home', data.home.name, data.home.short),
    away: emptyTeam('away', data.away.name, data.away.short),
    blocks: [],
    trackingSource: replay ? 'SoccerTrack v2 pitch-space tracking annotations (sampled 5 Hz)' : 'Unavailable',
  }
  if (!replay || to <= from) return out

  const homeAcc = makeAccumulator(SPATIAL_COLS, SPATIAL_ROWS)
  const awayAcc = makeAccumulator(SPATIAL_COLS, SPATIAL_ROWS)
  const blockCount = Math.max(1, Math.ceil((to - from) / BLOCK_SECONDS))
  const homeBlocks = Array.from({ length: blockCount }, () => makeBlockAccumulator(SPATIAL_COLS, SPATIAL_ROWS))
  const awayBlocks = Array.from({ length: blockCount }, () => makeBlockAccumulator(SPATIAL_COLS, SPATIAL_ROWS))
  const secondHalfOffset = data.clock.regularHalfSeconds
  const halfRegular = data.clock.regularHalfSeconds

  const addFrame = (
    halfIndex: 0 | 1,
    sampleIndex: number,
    localTime: number,
    engineTime: number,
  ) => {
    const half = replay.halves[halfIndex]
    const slots = half.playerIds.length
    const base = sampleIndex * slots * 2
    if (base + slots * 2 > half.positions.length) return
    const homePositions: { x: number; y: number }[] = []
    const awayPositions: { x: number; y: number }[] = []
    for (let slot = 0; slot < slots; slot++) {
      const player = playersById.get(half.playerIds[slot])
      if (!player) continue
      const x = half.positions[base + slot * 2]
      const y = half.positions[base + slot * 2 + 1]
      if (typeof x !== 'number' || typeof y !== 'number' || x < 0 || y < 0) continue
      if (player.team === 'home') homePositions.push({ x, y })
      else awayPositions.push({ x, y })
    }
    if (homePositions.length === 0 && awayPositions.length === 0) return
    // Half 1 samples beyond regular time belong to first-half stoppage, which is not in the
    // engine/analysis coordinate beyond 45:00; ignore them for engine-scoped queries.
    if (halfIndex === 0 && localTime > halfRegular + 1e-6) return
    out.frameCount++
    const blockIdx = clamp(Math.floor((engineTime - from) / BLOCK_SECONDS), 0, blockCount - 1)
    const addTeam = (
      _team: TeamId,
      positions: { x: number; y: number }[],
      acc: TeamAccumulator,
      blockAcc: BlockAccumulator,
    ) => {
      if (positions.length === 0) return
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      let sx = 0
      let sy = 0
      for (const p of positions) {
        const x = clamp(p.x, 0, 100)
        const y = clamp(p.y, 0, 100)
        const col = clamp(Math.floor((x / 100) * SPATIAL_COLS), 0, SPATIAL_COLS - 1)
        const row = clamp(Math.floor((y / 100) * SPATIAL_ROWS), 0, SPATIAL_ROWS - 1)
        acc.counts[row * SPATIAL_COLS + col]++
        acc.samples++
        acc.sumX += x
        acc.sumY += y
        blockAcc.counts[row * SPATIAL_COLS + col]++
        blockAcc.samples++
        blockAcc.sumX += x
        blockAcc.sumY += y
        const inCentralLane = y >= 100 / 3 && y <= 200 / 3
        const inMiddleThird = x >= 100 / 3 && x <= 200 / 3
        if (inCentralLane) {
          acc.centralLane++
          blockAcc.centralLane++
        }
        if (inMiddleThird) acc.middleThird++
        if (inCentralLane && inMiddleThird) {
          acc.centralZone++
          blockAcc.centralZone++
        }
        sx += x
        sy += y
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
      if (positions.length >= 2) {
        const lengthM = ((maxX - minX) / 100) * 105
        const widthM = ((maxY - minY) / 100) * 68
        acc.lengthM += lengthM
        acc.widthM += widthM
        acc.framesWithSpread++
        blockAcc.lengthM += lengthM
        blockAcc.widthM += widthM
        blockAcc.frames++
      }
      void sx
      void sy
    }
    addTeam('home', homePositions, homeAcc, homeBlocks[blockIdx])
    addTeam('away', awayPositions, awayAcc, awayBlocks[blockIdx])
  }

  replay.halves.forEach((half, halfIdx) => {
    const offset = halfIdx === 0 ? 0 : secondHalfOffset
    const rate = half.sampleRateHz > 0 ? half.sampleRateHz : 5
    for (let k = 0; k < half.sampleCount; k++) {
      const localTime = k / rate
      const engineTime = offset + localTime
      if (engineTime < from - 1e-6 || engineTime > to + 1e-6) continue
      // Engine second half starts at regularHalfSeconds; do not include the second-half kick-off frame
      // in a first-half scope that ends exactly at 45:00.
      if (halfIdx === 1 && engineTime <= secondHalfOffset + 1e-6) continue
      addFrame(halfIdx === 0 ? 0 : 1, k, localTime, engineTime)
    }
  })

  const finalizeTeam = (_team: TeamId, acc: TeamAccumulator, base: SpatialTeamOccupation): SpatialTeamOccupation => {
    const cells = base.cells.map((cell) => {
      const count = acc.counts[cell.row * SPATIAL_COLS + cell.col]
      return {
        ...cell,
        count,
        share: acc.samples > 0 ? Math.round((count / acc.samples) * 1000) / 10 : 0,
      }
    })
    return {
      ...base,
      samples: acc.samples,
      cells,
      maxShare: cells.reduce((m, c) => Math.max(m, c.share), 0),
      meanX: acc.samples > 0 ? Math.round((acc.sumX / acc.samples) * 10) / 10 : null,
      meanY: acc.samples > 0 ? Math.round((acc.sumY / acc.samples) * 10) / 10 : null,
      lengthM: acc.framesWithSpread > 0 ? Math.round((acc.lengthM / acc.framesWithSpread) * 10) / 10 : null,
      widthM: acc.framesWithSpread > 0 ? Math.round((acc.widthM / acc.framesWithSpread) * 10) / 10 : null,
      centralLaneShare: acc.samples > 0 ? Math.round((acc.centralLane / acc.samples) * 1000) / 10 : 0,
      middleThirdShare: acc.samples > 0 ? Math.round((acc.middleThird / acc.samples) * 1000) / 10 : 0,
      centralZoneShare: acc.samples > 0 ? Math.round((acc.centralZone / acc.samples) * 1000) / 10 : 0,
    }
  }
  out.home = finalizeTeam('home', homeAcc, out.home)
  out.away = finalizeTeam('away', awayAcc, out.away)

  const finalizeBlock = (acc: BlockAccumulator) => {
    if (acc.frames === 0) return null
    return {
      samples: acc.samples,
      meanX: Math.round((acc.sumX / Math.max(1, acc.samples)) * 10) / 10,
      meanY: Math.round((acc.sumY / Math.max(1, acc.samples)) * 10) / 10,
      lengthM: Math.round((acc.lengthM / Math.max(1, acc.frames)) * 10) / 10,
      widthM: Math.round((acc.widthM / Math.max(1, acc.frames)) * 10) / 10,
      centralLaneShare: acc.samples > 0 ? Math.round((acc.centralLane / acc.samples) * 1000) / 10 : 0,
      centralZoneShare: acc.samples > 0 ? Math.round((acc.centralZone / acc.samples) * 1000) / 10 : 0,
    }
  }
  out.blocks = Array.from({ length: blockCount }, (_, idx) => ({
    startSeconds: from + idx * BLOCK_SECONDS,
    endSeconds: Math.min(to, from + (idx + 1) * BLOCK_SECONDS),
    home: finalizeBlock(homeBlocks[idx]),
    away: finalizeBlock(awayBlocks[idx]),
  }))
  return out
}

/* ------------------------------------------------------------------ */
/* Recorded BAS ball actions                                           */
/* ------------------------------------------------------------------ */

export const BAS_ACTION_LABEL_ORDER = [
  'Pass',
  'Drive',
  'High Pass',
  'Cross',
  'Header',
  'Out',
  'Throw In',
  'Shot',
  'Ball Player Block',
  'Player Successful Tackle',
  'Free Kick',
  'Goal',
] as const

export interface RecordedBallAction {
  id: string
  timeSeconds: number
  label: string
  type: string
  team: TeamId
  playerId?: string
  rawPlayerId?: string | null
  playerName: string
  gameTime: string
  positionMs: number
  half: 1 | 2
  frame: number
  visibility?: string
  linkedLocation?: { x: number; y: number; frame: number; half: 1 | 2 }
}

export interface PlayerActionRanking {
  key: string
  playerId: string | null
  rawPlayerId: string | null
  label: string
  number: number | null
  team: TeamId | null
  count: number
  byLabel: Record<string, number>
}

export interface RecordedBallActionsAnalytics {
  available: boolean
  fromSeconds: number
  toSeconds: number
  actions: RecordedBallAction[]
  total: number
  linkedLocations: number
  unattributed: number
  countsByLabel: Record<string, number>
  labelOrder: string[]
  players: PlayerActionRanking[]
  keyCounts: { pass: number; drive: number; cross: number; shot: number }
  source: string
}

function findPlayerForEvent(data: MatchData, playerId: string | undefined, rawPlayerId: string | null | undefined): Player | undefined {
  if (playerId) {
    const direct = data.players.find((p) => p.id === playerId)
    if (direct) return direct
  }
  if (rawPlayerId) {
    return data.players.find((p) => p.dataset?.playerId === rawPlayerId || p.id === `p${rawPlayerId}`)
  }
  return undefined
}

export function getRecordedBallActionsAnalytics(
  data: MatchData,
  fromSeconds: number,
  toSeconds: number,
): RecordedBallActionsAnalytics {
  const from = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, data.durationSeconds)
  const to = clamp(Math.max(from, Number.isFinite(toSeconds) ? toSeconds : from), 0, data.durationSeconds)
  const hasBas = data.events.some((e) => Boolean(e.bas))
  const actions: RecordedBallAction[] = []
  for (const event of data.events) {
    const bas = event.bas
    if (!bas) continue
    const time = typeof event.timeSeconds === 'number' ? event.timeSeconds : event.minute * 60 + event.second
    if (time < from - 1e-6 || time > to + 1e-6) continue
    actions.push({
      id: event.id,
      timeSeconds: time,
      label: bas.label,
      type: event.type,
      team: event.team,
      playerId: event.playerId,
      rawPlayerId: bas.rawPlayerId,
      playerName: event.playerName,
      gameTime: bas.gameTime,
      positionMs: bas.positionMs,
      half: bas.half,
      frame: bas.frame,
      visibility: bas.visibility,
      linkedLocation: event.actionLocation
        ? { x: event.actionLocation.x, y: event.actionLocation.y, frame: event.actionLocation.frame, half: event.actionLocation.half }
        : undefined,
    })
  }
  actions.sort((a, b) => a.timeSeconds - b.timeSeconds || a.id.localeCompare(b.id))
  const countsByLabel: Record<string, number> = {}
  for (const label of BAS_ACTION_LABEL_ORDER) countsByLabel[label] = 0
  for (const action of actions) countsByLabel[action.label] = (countsByLabel[action.label] ?? 0) + 1
  const labelOrder = [
    ...BAS_ACTION_LABEL_ORDER.filter((l) => (countsByLabel[l] ?? 0) > 0),
    ...Object.keys(countsByLabel).filter((l) => (countsByLabel[l] ?? 0) > 0 && !(BAS_ACTION_LABEL_ORDER as readonly string[]).includes(l)),
  ]
  const playerMap = new Map<string, PlayerActionRanking>()
  let unattributed = 0
  let linkedLocations = 0
  for (const action of actions) {
    if (action.linkedLocation) linkedLocations++
    const player = findPlayerForEvent(data, action.playerId, action.rawPlayerId)
    if (!player) {
      if (!action.playerId && !action.rawPlayerId) {
        // Recorded action without an actor identifier: counted in totals/distributions only,
        // never shown as a player in the ranking.
        unattributed++
        continue
      }
      const key = action.playerId ?? `raw:${action.rawPlayerId}`
      const label = `Recorded actor ${action.rawPlayerId}`
      let entry = playerMap.get(key)
      if (!entry) {
        entry = {
          key,
          playerId: action.playerId ?? null,
          rawPlayerId: action.rawPlayerId ?? null,
          label,
          number: null,
          team: action.team,
          count: 0,
          byLabel: {},
        }
        playerMap.set(key, entry)
      }
      entry.count++
      entry.byLabel[action.label] = (entry.byLabel[action.label] ?? 0) + 1
      continue
    }
    const key = player.id
    let entry = playerMap.get(key)
    if (!entry) {
      entry = {
        key,
        playerId: player.id,
        rawPlayerId: player.dataset?.playerId ?? action.rawPlayerId ?? null,
        label: `#${player.number} Player ${player.number}`,
        number: player.number,
        team: player.team,
        count: 0,
        byLabel: {},
      }
      playerMap.set(key, entry)
    }
    entry.count++
    entry.byLabel[action.label] = (entry.byLabel[action.label] ?? 0) + 1
  }
  const players = [...playerMap.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return {
    available: hasBas,
    fromSeconds: from,
    toSeconds: to,
    actions,
    total: actions.length,
    linkedLocations,
    unattributed,
    countsByLabel,
    labelOrder,
    players,
    keyCounts: {
      pass: countsByLabel.Pass ?? 0,
      drive: countsByLabel.Drive ?? 0,
      cross: countsByLabel.Cross ?? 0,
      shot: countsByLabel.Shot ?? 0,
    },
    source: 'SoccerTrack v2 recorded BAS ball-action events (original timestamps preserved)',
  }
}

/** Select up to `limit` deterministic recorded BAS events for EvidenceList citations. */
export function selectRecordedBallActionEvidence(actions: RecordedBallAction[], limit = 5): RecordedBallAction[] {
  if (actions.length <= limit) return actions
  const chosen = new Map<string, RecordedBallAction>()
  for (const label of ['Pass', 'Drive', 'Cross', 'Shot', 'Goal']) {
    const found = actions.find((a) => a.label === label && !chosen.has(a.id))
    if (found) chosen.set(found.id, found)
    if (chosen.size >= limit) break
  }
  const slots = [0, Math.floor((actions.length - 1) / 4), Math.floor((actions.length - 1) / 2), Math.floor(((actions.length - 1) * 3) / 4), actions.length - 1]
  for (const idx of slots) {
    if (chosen.size >= limit) break
    const candidate = actions[Math.max(0, Math.min(actions.length - 1, idx))]
    if (candidate) chosen.set(candidate.id, candidate)
  }
  for (const a of actions) {
    if (chosen.size >= limit) break
    chosen.set(a.id, a)
  }
  return [...chosen.values()].sort((a, b) => a.timeSeconds - b.timeSeconds || a.id.localeCompare(b.id))
}

/** Helper used by tests/inspection to find an event by evidence id. */
export function findEventById(data: MatchData, id: string): MatchEvent | undefined {
  return data.events.find((e) => e.id === id)
}
