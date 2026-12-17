import type { MatchData } from '../data/types'
import { eventTimeSeconds } from './match-state'
import { getMatchFeed } from './sim/engine'

export interface MomentumBin {
  index: number
  startSeconds: number
  endSeconds: number
  startMinute: number
  endMinute: number
  /** Territory momentum in [-1, 1]: average ball position (+ = Northbridge advanced, - = Riverside advanced). */
  value: number
  homePossession: number
  homeShots: number
  awayShots: number
  homeGoals: number
  awayGoals: number
  partial: boolean
}

export interface MomentumAnalytics {
  bins: MomentumBin[]
  average: number
  homeAhead: number
  strongestHome: MomentumBin | null
  strongestAway: MomentumBin | null
  endSeconds: number
}

const BIN_SECONDS = 5 * 60
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function momentumBinLabel(bin: MomentumBin): string {
  return `${Math.floor(bin.startSeconds / 60)}–${Math.ceil(bin.endSeconds / 60)}'`
}

const cache = new WeakMap<MatchData, Map<string, MomentumAnalytics>>()

/**
 * Territory momentum by five-minute blocks, computed from the 5 Hz tracking feed:
 * the average ball position on the pitch mapped to [-1, 1] (+ = Northbridge attacking half,
 * - = Riverside attacking half), plus possession share and recorded shots/goals in each block.
 * Only data up to `timeSeconds` is used; results are cached per 30-second clock bucket.
 */
export function getMomentumAnalytics(data: MatchData, timeSeconds: number, fromSeconds = 0): MomentumAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const cacheKey = `${Math.round(startClock * 1000)}:${Math.round(clock * 1000)}`
  let byKey = cache.get(data)
  if (!byKey) {
    byKey = new Map<string, MomentumAnalytics>()
    cache.set(data, byKey)
  }
  const cached = byKey.get(cacheKey)
  if (cached) return cached

  const feed = getMatchFeed(data)
  const rate = feed.rate
  const maxFrame = Math.min(feed.frameCount - 1, Math.floor(clock * rate))
  const bins: MomentumBin[] = []
  let index = 0
  for (let start = startClock; start < clock; start += BIN_SECONDS) {
    const end = Math.min(start + BIN_SECONDS, clock)
    if (end <= start) break
    const i0 = Math.min(maxFrame, Math.ceil(start * rate) + (start <= 0 ? 1 : 0))
    const i1 = Math.min(maxFrame, Math.floor(end * rate))
    if (i1 < i0) {
      index++
      continue
    }
    let sumX = 0
    let samples = 0
    let homeSamples = 0
    for (let i = i0; i <= i1; i += rate) {
      sumX += clamp((feed.ballX[i] - 50) / 50, -1, 1)
      if (feed.possession[i] === 0) homeSamples++
      samples++
    }
    if (samples === 0) {
      index++
      continue
    }
    const windowStart = start
    const windowEnd = end
    const isLastBin = end >= clock - 1e-6
    const inBin = data.events.filter((e) => {
      const t = eventTimeSeconds(e)
      if (t < windowStart - 1e-6) return false
      return isLastBin ? t <= windowEnd + 1e-6 : t < windowEnd - 1e-6
    })
    const homeShots = inBin.filter((e) => e.team === 'home' && (e.type === 'shot' || e.type === 'goal')).length
    const awayShots = inBin.filter((e) => e.team === 'away' && (e.type === 'shot' || e.type === 'goal')).length
    const homeGoals = inBin.filter((e) => e.team === 'home' && e.type === 'goal').length
    const awayGoals = inBin.filter((e) => e.team === 'away' && e.type === 'goal').length
    bins.push({
      index: index++,
      startSeconds: start,
      endSeconds: end,
      startMinute: Math.floor(start / 60),
      endMinute: Math.ceil(end / 60),
      value: Math.round((sumX / samples) * 100) / 100,
      homePossession: Math.round((homeSamples / samples) * 100),
      homeShots,
      awayShots,
      homeGoals,
      awayGoals,
      partial: end < start + BIN_SECONDS,
    })
  }

  const average = bins.length > 0 ? Math.round((bins.reduce((sum, b) => sum + b.value, 0) / bins.length) * 100) / 100 : 0
  const homeAhead = bins.filter((b) => b.value > 0.02).length
  const strongestHome = bins.length > 0 ? [...bins].sort((a, b) => b.value - a.value)[0] : null
  const strongestAway = bins.length > 0 ? [...bins].sort((a, b) => a.value - b.value)[0] : null

  const analytics: MomentumAnalytics = { bins, average, homeAhead, strongestHome, strongestAway, endSeconds: clock }
  byKey.set(cacheKey, analytics)
  return analytics
}

/* ------------------------------------------------------------------ */
/* Territorial control heatmap                                         */
/* ------------------------------------------------------------------ */

export interface TerritoryZone {
  col: number
  row: number
  /** Share of on-ball time in this zone controlled by the home team (0–100), or null when no samples. */
  homeShare: number | null
  samples: number
  /** Latest tracked sample time in this zone (used to seek the timeline). */
  sampleTimeSeconds: number
  x: number
  y: number
}

export interface TerritoryAnalytics {
  cols: number
  rows: number
  zones: TerritoryZone[]
  overallHomeShare: number
  strongestHome: TerritoryZone | null
  strongestAway: TerritoryZone | null
  endSeconds: number
}

const TERRITORY_COLS = 5
const TERRITORY_ROWS = 3

export function getTerritoryControl(data: MatchData, timeSeconds: number, fromSeconds = 0): TerritoryAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const feed = getMatchFeed(data)
  const rate = feed.rate
  const maxFrame = Math.min(feed.frameCount - 1, Math.floor(clock * rate))
  const startFrame = Math.min(maxFrame, Math.max(0, Math.ceil(startClock * rate)))
  const homeCounts = new Int32Array(TERRITORY_COLS * TERRITORY_ROWS)
  const awayCounts = new Int32Array(TERRITORY_COLS * TERRITORY_ROWS)
  const latest = new Float32Array(TERRITORY_COLS * TERRITORY_ROWS)
  let totalHome = 0
  let totalAway = 0

  for (let i = startFrame; i <= maxFrame; i += rate) {
    if (feed.ballOpacity[i] < 0.5) continue
    const bx = feed.ballX[i]
    const by = feed.ballY[i]
    if (bx < 0 || bx > 100 || by < 0 || by > 100) continue
    const col = clamp(Math.floor((bx / 100) * TERRITORY_COLS), 0, TERRITORY_COLS - 1)
    const row = clamp(Math.floor((by / 100) * TERRITORY_ROWS), 0, TERRITORY_ROWS - 1)
    const idx = row * TERRITORY_COLS + col
    const t = i / rate
    if (feed.possession[i] === 0) {
      homeCounts[idx]++
      totalHome++
    } else {
      awayCounts[idx]++
      totalAway++
    }
    if (t > latest[idx]) latest[idx] = t
  }

  const zones: TerritoryZone[] = []
  for (let row = 0; row < TERRITORY_ROWS; row++) {
    for (let col = 0; col < TERRITORY_COLS; col++) {
      const idx = row * TERRITORY_COLS + col
      const h = homeCounts[idx]
      const a = awayCounts[idx]
      const samples = h + a
      zones.push({
        col,
        row,
        homeShare: samples > 0 ? Math.round((h / samples) * 100) : null,
        samples,
        sampleTimeSeconds: latest[idx],
        x: ((col + 0.5) / TERRITORY_COLS) * 100,
        y: ((row + 0.5) / TERRITORY_ROWS) * 100,
      })
    }
  }
  const withSamples = zones.filter((z) => z.homeShare != null && z.samples >= 8)
  const pool = withSamples.length > 0 ? withSamples : zones.filter((z) => z.homeShare != null)
  const strongestHome = pool.length > 0 ? [...pool].sort((a, b) => (b.homeShare ?? 50) - (a.homeShare ?? 50))[0] : null
  const strongestAway = pool.length > 0 ? [...pool].sort((a, b) => (a.homeShare ?? 50) - (b.homeShare ?? 50))[0] : null
  const total = totalHome + totalAway
  return {
    cols: TERRITORY_COLS,
    rows: TERRITORY_ROWS,
    zones,
    overallHomeShare: total > 0 ? Math.round((totalHome / total) * 100) : 50,
    strongestHome,
    strongestAway,
    endSeconds: clock,
  }
}
