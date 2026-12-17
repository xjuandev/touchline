import { useMemo, useState } from 'react'
import type { MatchData, MatchEvent, Player, TeamId } from '../../data/types'
import { sampleMatchFrame, samplePlayerPosition, possessionTeamAt, ballCarrierId, nearestEvent, eventTimeSeconds, formatClock } from '../../lib/match-state'
import { eventTitle, roleLabel, t, type Locale } from '../../lib/i18n'
import { buildPressureField } from '../../lib/pitch-density'

export interface PitchLayers {
  heatmap: boolean
  trails: boolean
  passingLanes: boolean
  defensiveLine: boolean
  compactness: boolean
  pressureZones: boolean
  shotMap: boolean
}

export interface PitchHighlight {
  id?: string
  rects?: { x1: number; y1: number; x2: number; y2: number; color: string; fill?: string; label?: string; dashed?: boolean }[]
  lines?: { x1: number; y1: number; x2: number; y2: number; color: string; width?: number; dashed?: boolean; label?: string }[]
  markers?: { x: number; y: number; r?: number; color: string; fill?: string; label?: string; labelAnchor?: 'top' | 'bottom' }[]
  players?: { id: string; color: string; r?: number }[]
  caption?: string
}

interface Props {
  data: MatchData
  time: number
  layers: PitchLayers
  selectedPlayerId: string | null
  selectedTeam: TeamId | 'both'
  perspective?: 'in-possession' | 'out-of-possession' | 'transitions'
  locale: Locale
  flip?: boolean
  onSelectPlayer: (id: string) => void
  onClearPlayer?: () => void
  onEventClick?: (event: MatchEvent) => void
  /** Optional insight overlay drawn above the pitch (team blocks, mean positions, ball/player focus, movement). */
  highlight?: PitchHighlight | null
}

const W = 1050
const H = 680
const PAD = 28
const IW = W - PAD * 2
const IH = H - PAD * 2

const HEAT_STOPS: [number, [number, number, number]][] = [
  [0, [40, 120, 255]],
  [0.28, [49, 214, 195]],
  [0.5, [167, 227, 75]],
  [0.68, [255, 214, 80]],
  [0.84, [255, 130, 60]],
  [1, [255, 60, 70]],
]

function heatColor(v: number): [number, number, number] {
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    if (v <= HEAT_STOPS[i][0]) {
      const [t0, c0] = HEAT_STOPS[i - 1]
      const [t1, c1] = HEAT_STOPS[i]
      const f = (v - t0) / (t1 - t0)
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ]
    }
  }
  return [255, 60, 70]
}

const PRESSURE_STOPS: [number, [number, number, number]][] = [
  [0, [253, 230, 138]],
  [0.45, [251, 191, 36]],
  [0.75, [245, 158, 11]],
  [1, [234, 88, 12]],
]

function pressureColor(v: number): [number, number, number] {
  for (let i = 1; i < PRESSURE_STOPS.length; i++) {
    if (v <= PRESSURE_STOPS[i][0]) {
      const [t0, c0] = PRESSURE_STOPS[i - 1]
      const [t1, c1] = PRESSURE_STOPS[i]
      const f = (v - t0) / (t1 - t0)
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ]
    }
  }
  return [234, 88, 12]
}

interface HeatBlob {
  x: number
  y: number
  r: number
  color: string
  alpha: number
}

const HEAT_COLS = 40
const HEAT_ROWS = 26

/** Deterministic density field from the trailing window of the feed (canonical coordinates). */
function buildHeatmapBlobs(data: MatchData, time: number, ids: string[]): HeatBlob[] {
  if (ids.length === 0) return []

  const grid = new Float32Array(HEAT_COLS * HEAT_ROWS)
  const span = 300
  const start = Math.max(0, time - span)
  const end = Math.max(time, start + 0.001)
  const step = 5
  const sigma = 6.5 // in pitch units
  const cw = 100 / HEAT_COLS
  const ch = 100 / HEAT_ROWS
  const reachX = Math.ceil((sigma * 2.6) / cw)
  const reachY = Math.ceil((sigma * 2.6) / ch)

  for (let ts = start; ts <= time + 0.001; ts += step) {
    const w = 0.45 + 0.55 * ((ts - start) / (end - start))
    const t = Math.min(ts, data.durationSeconds)
    for (const id of ids) {
      const p = samplePlayerPosition(data, id, t)
      const gx = p.x / cw - 0.5
      const gy = p.y / ch - 0.5
      const ix = Math.round(gx)
      const iy = Math.round(gy)
      for (let dy = -reachY; dy <= reachY; dy++) {
        const row = iy + dy
        if (row < 0 || row >= HEAT_ROWS) continue
        const ddy = row - gy
        for (let dx = -reachX; dx <= reachX; dx++) {
          const col = ix + dx
          if (col < 0 || col >= HEAT_COLS) continue
          const ddx = col - gx
          const d2 = ddx * ddx + ddy * ddy
          grid[row * HEAT_COLS + col] += w * Math.exp(-d2 / (2 * sigma * sigma))
        }
      }
    }
  }

  let max = 0
  for (let i = 0; i < grid.length; i++) if (grid[i] > max) max = grid[i]
  if (max <= 0) return []

  // Smooth blobs (no visible grid): dense soft dots blurred as one group.
  const blobs: HeatBlob[] = []
  for (let row = 0; row < HEAT_ROWS; row++) {
    for (let col = 0; col < HEAT_COLS; col++) {
      const v = grid[row * HEAT_COLS + col] / max
      if (v < 0.15) {
        if (v >= 0.04) {
          const [r, g, b] = heatColor(0.08 + v * 1.4)
          blobs.push({
            x: (col + 0.5) * cw,
            y: (row + 0.5) * ch,
            r: cw * (1 + v * 1.4),
            color: `rgb(${r},${g},${b})`,
            alpha: 0.012 + v * 0.16,
          })
        }
        continue
      }
      const [r, g, b] = heatColor(Math.min(1, Math.pow(v, 0.74)))
      blobs.push({
        x: (col + 0.5) * cw,
        y: (row + 0.5) * ch,
        r: cw * (1.2 + v * 0.95),
        color: `rgb(${r},${g},${b})`,
        alpha: 0.022 + Math.pow(v, 1.1) * 0.105,
      })
    }
  }
  return blobs
}

function PlayerNode({
  player,
  x,
  y,
  selected,
  dimmed,
  hasBall,
  onClick,
  onHover,
  onLeave,
  locale,
  teamName,
}: {
  player: Player
  x: number
  y: number
  selected: boolean
  dimmed: boolean
  hasBall: boolean
  onClick: () => void
  onHover: (e: React.MouseEvent) => void
  onLeave: () => void
  locale: Locale
  teamName: string
}) {
  const isHome = player.team === 'home'
  const fill = isHome ? '#10b981' : '#a855f7'
  const stroke = isHome ? '#6ee7d8' : '#e9d5ff'
  const glow = isHome ? 'rgba(34,211,238,0.55)' : 'rgba(168,85,247,0.55)'
  return (
    <g
      className={`player-node ${selected ? 'selected' : ''}`}
      transform={`translate(${x},${y})`}
      role="button"
      tabIndex={0}
      aria-label={`${player.name}, ${player.number}, ${roleLabel(locale, player.role)}, ${teamName}`}
      aria-pressed={selected}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          onClick()
        }
      }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onBlur={onLeave}
      style={{ opacity: dimmed ? 0.16 : 1, filter: dimmed ? 'grayscale(0.55)' : 'none', transition: 'opacity 0.2s, filter 0.2s' }}
    >
      {hasBall && <circle r={22} fill="none" stroke="#f5f7fa" strokeWidth={1.5} strokeDasharray="3 2" opacity={0.9} />}
      <circle className="player-halo" r={20} fill="none" stroke={glow} strokeWidth={2.5} opacity={selected ? 1 : 0} />
      {selected && <circle r={27} fill="none" stroke={glow} strokeWidth={1} opacity={0.35} />}
      <circle className="player-ring" r={14} fill={fill} stroke={stroke} strokeWidth={2} />
      <circle r={14} fill="url(#playerGloss)" />
      <text className="player-label" y={1}>{player.number}</text>
    </g>
  )
}

export function Pitch({ data, time, layers, selectedPlayerId, selectedTeam, perspective, locale, flip = false, onSelectPlayer, onClearPlayer, onEventClick, highlight = null }: Props) {
  const [hover, setHover] = useState<{ player: Player; x: number; y: number } | null>(null)
  const frame = useMemo(() => sampleMatchFrame(data, time), [data, time])
  const focusTeam: TeamId | 'both' = selectedTeam
  const carrierId = useMemo(() => ballCarrierId(data, frame.players, frame.ball), [data, frame])
  const pastEvents = useMemo(() => data.events.filter((e) => eventTimeSeconds(e) <= time + 0.5), [data.events, time])
  const activeEvent = useMemo(() => nearestEvent(pastEvents, time, 45), [pastEvents, time])
  const possTeam = useMemo(() => possessionTeamAt(data, time), [data, time])

  // Display transform: canonical frame (home attacks left->right) or rotated 180 degrees.
  const toX = (x: number) => PAD + ((flip ? 100 - x : x) / 100) * IW
  const toY = (y: number) => PAD + ((flip ? 100 - y : y) / 100) * IH

  // Heatmap density grid, refreshed on a coarse time bucket (memoized to avoid per-frame work).
  const heatBucket = Math.floor(time / 2) * 2
  // A selected player scopes the heatmap to that player only; otherwise it follows the team focus.
  const heatPlayerIds = useMemo(() => {
    if (selectedPlayerId) return [selectedPlayerId]
    return data.players
      .filter((p) => p.position !== 'GK' && (focusTeam === 'both' || p.team === focusTeam))
      .map((p) => p.id)
  }, [data.players, selectedPlayerId, focusTeam])
  const heatBlobs = useMemo(
    () => (layers.heatmap ? buildHeatmapBlobs(data, Math.min(heatBucket, data.durationSeconds), heatPlayerIds) : []),
    [layers.heatmap, data, heatBucket, heatPlayerIds],
  )
  const heatScope = useMemo(() => {
    if (selectedPlayerId) {
      const p = data.players.find((x) => x.id === selectedPlayerId)
      return p ? `#${p.number} ${p.name}` : ''
    }
    if (focusTeam === 'both') return t(locale, 'layers.bothTeams')
    return data[focusTeam].short
  }, [data, selectedPlayerId, focusTeam, locale])

  // Trails are only drawn when the Trails layer is active (selection alone shows a clean circular halo).
  const trails = useMemo(() => {
    if (!layers.trails) return []
    const ids = selectedPlayerId
      ? [selectedPlayerId]
      : focusTeam === 'both'
        ? [
            ...data.players.filter((p) => p.team === 'home' && p.position !== 'GK').slice(0, 3).map((p) => p.id),
            ...data.players.filter((p) => p.team === 'away' && p.position !== 'GK').slice(0, 3).map((p) => p.id),
          ]
        : data.players.filter((p) => p.team === focusTeam && p.position !== 'GK').slice(0, 5).map((p) => p.id)
    const start = Math.max(0, time - 9)
    return ids.map((id) => {
      const pts: { x: number; y: number; t: number }[] = []
      const samples = 22
      for (let k = 0; k <= samples; k++) {
        const ts = start + ((time - start) * k) / samples
        const p = samplePlayerPosition(data, id, ts)
        pts.push({ x: p.x, y: p.y, t: ts })
      }
      return { id, pts }
    })
  }, [data, selectedPlayerId, focusTeam, time, layers.trails])

  const passLanes = useMemo(() => {
    if (!layers.passingLanes) return []
    const homePairs: [string, string, number][] = [
      ['h4','h6',18],['h6','h8',22],['h8','h11',16],['h6','h7',14],['h7','h9',15],['h3','h7',12],['h2','h9',10],['h8','h10',20],['h10','h9',11],['h5','h11',9]
    ]
    const awayPairs: [string, string, number][] = [
      ['a3','a6',14],['a4','a7',14],['a6','a9',16],['a7','a9',14],['a9','a11',18],['a2','a10',12],['a5','a8',12],['a10','a11',10],['a8','a11',10],['a6','a7',10]
    ]
    const pairs = focusTeam === 'away' ? awayPairs : focusTeam === 'home' ? homePairs : [...homePairs.slice(0, 6), ...awayPairs.slice(0, 6)]
    return pairs
      .map(([a, b, w]) => {
        const pa = frame.players[a] ?? data.players.find((p) => p.id === a)
        const pb = frame.players[b] ?? data.players.find((p) => p.id === b)
        if (!pa || !pb) return null
        const color = focusTeam === 'both'
          ? (a.startsWith('h') ? 'rgba(34,211,238,0.42)' : 'rgba(168,85,247,0.46)')
          : 'rgba(34,211,238,0.55)'
        return { a, b, w, color, x1: toX(pa.x), y1: toY(pa.y), x2: toX(pb.x), y2: toY(pb.y) }
      })
      .filter((lane): lane is NonNullable<typeof lane> => Boolean(lane))
  }, [frame.players, data.players, focusTeam, flip, layers.passingLanes])

  const defLines = useMemo(() => {
    const teams: TeamId[] = focusTeam === 'both' ? ['home', 'away'] : [focusTeam]
    return teams.map((team) => {
      const ids = team === 'away' ? ['a2','a3','a4','a5'] : ['h2','h3','h4','h5']
      const pts = ids.map(id => {
        const p = frame.players[id] || {x:20,y:50}
        return { x: toX(p.x), y: toY(p.y) }
      }).sort((a,b)=>a.y-b.y)
      return { team, pts, color: team === 'home' ? '#10b981' : '#c4b5fd' }
    })
  }, [frame.players, focusTeam, flip])

  const shots = useMemo(
    () => data.events.filter((e) => {
      if (!(e.type === 'shot' || e.type === 'goal' || e.type === 'save')) return false
      if (eventTimeSeconds(e) > time + 120) return false
      if (selectedPlayerId) return e.playerId === selectedPlayerId
      return focusTeam === 'both' || e.team === focusTeam
    }),
    [data.events, time, selectedPlayerId, focusTeam],
  )
  const pressureBucket = Math.floor(time / 4) * 4
  const pressureField = useMemo(
    () => (layers.pressureZones
      ? buildPressureField(data, Math.min(pressureBucket, data.durationSeconds), focusTeam, selectedPlayerId, { cols: 40, rows: 26, sigma: 2.6 })
      : null),
    [layers.pressureZones, data, pressureBucket, focusTeam, selectedPlayerId],
  )
  const pressureBlobs = pressureField?.blobs ?? []
  const pressureTeam = pressureField?.team ?? (focusTeam === 'both' ? 'home' : focusTeam)
  const pressureScope = data[pressureTeam].short
  const pressurePeak = pressureBlobs.reduce<{ x: number; y: number; v: number } | null>(
    (best, b) => (!best || b.v > best.v ? b : best),
    null,
  )

  const stateLabel = perspective === 'transitions'
    ? `${locale === 'es' ? 'Transición' : 'Transition'} · ${data[possTeam].short}`
    : locale === 'es'
      ? `${data[possTeam].short} con balón`
      : `${data[possTeam].short} in possession`
  const stateColor = possTeam === 'home' ? '#22d3ee' : '#a855f7'
  const activeEventPos = activeEvent && activeEvent.x != null && activeEvent.y != null ? { x: toX(activeEvent.x), y: toY(activeEvent.y) } : null

  return (
    <div className="pitch-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" role="img" aria-label={t(locale, 'pitch.aria')}
        onClick={() => { setHover(null); onClearPlayer?.() }}>
        <defs>
          <linearGradient id="grass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1f5e3b" />
            <stop offset="100%" stopColor="#276e46" />
          </linearGradient>
          <pattern id="mow" x="0" y="0" width="120" height={H} patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="60" height={H} fill="rgba(255,255,255,0.035)" />
            <rect x="60" y="0" width="60" height={H} fill="rgba(0,0,0,0.035)" />
          </pattern>
          <pattern id="pitchGrain" x="0" y="0" width="4" height="4" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.35" fill="rgba(255,255,255,0.04)" />
            <circle cx="3" cy="3" r="0.25" fill="rgba(0,0,0,0.05)" />
          </pattern>
          <radialGradient id="playerGloss" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.32)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </radialGradient>
          <clipPath id="pitchClip">
            <rect x={PAD} y={PAD} width={IW} height={IH} />
          </clipPath>
          <filter id="heatSmooth" x="-12%" y="-12%" width="124%" height="124%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation="16" />
          </filter>
          <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <marker id="arrowCyan" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M0,0 L6,3 L0,6 Z" fill="#49e2d2" />
          </marker>
        </defs>

        <rect x="0" y="0" width={W} height={H} fill="url(#grass)" />
        <rect x="0" y="0" width={W} height={H} fill="url(#mow)" />
        <rect x="0" y="0" width={W} height={H} fill="url(#pitchGrain)" />
        <radialGradient id="vignette" cx="50%" cy="50%" r="70%">
          <stop offset="0%" stopColor="rgba(0,0,0,0)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.18)" />
        </radialGradient>
        <rect x="0" y="0" width={W} height={H} fill="url(#vignette)" />

        {layers.heatmap && heatBlobs.length > 0 && (
          <g clipPath="url(#pitchClip)" style={{ pointerEvents: 'none' }}>
            <g filter="url(#heatSmooth)" opacity={0.92}>
              {heatBlobs.map((c, i) => {
                const x = flip ? 100 - c.x : c.x
                const y = flip ? 100 - c.y : c.y
                return (
                  <ellipse
                    key={i}
                    cx={PAD + (x / 100) * IW}
                    cy={PAD + (y / 100) * IH}
                    rx={(c.r / 100) * IW}
                    ry={(c.r / 100) * IH}
                    fill={c.color}
                    opacity={c.alpha}
                  />
                )
              })}
            </g>
          </g>
        )}

        <g stroke="var(--pitch-line)" strokeWidth="2" fill="none">
          <rect x={PAD} y={PAD} width={IW} height={IH} />
          <line x1={W/2} y1={PAD} x2={W/2} y2={H-PAD} />
          <circle cx={W/2} cy={H/2} r={73} />
          <circle cx={W/2} cy={H/2} r={3} fill="var(--pitch-line)" stroke="none" />
          <rect x={PAD} y={H/2 - 132} width={132} height={264} />
          <rect x={PAD} y={H/2 - 58} width={44} height={116} />
          <circle cx={PAD + 88} cy={H/2} r={3} fill="var(--pitch-line)" stroke="none" />
          <path d={`M ${PAD + 132} ${H/2 - 58} A 60 60 0 0 1 ${PAD + 132} ${H/2 + 58}`} />
          <rect x={W - PAD - 132} y={H/2 - 132} width={132} height={264} />
          <rect x={W - PAD - 44} y={H/2 - 58} width={44} height={116} />
          <circle cx={W - PAD - 88} cy={H/2} r={3} fill="var(--pitch-line)" stroke="none" />
          <path d={`M ${W - PAD - 132} ${H/2 - 58} A 60 60 0 0 0 ${W - PAD - 132} ${H/2 + 58}`} />
          <path d={`M ${PAD} ${PAD+18} A 18 18 0 0 0 ${PAD+18} ${PAD}`} />
          <path d={`M ${W-PAD-18} ${PAD} A 18 18 0 0 0 ${W-PAD} ${PAD+18}`} />
          <path d={`M ${PAD} ${H-PAD-18} A 18 18 0 0 1 ${PAD+18} ${H-PAD}`} />
          <path d={`M ${W-PAD-18} ${H-PAD} A 18 18 0 0 1 ${W-PAD} ${H-PAD-18}`} />
        </g>
        <g stroke="rgba(255,255,255,0.6)" strokeWidth="2" fill="rgba(255,255,255,0.04)">
          <rect x={PAD-10} y={H/2 - 36} width={10} height={72} />
          <rect x={W-PAD} y={H/2 - 36} width={10} height={72} />
        </g>

        {layers.pressureZones && pressureBlobs.length > 0 && (
          <g clipPath="url(#pitchClip)" style={{ pointerEvents: 'none' }}>
            <g filter="url(#heatSmooth)" opacity={0.92}>
              {pressureBlobs.map((b, i) => {
                const x = flip ? 100 - b.x : b.x
                const y = flip ? 100 - b.y : b.y
                const [r, g, bl] = pressureColor(Math.min(1, Math.pow(b.v, 0.78)))
                const radius = 2.6 + Math.pow(b.v, 0.85) * 4.2
                return (
                  <ellipse
                    key={i}
                    cx={PAD + (x / 100) * IW}
                    cy={PAD + (y / 100) * IH}
                    rx={(radius / 100) * IW}
                    ry={(radius / 100) * IH}
                    fill={`rgb(${r},${g},${bl})`}
                    opacity={0.025 + Math.pow(b.v, 1.1) * 0.11}
                  />
                )
              })}
            </g>
            {pressurePeak && (
              <g transform={`translate(${toX(pressurePeak.x)},${toY(pressurePeak.y)})`}>
                <circle r={22} fill="none" stroke="rgba(251,191,36,0.65)" strokeWidth={1.2} strokeDasharray="4 4" />
              </g>
            )}
          </g>
        )}

        {layers.compactness && (focusTeam === 'both' ? (['home', 'away'] as TeamId[]) : [focusTeam]).map((team) => {
          const ids = data.players.filter((p) => p.team === team && p.position !== 'GK').map((p) => p.id)
          const xs = ids.map((id) => (frame.players[id] || { x: 50 }).x)
          const ys = ids.map((id) => (frame.players[id] || { y: 50 }).y)
          const minX = Math.min(...xs) - 3, maxX = Math.max(...xs) + 3
          const minY = Math.min(...ys) - 4, maxY = Math.max(...ys) + 4
          const color = team === 'home' ? '74,163,255' : '176,124,255'
          return (
            <rect key={team} x={toX(minX)} y={toY(minY)} width={Math.abs(toX(maxX) - toX(minX))} height={Math.abs(toY(maxY) - toY(minY))}
              rx={18} fill={`rgba(${color},0.06)`} stroke={`rgba(${color},0.4)`} strokeWidth={1.2} strokeDasharray="6 5" />
          )
        })}

        {layers.defensiveLine && defLines.map((line) => line.pts.length >= 2 && (
          <g key={line.team}>
            <polyline points={line.pts.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke={line.color} strokeWidth={2.2} strokeDasharray="8 6" opacity={0.9} />
            {line.pts.map((p,i)=>(<circle key={i} cx={p.x} cy={p.y} r={3} fill={line.color} />))}
            <text x={line.pts[1].x + 10} y={line.pts[1].y - 10} fontSize="10" fill={line.color} fontFamily="DM Sans" fontWeight="700">
              {focusTeam === 'both' ? t(locale, 'map.teamLine', { team: data[line.team].short }) : t(locale, 'map.defensiveLine')}
            </text>
          </g>
        ))}

        {layers.passingLanes && (
          <g>
            {passLanes.map((l, i) => (
              <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2}
                stroke={l.color} strokeWidth={Math.max(1.2, l.w / 6)} strokeLinecap="round" />
            ))}
            {passLanes.filter((_,i)=>i%3===0).map((l,i)=>{
              const mx=(l.x1+l.x2)/2, my=(l.y1+l.y2)/2
              const ang=Math.atan2(l.y2-l.y1,l.x2-l.x1)*180/Math.PI
              return <g key={i} transform={`translate(${mx},${my}) rotate(${ang})`}>
                <polygon points="-5,-4 6,0 -5,4" fill={l.color} />
              </g>
            })}
          </g>
        )}

        {layers.trails && trails.length > 0 && (
          <g>
            {trails.map((tr) => {
              if (tr.pts.length < 2) return null
              const d = tr.pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.x)} ${toY(p.y)}`).join(' ')
              const player = data.players.find(p => p.id === tr.id)
              const selectedTrail = tr.id === selectedPlayerId
              const color = selectedTrail ? '#f8fafc' : player?.team === 'away' ? '#c084fc' : '#34d399'
              const first = tr.pts[0]
              const last = tr.pts[tr.pts.length - 1]
              const prev = tr.pts[tr.pts.length - 2]
              const x1 = toX(prev.x), y1 = toY(prev.y), x2 = toX(last.x), y2 = toY(last.y)
              const ang = Math.atan2(y2 - y1, x2 - x1)
              const size = selectedTrail ? 12 : 10
              const p1x = x2 - size * Math.cos(ang - 0.42), p1y = y2 - size * Math.sin(ang - 0.42)
              const p2x = x2 - size * Math.cos(ang + 0.42), p2y = y2 - size * Math.sin(ang + 0.42)
              return (
                <g key={tr.id} style={{ pointerEvents: 'none' }}>
                  <path d={d} fill="none" stroke={color} strokeWidth={selectedTrail ? 3.2 : 2.4} strokeLinecap="round" strokeLinejoin="round" opacity={selectedTrail ? 0.95 : 0.8} />
                  <circle cx={toX(first.x)} cy={toY(first.y)} r={selectedTrail ? 4 : 3.4} fill="rgba(10,18,29,0.9)" stroke={color} strokeWidth={1.5} opacity={0.85} />
                  <polygon points={`${x2},${y2} ${p1x},${p1y} ${p2x},${p2y}`} fill={color} opacity={0.95} />
                  <circle cx={x2} cy={y2} r={selectedTrail ? 4.2 : 3.6} fill="rgba(10,18,29,0.92)" stroke={color} strokeWidth={1.4} />
                </g>
              )
            })}
          </g>
        )}

        {layers.shotMap && (
          <g>
            {shots.map((s) => {
              if (s.x == null || s.y == null) return null
              const isGoal = s.type === 'goal' || s.outcome === 'goal'
              const isSaved = s.outcome === 'saved'
              const color = isGoal ? '#10b981' : isSaved ? '#f59e0b' : '#94a3b8'
              const active = activeEvent?.id === s.id
              return (
                <g
                  key={s.id}
                  className="shot-node"
                  transform={`translate(${toX(s.x)},${toY(s.y)})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t(locale, 'lib.goToMinute', { time: formatClock(eventTimeSeconds(s)) })} · ${eventTitle(locale, s)}`}
                  onClick={(e)=>{e.stopPropagation(); onEventClick?.(s)}}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onEventClick?.(s) } }}
                  style={{cursor:'pointer'}}
                >
                  {active && <circle r={16} fill="none" stroke={color} strokeWidth={1} opacity={0.7} />}
                  <line x1={-6} y1={-6} x2={6} y2={6} stroke={color} strokeWidth={1.8} />
                  <line x1={6} y1={-6} x2={-6} y2={6} stroke={color} strokeWidth={1.8} />
                  <circle r={8} fill="none" stroke={color} strokeWidth={1.2} opacity={0.85} />
                  {isGoal && <circle r={12} fill="none" stroke={color} strokeWidth={1} opacity={0.5} />}
                </g>
              )
            })}
          </g>
        )}

        {/* Active event marker */}
        {activeEventPos && activeEvent && (
          <g transform={`translate(${activeEventPos.x},${activeEventPos.y})`} style={{pointerEvents:'none'}}>
            <circle r={18} fill="rgba(49,214,195,0.08)" stroke="#22d3ee" strokeWidth={1.2} />
            <circle r={3} fill="#22d3ee" />
          </g>
        )}

        {data.players.map((p) => {
          const framePos = frame.players[p.id]
          if (!framePos) return null
          const pos = framePos
          const isSelected = selectedPlayerId === p.id
          return (
            <PlayerNode
              key={p.id}
              player={p}
              x={toX(pos.x)}
              y={toY(pos.y)}
              selected={isSelected}
              dimmed={focusTeam !== 'both' && p.team !== focusTeam}
              hasBall={carrierId === p.id}
              onClick={() => onSelectPlayer(p.id)}
              onHover={(e) => {
                const target = e.currentTarget as SVGGElement
                const svg = target.ownerSVGElement
                if (!svg) return
                const pt = svg.createSVGPoint()
                pt.x = e.clientX; pt.y = e.clientY
                const ctm = svg.getScreenCTM()
                const loc = ctm ? pt.matrixTransform(ctm.inverse()) : { x: toX(pos.x), y: toY(pos.y) }
                setHover({ player: p, x: loc.x, y: loc.y })
              }}
              onLeave={() => setHover(null)}
              locale={locale}
              teamName={p.team === 'home' ? data.home.name : data.away.name}
            />
          )
        })}

        {highlight ? (
          <g key={highlight.id ?? 'pitch-highlight'} className="pitch-insight-highlight" style={{ pointerEvents: 'none' }}>
            {highlight.rects?.map((rect, index) => {
              const x1 = toX(Math.min(rect.x1, rect.x2))
              const x2 = toX(Math.max(rect.x1, rect.x2))
              const y1 = toY(Math.min(rect.y1, rect.y2))
              const y2 = toY(Math.max(rect.y1, rect.y2))
              return (
                <g key={`hrect-${index}`}>
                  <rect
                    x={x1}
                    y={y1}
                    width={Math.max(4, x2 - x1)}
                    height={Math.max(4, y2 - y1)}
                    rx="14"
                    fill={rect.fill ?? 'rgba(52,211,153,0.10)'}
                    stroke={rect.color}
                    strokeWidth="2.2"
                    strokeDasharray={rect.dashed ? '9 6' : undefined}
                  />
                  {rect.label ? (
                    <text x={x1 + 14} y={y1 + 31} fontSize="22" fontWeight="800" fill={rect.color} stroke="rgba(5,12,17,0.9)" strokeWidth="5" style={{ paintOrder: 'stroke' }} fontFamily="DM Sans, sans-serif">
                      {rect.label}
                    </text>
                  ) : null}
                </g>
              )
            })}
            {highlight.lines?.map((line, index) => {
              const ax = toX(line.x1)
              const ay = toY(line.y1)
              const bx = toX(line.x2)
              const by = toY(line.y2)
              const mx = (ax + bx) / 2
              const my = (ay + by) / 2
              const labelWidth = line.label ? line.label.length * 10 + 20 : 0
              return (
                <g key={`hline-${index}`}>
                  <line x1={ax} y1={ay} x2={bx} y2={by} stroke={line.color} strokeWidth={line.width ?? 2.4} strokeLinecap="round" strokeDasharray={line.dashed ? '8 6' : undefined} />
                  <circle cx={ax} cy={ay} r="4.5" fill="rgba(8,14,18,0.92)" stroke={line.color} strokeWidth="1.8" />
                  <circle cx={bx} cy={by} r="4.5" fill={line.color} stroke="rgba(8,14,18,0.92)" strokeWidth="1.5" />
                  {line.label ? (
                    <g transform={`translate(${mx - labelWidth / 2}, ${my - 30})`}>
                      <rect width={labelWidth} height="28" rx="7" fill="rgba(7,13,18,0.94)" stroke={line.color} strokeWidth="1.2" />
                      <text x={labelWidth / 2} y="19" textAnchor="middle" fontSize="18" fontWeight="700" fill="#f1f8fc" fontFamily="DM Sans, sans-serif">{line.label}</text>
                    </g>
                  ) : null}
                </g>
              )
            })}
            {highlight.players?.map((ring) => {
              const pos = frame.players[ring.id]
              if (!pos) return null
              const radius = ring.r ?? 24
              return (
                <g key={`hplayer-${ring.id}`}>
                  <circle cx={toX(pos.x)} cy={toY(pos.y)} r={radius} fill="none" stroke={ring.color} strokeWidth="2.8" strokeDasharray="6 4" opacity="0.95" className="pitch-insight-ring" />
                  <circle cx={toX(pos.x)} cy={toY(pos.y)} r={radius + 4} fill="none" stroke={ring.color} strokeWidth="1" opacity="0.35" />
                </g>
              )
            })}
            {highlight.markers?.map((marker, index) => {
              const cx = toX(marker.x)
              const cy = toY(marker.y)
              const r = marker.r ?? 16
              return (
                <g key={`hmarker-${index}`} className="pitch-insight-marker">
                  <circle cx={cx} cy={cy} r={r} fill={marker.fill ?? 'rgba(9,15,20,0.30)'} stroke={marker.color} strokeWidth="2.2" />
                  <circle cx={cx} cy={cy} r={Math.max(3, r * 0.22)} fill={marker.color} />
                  {marker.label ? (
                    <text
                      x={cx}
                      y={marker.labelAnchor === 'bottom' ? cy + r + 25 : cy - r - 11}
                      textAnchor="middle"
                      fontSize="23"
                      fontWeight="800"
                      fill={marker.color}
                      stroke="rgba(5,12,17,0.9)"
                      strokeWidth="5"
                      style={{ paintOrder: 'stroke' }}
                      fontFamily="DM Sans, sans-serif"
                    >
                      {marker.label}
                    </text>
                  ) : null}
                </g>
              )
            })}
            {highlight.caption ? (() => {
              const text = highlight.caption.length > 40 ? `${highlight.caption.slice(0, 39)}…` : highlight.caption
              const boxWidth = 42 + text.length * 9.2
              return (
                <g transform={`translate(${PAD + 8}, ${H - PAD - 42})`}>
                  <rect width={boxWidth} height="32" rx="7" fill="rgba(8,15,21,0.92)" stroke="rgba(56,189,248,0.38)" strokeWidth="1.2" />
                  <circle cx="15" cy="16" r="5" fill="#38bdf8" />
                  <text x="28" y="21" fontSize="16.5" fontWeight="700" fill="#e4f2fc" fontFamily="DM Sans, sans-serif">{text}</text>
                </g>
              )
            })() : null}
          </g>
        ) : null}

        {/* Ball */}
        {(() => {
          const b = frame.ball
          return (
            <g transform={`translate(${toX(b.x)},${toY(b.y)})`} opacity={frame.ballOpacity} style={{pointerEvents:'none'}}>
              <circle r={7} fill="rgba(0,0,0,0.25)" cy={2} />
              <circle r={6} fill="#f5f7fa" stroke="#d7dde5" strokeWidth={1} />
              <path d="M-2-2 L1-3 L3 0 L1 3 L-2 2 Z" fill="#2a3442" />
              <circle r={6} fill="none" stroke="rgba(0,0,0,0.15)" strokeWidth={0.6} />
            </g>
          )
        })()}

        {/* Hover tooltip */}
        {hover && (
          <g transform={`translate(${Math.min(hover.x + 14, W - 205)}, ${Math.max(hover.y - 76, PAD + 10)})`} style={{pointerEvents:'none'}}>
            <rect x={0} y={0} width={190} height={70} rx={8} fill="rgba(12,18,28,0.95)" stroke="rgba(148,163,184,0.35)" />
            <text x={12} y={22} fontSize="14" fontFamily="DM Sans" fontWeight="700" fill="#eef4fa">{hover.player.name}</text>
            <text x={12} y={42} fontSize="12" fontFamily="DM Sans" fill="#9bb0c7">#{hover.player.number} · {roleLabel(locale, hover.player.role)}</text>
            <text x={12} y={59} fontSize="12" fontFamily="DM Sans" fill={hover.player.team==='home' ? '#67e8f9' : '#d8b4fe'}>{hover.player.team === 'home' ? data.home.name : data.away.name}</text>
          </g>
        )}

        <g transform={`translate(${W/2}, ${PAD + 22})`} style={{ pointerEvents: 'none' }}>
          <rect x={-138} y={-15} width={276} height={26} rx={5} fill="rgba(10,16,24,0.7)" stroke="rgba(255,255,255,0.14)" />
          <circle cx={-122} cy={-2} r={4} fill={stateColor} />
          <text x={0} y={2} textAnchor="middle" fontSize="12" fontFamily="DM Sans" fontWeight="700" fill="#e8eef6" letterSpacing="0.5">{stateLabel}</text>
        </g>

        {layers.heatmap && heatScope && (
          <g transform={`translate(${PAD + 12}, ${H - PAD - 34})`} style={{ pointerEvents: 'none' }}>
            <rect x={0} y={0} width={Math.max(150, 22 + heatScope.length * 7.2 + 130)} height={26} rx={5} fill="rgba(10,16,24,0.78)" stroke="rgba(255,255,255,0.14)" />
            <circle cx={13} cy={13} r={4} fill="#f59e0b" />
            <text x={24} y={17} fontSize="12" fontFamily="DM Sans" fontWeight="700" fill="#fde8c4">{t(locale, 'layer.heatmap.label')} · {heatScope}</text>
          </g>
        )}
        {layers.pressureZones && pressureScope && (
          <g transform={`translate(${PAD + 12}, ${layers.heatmap ? H - PAD - 66 : H - PAD - 34})`} style={{ pointerEvents: 'none' }}>
            <rect x={0} y={0} width={210} height={26} rx={5} fill="rgba(10,16,24,0.78)" stroke="rgba(255,255,255,0.14)" />
            <circle cx={13} cy={13} r={4} fill="#fbbf24" />
            <text x={24} y={17} fontSize="12" fontFamily="DM Sans" fontWeight="700" fill="#fde8c4">{t(locale, 'lib.pressureTeam', { team: pressureScope })}</text>
          </g>
        )}

      </svg>
    </div>
  )
}
