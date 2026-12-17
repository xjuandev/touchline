import type { MatchData, TeamId } from '../data/types'
import {
  eventTimeSeconds,
  possessionTeamAt,
  sampleBallPosition,
  samplePlayerPosition,
} from './match-state'

export interface DensityBlob {
  x: number
  y: number
  /** Normalised intensity 0..1. */
  v: number
}

export interface PressureField {
  team: TeamId
  cols: number
  rows: number
  blobs: DensityBlob[]
}

interface PressureOptions {
  cols?: number
  rows?: number
  sigma?: number
}

/** Team whose pressing is shown: selected player's team, focused team, or the team currently defending when both are shown. */
export function pressureTeamFor(
  data: MatchData,
  time: number,
  focusTeam: TeamId | 'both',
  selectedPlayerId: string | null,
): TeamId {
  if (selectedPlayerId) {
    const player = data.players.find((p) => p.id === selectedPlayerId)
    if (player) return player.team
  }
  if (focusTeam !== 'both') return focusTeam
  const owner = possessionTeamAt(data, time)
  return owner === 'home' ? 'away' : 'home'
}

/**
 * Live "pressure zones" field built from tracking:
 * - samples where the team is out of possession over the trailing 20 minutes;
 * - weights each defender by proximity to the ball (pressing intensity) plus a light block baseline;
 * - boosts documented recoveries, transitions, pressing triggers and fouls won/pressed.
 * Returns coarse blobs that both the main pitch and generated FootballPitch render as a heat-style density map.
 */
export function buildPressureField(
  data: MatchData,
  time: number,
  focusTeam: TeamId | 'both',
  selectedPlayerId: string | null,
  options: PressureOptions = {},
): PressureField {
  const cols = options.cols ?? 40
  const rows = options.rows ?? 26
  const sigma = options.sigma ?? 2.6
  const team = pressureTeamFor(data, time, focusTeam, selectedPlayerId)
  const selectedPlayer = selectedPlayerId ? data.players.find((p) => p.id === selectedPlayerId) ?? null : null
  const teamIds = selectedPlayer ? [selectedPlayer.id] : data.players.filter((p) => p.team === team && p.position !== 'GK').map((p) => p.id)
  const cw = 100 / cols
  const ch = 100 / rows
  const reachX = Math.ceil((sigma * 2.6))
  const reachY = Math.ceil((sigma * 2.6))

  const build = (ids: string[]) => {
    const grid = new Float32Array(cols * rows)
    const splat = (x: number, y: number, weight: number) => {
      const gx = x / cw - 0.5
      const gy = y / ch - 0.5
      const ix = Math.round(gx)
      const iy = Math.round(gy)
      for (let dy = -reachY; dy <= reachY; dy++) {
        const row = iy + dy
        if (row < 0 || row >= rows) continue
        const ddy = row - gy
        for (let dx = -reachX; dx <= reachX; dx++) {
          const col = ix + dx
          if (col < 0 || col >= cols) continue
          const ddx = col - gx
          const d2 = ddx * ddx + ddy * ddy
          grid[row * cols + col] += weight * Math.exp(-d2 / (2 * sigma * sigma))
        }
      }
    }

    const span = Math.min(1200, Math.max(60, time))
    const start = Math.max(0, time - span)
    const end = Math.max(time, start + 1)
    const step = 8

    for (let ts = start; ts <= time + 0.001; ts += step) {
      const owner = possessionTeamAt(data, ts)
      if (owner === team) continue // team has the ball, so it is not pressing at this instant
      const ball = sampleBallPosition(data, ts)
      const w = 0.45 + 0.55 * ((ts - start) / (end - start))
      for (const id of ids) {
        const pos = samplePlayerPosition(data, id, ts)
        const dist = Math.hypot(pos.x - ball.x, pos.y - ball.y)
        const proximity = dist < 26 ? Math.pow(1 - dist / 26, 1.6) : 0
        // Light baseline keeps the defensive block visible; proximity highlights active pressure.
        splat(pos.x, pos.y, w * (0.018 + proximity * 1.2))
      }
    }

    // Documented pressing actions add clear hotspots (recoveries, triggers, transitions, fouls).
    for (const e of data.events) {
      if (e.team !== team || e.x == null || e.y == null) continue
      if (!['recovery', 'transition', 'tactical', 'foul'].includes(e.type)) continue
      if (selectedPlayer && e.playerId !== selectedPlayer.id) continue
      const et = eventTimeSeconds(e)
      if (et > time || et < Math.max(0, time - 1800)) continue
      const w = 0.75 + 0.35 * ((et - start) / (end - start))
      splat(e.x, e.y, w * 1.25)
    }

    let max = 0
    for (let i = 0; i < grid.length; i++) if (grid[i] > max) max = grid[i]
    if (max <= 0) return { blobs: [] as DensityBlob[], max }
    const blobs: DensityBlob[] = []
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const v = grid[row * cols + col] / max
        if (v < 0.16) continue
        blobs.push({ x: (col + 0.5) * cw, y: (row + 0.5) * ch, v })
      }
    }
    return { blobs, max }
  }

  let built = build(teamIds)
  // If a selected player had no defensive samples in the window, fall back to the team's pressure map.
  if (selectedPlayer && built.max <= 1e-6) {
    const fallbackIds = data.players.filter((p) => p.team === team && p.position !== 'GK').map((p) => p.id)
    built = build(fallbackIds)
  }
  return { team, cols, rows, blobs: built.blobs }
}
