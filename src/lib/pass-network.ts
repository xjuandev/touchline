import type { MatchData, Player, TeamId } from '../data/types'
import { getMatchFeed } from './sim/engine'

export interface PassNetworkNode {
  id: string
  x: number
  y: number
  passes: number
}

export interface PassNetworkEdge {
  from: string
  to: string
  count: number
  lastTimeSeconds: number
}

export interface PassNetworkAnalytics {
  team: TeamId
  nodes: PassNetworkNode[]
  edges: PassNetworkEdge[]
  totalLinks: number
  endSeconds: number
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const cache = new WeakMap<MatchData, Map<string, PassNetworkAnalytics>>()

interface CarrierRun {
  playerId: string
  team: TeamId
  startFrame: number
  endFrame: number
  frames: number
}

/**
 * Pass links inferred from consecutive tracked ball carriers in the 5 Hz feed:
 * when the nearest player to the ball changes to a team-mate while possession is retained,
 * the link is counted as a ball transfer (pass). Short nearest-player flickers are collapsed.
 * Node positions are each player's average tracked position up to the current clock.
 */
export function getPassNetwork(data: MatchData, team: TeamId, timeSeconds: number, fromSeconds = 0): PassNetworkAnalytics {
  const clock = clamp(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0, data.durationSeconds)
  const startClock = clamp(Number.isFinite(fromSeconds) ? fromSeconds : 0, 0, clock)
  const key = `${team}:${Math.round(startClock * 1000)}:${Math.round(clock * 1000)}`
  let byKey = cache.get(data)
  if (!byKey) {
    byKey = new Map<string, PassNetworkAnalytics>()
    cache.set(data, byKey)
  }
  const cached = byKey.get(key)
  if (cached) return cached

  const feed = getMatchFeed(data)
  const rate = feed.rate
  const N = feed.playerIds.length
  const maxFrame = Math.min(feed.frameCount - 1, Math.floor(clock * rate))
  const startFrame = Math.min(maxFrame, Math.max(0, Math.ceil(startClock * rate)))
  const players: Player[] = data.players

  const sumX = new Float64Array(N)
  const sumY = new Float64Array(N)
  let positionSamples = 0

  const runs: CarrierRun[] = []
  let current: CarrierRun | null = null
  for (let f = startFrame; f <= maxFrame; f++) {
    if (f % rate === 0) {
      positionSamples++
      const base = f * N
      for (let i = 0; i < N; i++) {
        sumX[i] += feed.playerX[base + i]
        sumY[i] += feed.playerY[base + i]
      }
    }
    if (feed.ballOpacity[f] < 0.5) {
      current = null
      continue
    }
    const bx = feed.ballX[f]
    const by = feed.ballY[f]
    let nearest = 0
    let best = Infinity
    for (let i = 0; i < N; i++) {
      const d = Math.hypot(feed.playerX[f * N + i] - bx, feed.playerY[f * N + i] - by)
      if (d < best) {
        best = d
        nearest = i
      }
    }
    const player = players[nearest]
    if (!current || current.playerId !== player.id) {
      if (current) runs.push(current)
      current = { playerId: player.id, team: player.team, startFrame: f, endFrame: f, frames: 1 }
    } else {
      current.endFrame = f
      current.frames++
    }
  }
  if (current) runs.push(current)

  // Collapse very short carrier flickers into the previous stable run.
  const stable: CarrierRun[] = []
  for (const run of runs) {
    const prev = stable[stable.length - 1]
    if (run.frames < 2 && prev && prev.playerId !== run.playerId && run.startFrame - prev.endFrame <= 4) {
      prev.endFrame = run.endFrame
      prev.frames += run.frames
    } else {
      stable.push({ ...run })
    }
  }

  const linkCounts = new Map<string, { count: number; lastTimeSeconds: number }>()
  const playerPasses = new Map<string, number>()
  for (let idx = 1; idx < stable.length; idx++) {
    const prev = stable[idx - 1]
    const next = stable[idx]
    if (prev.playerId === next.playerId) continue
    if (prev.team !== team || next.team !== team) continue
    if (next.startFrame - prev.endFrame > rate * 3) continue
    const linkKey = `${prev.playerId}>${next.playerId}`
    const existing = linkCounts.get(linkKey)
    const lastTimeSeconds = next.endFrame / rate
    linkCounts.set(linkKey, {
      count: (existing?.count ?? 0) + 1,
      lastTimeSeconds: Math.max(existing?.lastTimeSeconds ?? 0, lastTimeSeconds),
    })
    playerPasses.set(prev.playerId, (playerPasses.get(prev.playerId) ?? 0) + 1)
    playerPasses.set(next.playerId, (playerPasses.get(next.playerId) ?? 0) + 1)
  }

  const nodes: PassNetworkNode[] = data.players
    .map((p, i) => ({
      id: p.id,
      x: positionSamples > 0 ? sumX[i] / positionSamples : p.x,
      y: positionSamples > 0 ? sumY[i] / positionSamples : p.y,
      passes: playerPasses.get(p.id) ?? 0,
    }))
    .filter((node) => data.players.find((p) => p.id === node.id)?.team === team)

  const edges: PassNetworkEdge[] = [...linkCounts.entries()]
    .map(([linkKey, value]) => {
      const [from, to] = linkKey.split('>')
      return { from, to, count: value.count, lastTimeSeconds: value.lastTimeSeconds }
    })
    .sort((a, b) => b.count - a.count)

  const analytics: PassNetworkAnalytics = {
    team,
    nodes,
    edges,
    totalLinks: edges.reduce((sum, e) => sum + e.count, 0),
    endSeconds: clock,
  }
  byKey.set(key, analytics)
  return analytics
}
