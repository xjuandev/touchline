import type { MatchData, TeamId } from '../data/types'
import { getMatchFeed } from './sim/engine'

export interface TurnoverCell {
  col: number
  row: number
  count: number
  share: number
  /** Recorded clock time (seconds) of the latest possession change in this cell. */
  sampleTimeSeconds: number
  /** Cell centre in canonical pitch coordinates (0-100). */
  x: number
  y: number
}

export interface TurnoverSide {
  total: number
  cells: TurnoverCell[]
  /** Counts in the team's own defensive, middle and attacking thirds. */
  thirds: [number, number, number]
  thirdShares: [number, number, number]
  topThird: 0 | 1 | 2
  topCell: TurnoverCell | null
  maxCount: number
}

export interface TurnoverAnalytics {
  team: TeamId
  cols: number
  rows: number
  lost: TurnoverSide
  won: TurnoverSide
  endSeconds: number
}

const COLS = 12
const ROWS = 8
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function emptySide(): TurnoverSide {
  return { total: 0, cells: [], thirds: [0, 0, 0], thirdShares: [0, 0, 0], topThird: 1, topCell: null, maxCount: 0 }
}

function thirdIndex(x: number, team: TeamId): 0 | 1 | 2 {
  // Distance from the team's own goal line: 0 = defensive third, 1 = middle, 2 = attacking third.
  const fromOwnGoal = team === 'home' ? x : 100 - x
  if (fromOwnGoal < 100 / 3) return 0
  if (fromOwnGoal < 200 / 3) return 1
  return 2
}

function buildSide(entries: Array<{ x: number; y: number; time: number }>, team: TeamId): TurnoverSide {
  if (entries.length === 0) return emptySide()
  const counts = new Map<string, { count: number; sampleTime: number }>()
  const thirds: [number, number, number] = [0, 0, 0]
  for (const entry of entries) {
    const col = clamp(Math.floor((clamp(entry.x, 0, 99.999) / 100) * COLS), 0, COLS - 1)
    const row = clamp(Math.floor((clamp(entry.y, 0, 99.999) / 100) * ROWS), 0, ROWS - 1)
    const key = `${col}:${row}`
    const prev = counts.get(key)
    // Keep the latest recorded flip time so clicking a cell seeks to a recent real example.
    counts.set(key, { count: (prev?.count ?? 0) + 1, sampleTime: Math.max(prev?.sampleTime ?? 0, entry.time) })
    thirds[thirdIndex(entry.x, team)]++
  }
  const total = entries.length
  const cells: TurnoverCell[] = [...counts.entries()].map(([key, value]) => {
    const [col, row] = key.split(':').map((v) => Number(v))
    return {
      col,
      row,
      count: value.count,
      share: Math.round((value.count / total) * 100),
      sampleTimeSeconds: value.sampleTime,
      x: ((col + 0.5) / COLS) * 100,
      y: ((row + 0.5) / ROWS) * 100,
    }
  })
  const topCell = [...cells].sort((a, b) => b.count - a.count || b.sampleTimeSeconds - a.sampleTimeSeconds)[0] ?? null
  const maxCount = cells.reduce((max, c) => Math.max(max, c.count), 0)
  const topThird = (thirds.indexOf(Math.max(...thirds)) as 0 | 1 | 2) ?? 1
  return {
    total,
    cells,
    thirds,
    thirdShares: thirds.map((n) => Math.round((n / total) * 100)) as [number, number, number],
    topThird,
    topCell,
    maxCount,
  }
}

const cache = new WeakMap<MatchData, Map<string, TurnoverAnalytics>>()

/**
 * Possession-change map computed from the 5 Hz feed up to the current clock:
 * - lost: frames where `team` had possession and the opponent won it (location where the ball was lost);
 * - won: frames where the opponent had possession and `team` won it back (location of the recovery).
 * Aggregated into a 12 x 8 pitch grid with third shares; clicking a cell can seek to a real instance.
 */
export function getTurnoverAnalytics(data: MatchData, team: TeamId, timeSeconds: number, fromSeconds = 0): TurnoverAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const startFrame = Math.max(1, Math.floor(startClock * 5))
  const key = `${team}:${Math.round(startClock * 1000)}:${Math.round(clock * 1000)}`
  let byKey = cache.get(data)
  if (!byKey) {
    byKey = new Map<string, TurnoverAnalytics>()
    cache.set(data, byKey)
  }
  const cached = byKey.get(key)
  if (cached) return cached

  const feed = getMatchFeed(data)
  const rate = feed.rate
  const teamCode = team === 'home' ? 0 : 1
  const lastFrame = Math.min(feed.frameCount - 1, Math.floor(clock * rate))
  const lost: Array<{ x: number; y: number; time: number }> = []
  const won: Array<{ x: number; y: number; time: number }> = []

  for (let i = startFrame; i <= lastFrame; i++) {
    const time = i / rate
    if (time < 3) continue
    const prev = feed.possession[i - 1]
    const cur = feed.possession[i]
    if (prev === cur) continue
    const lostTime = (i - 1) / rate
    if (prev === teamCode && cur !== teamCode && lostTime >= startClock - 1e-6) {
      lost.push({ x: feed.ballX[i - 1], y: feed.ballY[i - 1], time: lostTime })
    } else if (prev !== teamCode && cur === teamCode && time >= startClock - 1e-6) {
      won.push({ x: feed.ballX[i], y: feed.ballY[i], time })
    }
  }

  const analytics: TurnoverAnalytics = {
    team,
    cols: COLS,
    rows: ROWS,
    lost: buildSide(lost, team),
    won: buildSide(won, team),
    endSeconds: clock,
  }
  byKey.set(key, analytics)
  return analytics
}
