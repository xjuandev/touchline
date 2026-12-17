import type { MatchData, MatchEvent, TeamId } from '../data/types'
import { getMatchFeed, HALF_SECONDS, type MatchFeed } from './sim/engine'
import { eventTimeSeconds } from './match-state'

/** Pitch is 105 m x 68 m; canonical tracking coordinates are 0-100 on both axes. */
export const PITCH_LENGTH_M = 105
export const PITCH_WIDTH_M = 68

export type PressingMetricId = 'pressureRate' | 'highPressShare' | 'ballDistance'

export const PRESSING_METRIC_IDS: PressingMetricId[] = ['pressureRate', 'highPressShare', 'ballDistance']

/** Recorded match-event types that represent a defensive pressing action. */
export const PRESSING_ACTION_EVENT_TYPES: MatchEvent['type'][] = ['recovery', 'tactical', 'transition']

export interface HalfPressingStats {
  half: 'first' | 'second'
  startSeconds: number
  endSeconds: number
  /** Elapsed minutes of this half up to the current clock (0 when the half has not started). */
  minutes: number
  outOfPossessionMinutes: number
  samples: number
  spells: number
  /** Separate pressing spells per minute of the half (null when no validated samples exist). */
  pressureRate: number | null
  /** % of opponent possession played in the opponent's own half (i.e. Northbridge pressing high). */
  highPressShare: number | null
  /** Average distance in metres from the 10 outfield defenders to the ball while out of possession. */
  ballDistance: number | null
}

export interface PressureHeatBlob {
  x: number
  y: number
  /** Normalised 0..1 against the shared maximum across both halves (same scale). */
  v: number
}

export interface PressingAnalytics {
  team: TeamId
  firstHalf: HalfPressingStats
  secondHalf: HalfPressingStats
  heatCols: number
  heatRows: number
  heatmaps: { first: PressureHeatBlob[]; second: PressureHeatBlob[] }
}

export interface PressingActionPoint {
  eventId: string
  timeSeconds: number
  x: number
  y: number
  type: MatchEvent['type']
  playerId?: string
  playerName: string
  team: TeamId
}

export interface RecoveryPoint {
  timeSeconds: number
  x: number
  y: number
}

export interface PressingWindowAnalytics {
  team: TeamId
  fromSeconds: number
  toSeconds: number
  minutes: number
  outOfPossessionMinutes: number
  samples: number
  spells: number
  pressureRate: number | null
  highPressShare: number | null
  ballDistance: number | null
  heatCols: number
  heatRows: number
  heat: PressureHeatBlob[]
  /** Recorded pressure actions (recoveries, pressing triggers, transitions) inside the scope. */
  actions: PressingActionPoint[]
  /** Real tracking possession-flip recoveries inside the scope. */
  recoveries: RecoveryPoint[]
}

const HEAT_COLS = 24
const HEAT_ROWS = 16
const PRESS_RADIUS_M = 12
const KERNEL_RADIUS_M = 20
const KERNEL_CELLS = 4
const KERNEL_SIGMA = 1.75

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const cacheKeyNumber = (v: number) => Math.round(v * 1000) / 1000

export function pitchDistanceMeters(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot((a.x - b.x) * (PITCH_LENGTH_M / 100), (a.y - b.y) * (PITCH_WIDTH_M / 100))
}

interface HalfBuild {
  stats: HalfPressingStats
  grid: Float32Array
}

function buildHalf(feed: MatchFeed, data: MatchData, team: TeamId, half: 'first' | 'second', start: number, end: number): HalfBuild {
  const minutes = Math.max(0, end - start) / 60
  const base: HalfPressingStats = {
    half,
    startSeconds: start,
    endSeconds: end,
    minutes,
    outOfPossessionMinutes: 0,
    samples: 0,
    spells: 0,
    pressureRate: minutes > 0 ? 0 : null,
    highPressShare: null,
    ballDistance: null,
  }
  const grid = new Float32Array(HEAT_COLS * HEAT_ROWS)
  if (minutes <= 0) return { stats: base, grid }

  const rate = feed.rate
  const N = feed.playerIds.length
  const i0 = clamp(Math.ceil(start * rate), 0, feed.frameCount - 1)
  // Only complete 5 Hz frames inside the exact analysis range (never a frame after `end`).
  const i1 = clamp(Math.floor(end * rate), i0, feed.frameCount - 1)
  const defenderIdx = data.players
    .filter((p) => p.team === team && p.position !== 'GK')
    .map((p) => feed.playerIndex[p.id])
    .filter((idx): idx is number => idx !== undefined)
  const opponentCode = team === 'home' ? 1 : 0

  let samples = 0
  let highSamples = 0
  let sumDistance = 0
  let spells = 0
  let inSpell = false
  for (let i = i0; i <= i1; i++) {
    if (feed.possession[i] !== opponentCode) {
      inSpell = false
      continue
    }
    const bx = feed.ballX[i]
    const by = feed.ballY[i]
    let nearest = Infinity
    let sum = 0
    let kernel = 0
    for (const idx of defenderIdx) {
      const dx = (feed.playerX[i * N + idx] - bx) * (PITCH_LENGTH_M / 100)
      const dy = (feed.playerY[i * N + idx] - by) * (PITCH_WIDTH_M / 100)
      const d = Math.hypot(dx, dy)
      sum += d
      if (d < nearest) nearest = d
      if (d < KERNEL_RADIUS_M) {
        const k = 1 - d / KERNEL_RADIUS_M
        kernel += k * k
      }
    }
    samples++
    if (nearest <= PRESS_RADIUS_M) {
      if (!inSpell) {
        spells++
        inSpell = true
      }
    } else {
      inSpell = false
    }
    if (team === 'home' ? bx > 50 : bx < 50) highSamples++
    sumDistance += defenderIdx.length > 0 ? sum / defenderIdx.length : 0

    // Splat pressure intensity at the ball position (same grid for both halves).
    const gx = (bx / 100) * HEAT_COLS - 0.5
    const gy = (by / 100) * HEAT_ROWS - 0.5
    const ix = Math.round(gx)
    const iy = Math.round(gy)
    const weight = 0.12 + kernel
    for (let dy = -KERNEL_CELLS; dy <= KERNEL_CELLS; dy++) {
      const row = iy + dy
      if (row < 0 || row >= HEAT_ROWS) continue
      for (let dx = -KERNEL_CELLS; dx <= KERNEL_CELLS; dx++) {
        const col = ix + dx
        if (col < 0 || col >= HEAT_COLS) continue
        const ddx = col - gx
        const ddy = row - gy
        grid[row * HEAT_COLS + col] += weight * Math.exp(-(ddx * ddx + ddy * ddy) / (2 * KERNEL_SIGMA * KERNEL_SIGMA))
      }
    }
  }

  // Normalise the grid per minute so windows of different lengths are directly comparable.
  let max = 0
  for (let c = 0; c < grid.length; c++) {
    grid[c] /= minutes
    if (grid[c] > max) max = grid[c]
  }

  base.samples = samples
  base.spells = spells
  base.outOfPossessionMinutes = Math.round((samples / rate / 60) * 10) / 10
  // Missing data is not zero: metrics stay null when no validated out-of-possession samples exist.
  base.pressureRate = samples > 0 ? Math.round((spells / minutes) * 10) / 10 : null
  base.highPressShare = samples > 0 ? Math.round((highSamples / samples) * 100) : null
  base.ballDistance = samples > 0 ? Math.round((sumDistance / samples) * 10) / 10 : null

  return { stats: base, grid }
}

function blobsFromGrid(grid: Float32Array, sharedMax: number): PressureHeatBlob[] {
  if (sharedMax <= 0) return []
  const out: PressureHeatBlob[] = []
  for (let row = 0; row < HEAT_ROWS; row++) {
    for (let col = 0; col < HEAT_COLS; col++) {
      const v = grid[row * HEAT_COLS + col] / sharedMax
      if (v < 0.12) continue
      out.push({
        x: ((col + 0.5) / HEAT_COLS) * 100,
        y: ((row + 0.5) / HEAT_ROWS) * 100,
        v,
      })
    }
  }
  return out
}

const cache = new WeakMap<MatchData, Map<string, PressingAnalytics>>()
const windowCache = new WeakMap<MatchData, Map<string, PressingWindowAnalytics>>()

/**
 * First-half vs second-half pressing analytics for one team, computed from the deterministic
 * 5 Hz tracking feed. Both halves respect the exact analysis scope `[fromSeconds, timeSeconds]`;
 * no data outside the range is used. Results are cached by exact rounded bounds.
 */
export function getPressingAnalytics(data: MatchData, team: TeamId, timeSeconds: number, fromSeconds = 0): PressingAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const key = `${team}:${cacheKeyNumber(startClock)}:${cacheKeyNumber(clock)}`
  let byKey = cache.get(data)
  if (!byKey) {
    byKey = new Map<string, PressingAnalytics>()
    cache.set(data, byKey)
  }
  const cached = byKey.get(key)
  if (cached) return cached

  const feed = getMatchFeed(data)
  const firstStart = Math.min(startClock, HALF_SECONDS)
  const firstEnd = Math.min(clock, HALF_SECONDS)
  const secondStart = Math.max(HALF_SECONDS, startClock)
  const secondEnd = Math.max(secondStart, Math.min(clock, data.durationSeconds))
  const first = buildHalf(feed, data, team, 'first', firstStart, Math.max(firstStart, firstEnd))
  const second = buildHalf(feed, data, team, 'second', secondStart, Math.max(secondStart, secondEnd))
  let sharedMax = 0
  for (const grid of [first.grid, second.grid]) {
    for (let i = 0; i < grid.length; i++) if (grid[i] > sharedMax) sharedMax = grid[i]
  }
  const analytics: PressingAnalytics = {
    team,
    firstHalf: first.stats,
    secondHalf: second.stats,
    heatCols: HEAT_COLS,
    heatRows: HEAT_ROWS,
    heatmaps: {
      first: blobsFromGrid(first.grid, sharedMax),
      second: blobsFromGrid(second.grid, sharedMax),
    },
  }
  byKey.set(key, analytics)
  return analytics
}

/**
 * Single-window pressing analytics for one exact analysis scope:
 * - heat: validated out-of-possession pressure distribution inside [fromSeconds, timeSeconds]
 * - actions: recorded pressure actions (recovery / pressing trigger / transition) inside the scope
 * - recoveries: real tracking possession flips where the team won the ball inside the scope
 * When the scope has no valid samples/events the arrays stay empty (never full-match fallback).
 */
export function getPressingWindowAnalytics(
  data: MatchData,
  team: TeamId,
  timeSeconds: number,
  fromSeconds = 0,
): PressingWindowAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const key = `${team}:window:${cacheKeyNumber(startClock)}:${cacheKeyNumber(clock)}`
  let byKey = windowCache.get(data)
  if (!byKey) {
    byKey = new Map<string, PressingWindowAnalytics>()
    windowCache.set(data, byKey)
  }
  const cached = byKey.get(key)
  if (cached) return cached

  const feed = getMatchFeed(data)
  const built = buildHalf(feed, data, team, 'first', startClock, clock)
  let max = 0
  for (let i = 0; i < built.grid.length; i++) if (built.grid[i] > max) max = built.grid[i]
  const heat = blobsFromGrid(built.grid, max)

  const actions: PressingActionPoint[] = data.events
    .filter((event) => {
      if (event.team !== team) return false
      if (!PRESSING_ACTION_EVENT_TYPES.includes(event.type)) return false
      if (event.x == null || event.y == null) return false
      const time = eventTimeSeconds(event)
      return time >= startClock - 1e-6 && time <= clock + 1e-6
    })
    .map((event) => ({
      eventId: event.id,
      timeSeconds: eventTimeSeconds(event),
      x: event.x as number,
      y: event.y as number,
      type: event.type,
      playerId: event.playerId,
      playerName: event.playerName,
      team: event.team,
    }))
    .sort((a, b) => a.timeSeconds - b.timeSeconds)

  const recoveries: RecoveryPoint[] = []
  const rate = feed.rate
  const teamCode = team === 'home' ? 0 : 1
  if (clock > startClock + 1e-9) {
    const firstFrame = Math.max(1, Math.ceil(startClock * rate))
    const lastFrame = Math.min(feed.frameCount - 1, Math.floor(clock * rate))
    for (let i = firstFrame; i <= lastFrame; i++) {
      const prev = feed.possession[i - 1]
      const cur = feed.possession[i]
      if (prev === cur) continue
      if (prev !== teamCode && cur === teamCode) {
        const time = i / rate
        if (time >= startClock - 1e-6 && time <= clock + 1e-6) {
          recoveries.push({ timeSeconds: time, x: feed.ballX[i], y: feed.ballY[i] })
        }
      }
    }
  }

  const analytics: PressingWindowAnalytics = {
    team,
    fromSeconds: startClock,
    toSeconds: clock,
    minutes: built.stats.minutes,
    outOfPossessionMinutes: built.stats.outOfPossessionMinutes,
    samples: built.stats.samples,
    spells: built.stats.spells,
    pressureRate: built.stats.pressureRate,
    highPressShare: built.stats.highPressShare,
    ballDistance: built.stats.ballDistance,
    heatCols: HEAT_COLS,
    heatRows: HEAT_ROWS,
    heat,
    actions,
    recoveries,
  }
  byKey.set(key, analytics)
  return analytics
}

export function metricValue(stats: HalfPressingStats, metric: PressingMetricId): number | null {
  return stats[metric]
}
