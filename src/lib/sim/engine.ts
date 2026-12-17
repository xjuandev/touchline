import type { MatchData, Player, TeamId } from '../../data/types'

/**
 * Synthetic match feed.
 *
 * Produces a dense, deterministic tracking feed (5 Hz) for the full match and
 * interpolates it to display frame rate. The shape mirrors a real-time feed:
 * a fixed-rate buffer of frames that a renderer can sample at any time.
 *
 * Canonical frame convention: home always attacks left -> right (towards x=100),
 * away always attacks right -> left (towards x=0). The UI rotates the whole pitch
 * 180 degrees for the second half when showing the real "teams switched ends"
 * orientation.
 */

export const FEED_RATE = 5 // Hz (synthetic; real feeds are typically 10–25 Hz)
export const STEP = 1 / FEED_RATE
export const HALF_SECONDS = 45 * 60
export const KICKOFF_WINDOW = 4.2

export interface Vec {
  x: number
  y: number
}

export interface MatchFrame {
  t: number
  ball: Vec
  /** 1 = ball in play, 0 = dead ball (fades between restarts). */
  ballOpacity: number
  players: Record<string, Vec>
}

export interface MatchFeed {
  rate: number
  frameCount: number
  duration: number
  playerIds: string[]
  playerIndex: Record<string, number>
  ballX: Float32Array
  ballY: Float32Array
  ballOpacity: Float32Array
  playerX: Float32Array
  playerY: Float32Array
  possession: Uint8Array // 0 = home, 1 = away
  /** Optional active mask per frame/player for dataset-backed feeds with substitutions/missing rows. */
  active?: Uint8Array
}

type ScriptMode = 'pass' | 'carry' | 'loose' | 'shot' | 'dead'

interface BallSegment {
  start: number
  end: number
  team: TeamId
  mode: ScriptMode
  from: Vec
  to: Vec
  toId?: string
}

interface AnchorPlan {
  t: number
  team: TeamId
  endPos: Vec
  prep: number
  playerId?: string
  post: 'goal' | 'saved' | 'off-target' | 'corner' | 'hold'
  holdDur?: number
  kickoff?: boolean
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)
const opp = (team: TeamId): TeamId => (team === 'home' ? 'away' : 'home')
const roundStep = (seconds: number) => Math.max(STEP, Math.round(seconds / STEP) * STEP)

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Desired position for a player given the ball location and team phase.
 * Inputs are canonical coordinates; output is canonical.
 */
export function formationTarget(p: Player, ball: Vec, phase: 'attack' | 'defend'): Vec {
  const dir = p.team === 'home' ? 1 : -1
  const bx = ball.x
  const by = ball.y

  if (p.position === 'GK') {
    const goalX = p.team === 'home' ? 5.5 : 94.5
    const tx = goalX + (bx - 50) * 0.04
    const ty = 50 + (by - 50) * 0.2
    return { x: clamp(tx, 2.5, 97.5), y: clamp(ty, 41, 59) }
  }

  let tx = p.x
  let ty = p.y

  if (p.position === 'DF') {
    tx = p.x + (bx - 50) * 0.22 + dir * (phase === 'attack' ? 5 : -1.2)
    if (phase === 'attack' && p.role.includes('Back')) tx += dir * 3
    ty = phase === 'defend' ? 50 + (p.y - 50) * 0.84 + (by - 50) * 0.13 : p.y + (by - 50) * 0.12
  } else if (p.position === 'MF') {
    if (phase === 'attack') {
      const support = clamp(bx - dir * 12, 12, 88)
      tx = (p.x + (bx - 50) * 0.18) * 0.55 + support * 0.45
      if (p.role.includes('Attacking')) tx += dir * 2.5
      if (p.role.includes('Defensive')) {
        tx = p.team === 'home' ? Math.min(tx, bx - 6) : Math.max(tx, bx + 6)
      }
    } else {
      tx = p.x + (bx - 50) * 0.28 - dir * 1.2
    }
    ty = p.y + (by - 50) * 0.13 + (by - p.y) * 0.04
  } else {
    // Forwards
    if (phase === 'attack') {
      const runX = bx + dir * (p.role === 'Striker' ? 8 : 5)
      tx = (p.x + (bx - 50) * 0.2) * 0.55 + runX * 0.45
    } else {
      tx = p.x + (bx - 50) * 0.14
    }
    ty = p.role === 'Striker' ? 50 + (p.y - 50) * 0.4 + (by - 50) * 0.15 : p.y + (by - 50) * 0.07
  }

  return { x: clamp(tx, 3, 97), y: clamp(ty, 4, 96) }
}

/**
 * Legal kick-off shape: every player in their own half, outside the centre
 * circle, except the kick-off taker who stands next to the centre spot.
 */
export function kickoffTarget(p: Player, kickingTeam: TeamId): Vec {
  const home = p.team === 'home'
  let x = p.x
  let y = p.y
  if (p.position === 'GK') {
    x = home ? 6 : 94
    y = 50
  } else if (p.position === 'DF') {
    x = home ? 22 : 78
  } else if (p.position === 'MF') {
    x = home ? Math.min(p.x, 44) : Math.max(p.x, 56)
  } else {
    x = home ? 45 : 55
  }
  const isKicker = p.team === kickingTeam && p.id === (home ? 'h10' : 'a11')
  if (isKicker) {
    x = home ? 49.0 : 51.0
    y = 50
  } else {
    x = home ? Math.min(x, 48.5) : Math.max(x, 51.5)
    const dy = y - 50
    if (Math.hypot(x - 50, dy) < 9.4) {
      const dx = Math.sqrt(Math.max(0, 9.4 * 9.4 - dy * dy))
      x = home ? 50 - dx : 50 + dx
    }
  }
  return { x: clamp(x, 4, 96), y: clamp(y, 4, 96) }
}

/* ------------------------------------------------------------------ */
/* Ball script: possession spells, passes and event-anchored plays     */
/* ------------------------------------------------------------------ */

function buildAnchors(data: MatchData): AnchorPlan[] {
  const anchors: AnchorPlan[] = []
  const events = [...data.events].sort((a, b) => a.minute * 60 + a.second - (b.minute * 60 + b.second))

  for (const e of events) {
    const t = e.minute * 60 + e.second
    const pos: Vec = { x: e.x ?? 50, y: e.y ?? 50 }
    const playerId = data.players.some((p) => p.id === e.playerId) ? e.playerId : undefined

    if (e.type === 'goal') {
      anchors.push({ t, team: e.team, endPos: pos, prep: 14, playerId, post: 'goal' })
    } else if (e.type === 'shot') {
      anchors.push({ t, team: e.team, endPos: pos, prep: 12, playerId, post: e.outcome === 'saved' ? 'saved' : 'off-target' })
    } else if (e.type === 'save') {
      // Event team is the goalkeeper's team: the opposite side is shooting.
      anchors.push({ t, team: opp(e.team), endPos: pos, prep: 10, post: 'saved' })
    } else if (e.type === 'corner') {
      anchors.push({ t, team: e.team, endPos: pos, prep: 10, post: 'corner' })
    } else if (e.type === 'card' || e.type === 'foul') {
      // Free kick to the opposing team at the foul spot.
      anchors.push({ t, team: opp(e.team), endPos: pos, prep: 10, post: 'hold', holdDur: 0.8 })
    } else if (e.type === 'sub') {
      anchors.push({ t, team: e.team, endPos: pos, prep: 8, post: 'hold', holdDur: 1.2 })
    } else {
      anchors.push({ t, team: e.team, endPos: pos, prep: 8, playerId, post: 'hold', holdDur: 0.2 })
    }
  }

  // Second-half kickoff: away restarts from the centre spot at 45:00.
  anchors.push({ t: HALF_SECONDS, team: 'away', endPos: { x: 50, y: 50 }, prep: 5, post: 'hold', holdDur: 0.6, kickoff: true })

  return anchors.sort((a, b) => a.t - b.t)
}

function buildScript(data: MatchData): { segments: BallSegment[]; kickoffs: { t: number; team: TeamId }[] } {
  const rng = mulberry32(0x70c4a11e)
  const segs: BallSegment[] = []
  const kickoffs: { t: number; team: TeamId }[] = []
  const allPlayers = data.players
  const byTeam: Record<TeamId, Player[]> = {
    home: allPlayers.filter((p) => p.team === 'home'),
    away: allPlayers.filter((p) => p.team === 'away'),
  }

  let t = 0
  let pos: Vec = { x: 50, y: 50 }
  let poss: TeamId = 'home'
  let lastReceiver: string | undefined

  const add = (mode: ScriptMode, team: TeamId, to: Vec, duration: number, toId?: string) => {
    const start = t
    const end = Math.round((start + Math.max(STEP, roundStep(duration))) / STEP) * STEP
    segs.push({
      start,
      end,
      team,
      mode,
      from: { x: pos.x, y: pos.y },
      to: { x: to.x, y: to.y },
      toId,
    })
    t = end
    pos = { x: to.x, y: to.y }
    poss = team
  }

  const nearest = (team: TeamId, target: Vec, allowGk = false): string => {
    let bestId = byTeam[team][0].id
    let bestScore = Infinity
    for (const p of byTeam[team]) {
      if (!allowGk && p.position === 'GK') continue
      const est = formationTarget(p, pos, 'attack')
      let d = dist(est, target) + rng() * 3
      if (p.id === lastReceiver) d += 3
      if (d < bestScore) {
        bestScore = d
        bestId = p.id
      }
    }
    return bestId
  }

  const emitKickoff = (team: TeamId) => {
    poss = team
    lastReceiver = undefined
    const seq: [ScriptMode, Vec, number, string][] = team === 'home'
      ? [
          ['pass', { x: 44, y: 44 }, 0.6, 'h8'],
          ['carry', { x: 42, y: 42 }, 0.8, 'h8'],
          ['pass', { x: 36, y: 52 }, 0.8, 'h6'],
          ['pass', { x: 25, y: 42 }, 0.9, 'h4'],
          ['carry', { x: 23, y: 44 }, 0.8, 'h4'],
        ]
      : [
          ['pass', { x: 56, y: 56 }, 0.6, 'a9'],
          ['carry', { x: 58, y: 54 }, 0.8, 'a9'],
          ['pass', { x: 64, y: 48 }, 0.8, 'a7'],
          ['pass', { x: 75, y: 58 }, 0.9, 'a4'],
          ['carry', { x: 77, y: 56 }, 0.8, 'a4'],
        ]
    for (const [mode, to, dur, id] of seq) {
      add(mode, team, to, dur, id)
      lastReceiver = id
    }
  }

  const fillPlay = (until: number) => {
    let guard = 0
    while (until - t > 0.25 && guard++ < 300) {
      const startT = t
      const team = poss
      const dir = team === 'home' ? 1 : -1
      const spellEnd = Math.min(until, t + roundStep(12 + rng() * 14))
      let touches = 0

      while (t < spellEnd - 0.35 && touches < 8) {
        const remainingUntil = until - t
        const remainingSpell = spellEnd - t
        if (remainingUntil < STEP * 2) break

        if (rng() < 0.58 || touches === 0) {
          // Carry / dribble (takes a touch before the next pass)
          const stepX = rng() * 4 - 0.5
          const stepY = rng() * 5 - 2.5
          const to = { x: clamp(pos.x + dir * stepX, 5, 95), y: clamp(pos.y + stepY, 6, 94) }
          const carrier = lastReceiver || nearest(team, pos)
          const dur = roundStep(clamp(dist(pos, to) / 6.5, 0.8, 1.8))
          if (dur > remainingUntil - 0.05 || dur > remainingSpell + 0.4) break
          add('carry', team, to, dur, carrier)
        } else {
          // Pass
          const r = rng()
          let dx: number
          if (r < 0.08) dx = 24 + rng() * 16 // long ball
          else if (r < 0.22) dx = -(4 + rng() * 8) // backward pass
          else dx = 6 + rng() * 14
          const dy = rng() * 32 - 16
          const to = { x: clamp(pos.x + dir * dx, 5, 95), y: clamp(pos.y + dy, 6, 94) }
          const receiver = nearest(team, to)
          const dur = roundStep(clamp(dist(pos, to) / 19, 0.6, 2.2))
          if (dur > remainingUntil - 0.05 || dur > remainingSpell + 0.4) break
          add('pass', team, to, dur, receiver)
          lastReceiver = receiver
        }
        touches++
      }

      if (t === startT) break
      if (t < until - 0.25) {
        poss = opp(poss)
        lastReceiver = undefined
      }
    }
  }

  const playToAnchor = (anchor: AnchorPlan) => {
    const team = anchor.team
    const dir = team === 'home' ? 1 : -1
    poss = team
    const targetT = anchor.t
    let guard = 0

    while (targetT - t > 1.4 && guard++ < 60) {
      const remaining = targetT - t
      const toAnchor = { x: anchor.endPos.x - pos.x, y: anchor.endPos.y - pos.y }
      const closing = remaining <= 2.6
      const step = closing ? 0.62 : 0.32 + rng() * 0.28
      let to: Vec = {
        x: clamp(pos.x + toAnchor.x * step + dir * (rng() * 4 - 0.5) * (closing ? 0.25 : 1), 5, 95),
        y: clamp(pos.y + toAnchor.y * step + (rng() * 10 - 5) * (closing ? 0.25 : 1), 6, 94),
      }
      if (dist(pos, to) < 4) {
        to = { x: clamp(pos.x + dir * 11, 5, 95), y: clamp(pos.y + rng() * 8 - 4, 6, 94) }
      }
      const receiver = nearest(team, to)
      let dur = roundStep(clamp(dist(pos, to) / 19, 0.6, 1.6))
      if (remaining - dur < 0.8) {
        dur = Math.max(0.6, roundStep(remaining - 0.8))
      }
      if (dur > remaining - 0.6) break
      add('pass', team, to, dur, receiver)
      lastReceiver = receiver
    }

    const remaining = targetT - t
    if (remaining > 0.01) {
      const validPlayer = anchor.playerId && byTeam[team].some((p) => p.id === anchor.playerId)
      const receiver = validPlayer ? anchor.playerId : nearest(team, anchor.endPos, true)
      add('pass', team, anchor.endPos, Math.max(remaining, STEP), receiver)
      lastReceiver = receiver
    }
  }

  const emitPost = (anchor: AnchorPlan) => {
    const team = anchor.team
    const dir = team === 'home' ? 1 : -1

    if (anchor.post === 'goal' || anchor.post === 'saved' || anchor.post === 'off-target') {
      const yTarget =
        anchor.post === 'off-target' ? (rng() < 0.5 ? 36 : 64) : 47 + rng() * 6
      const xTarget =
        anchor.post === 'goal'
          ? clamp(anchor.endPos.x + dir * 9, -1.5, 101.5)
          : anchor.post === 'saved'
            ? (team === 'home' ? 98.5 : 1.5)
            : (team === 'home' ? 101.5 : -1.5)
      add('shot', team, { x: xTarget, y: yTarget }, 0.6)

      if (anchor.post === 'goal') {
        add('carry', team, { x: xTarget, y: yTarget }, 0.8)
        // Dead ball: fade out at the net and reappear at the centre spot for the kick-off.
        add('dead', team, { x: 50, y: 50 }, 0.6)
        poss = opp(team)
        pos = { x: 50, y: 50 }
        lastReceiver = undefined
        kickoffs.push({ t, team: poss })
        emitKickoff(poss)
      } else {
        const nextTeam = opp(team)
        add('carry', team, { x: xTarget, y: yTarget }, 0.8)
        const restart = nextTeam === 'home' ? { x: 5.5, y: 50 } : { x: 94.5, y: 50 }
        add('dead', team, restart, 0.6)
        poss = nextTeam
        pos = restart
        lastReceiver = undefined
      }
      return
    }

    if (anchor.post === 'corner') {
      const target: Vec = { x: team === 'home' ? 90 : 10, y: 46 + rng() * 8 }
      add('pass', team, target, 1.0, nearest(team, target, true))
      const nextTeam = opp(team)
      const clearTo: Vec = {
        x: team === 'home' ? 70 : 30,
        y: clamp(target.y + (rng() * 30 - 15), 20, 80),
      }
      add('loose', nextTeam, clearTo, 0.8)
      poss = nextTeam
      pos = clearTo
      lastReceiver = undefined
      return
    }

    const holdDur = anchor.holdDur ?? 0.8
    if (holdDur > 0) {
      add('carry', team, { x: pos.x, y: pos.y }, holdDur)
    }
  }

  // Kick-off at 0:00: home restarts from the centre spot.
  kickoffs.push({ t: 0, team: 'home' })
  emitKickoff('home')

  // Walk through the match, alternating open play and event-anchored plays.
  const anchors = buildAnchors(data)
  for (const anchor of anchors) {
    const prepStart = anchor.t - anchor.prep
    if (prepStart > t + 0.4) {
      fillPlay(prepStart)
    }
    if (anchor.t > t + 0.05) {
      playToAnchor(anchor)
    }
    // If rounding left us slightly past the anchor time, snap to the anchor spot.
    if (t > anchor.t + 0.25) {
      pos = { x: anchor.endPos.x, y: anchor.endPos.y }
    }
    if (anchor.kickoff) {
      // Second-half kick-off: away restarts from the centre spot.
      t = anchor.t
      poss = anchor.team
      pos = { x: 50, y: 50 }
      lastReceiver = undefined
      kickoffs.push({ t, team: anchor.team })
      emitKickoff(anchor.team)
    } else {
      emitPost(anchor)
    }
  }

  if (t < data.durationSeconds - 0.1) {
    fillPlay(data.durationSeconds)
  }

  return { segments: segs, kickoffs }
}

/* ------------------------------------------------------------------ */
/* Frame builder                                                       */
/* ------------------------------------------------------------------ */

function ballAt(seg: BallSegment, t: number): Vec {
  const span = Math.max(0.0001, seg.end - seg.start)
  let p = clamp((t - seg.start) / span, 0, 1)
  if (seg.mode === 'carry') p = p * p * (3 - 2 * p)
  else if (seg.mode === 'pass') p = 1 - Math.pow(1 - p, 1.35) // rolls and settles at the receiver's feet
  else if (seg.mode === 'loose') p = 1 - Math.pow(1 - p, 1.7)
  else if (seg.mode === 'shot') p = 1 - Math.pow(1 - p, 1.15)
  return { x: lerp(seg.from.x, seg.to.x, p), y: lerp(seg.from.y, seg.to.y, p) }
}

export function buildMatchFeed(data: MatchData): MatchFeed {
  const duration = data.durationSeconds
  const rate = FEED_RATE
  const frameCount = Math.round(duration * rate) + 1
  const N = data.players.length
  const playerIds = data.players.map((p) => p.id)
  const playerIndex: Record<string, number> = {}
  data.players.forEach((p, i) => { playerIndex[p.id] = i })

  const { segments: segs, kickoffs } = buildScript(data)

  const ballX = new Float32Array(frameCount)
  const ballY = new Float32Array(frameCount)
  const ballOpacity = new Float32Array(frameCount)
  const playerX = new Float32Array(frameCount * N)
  const playerY = new Float32Array(frameCount * N)
  const possession = new Uint8Array(frameCount)

  // Player state
  const px = new Float32Array(N)
  const py = new Float32Array(N)
  const vx = new Float32Array(N)
  const vy = new Float32Array(N)
  const tx = new Float32Array(N)
  const ty = new Float32Array(N)

  for (let i = 0; i < N; i++) {
    const start = kickoffTarget(data.players[i], 'home')
    px[i] = start.x
    py[i] = start.y
  }

  const dt = STEP
  const accelK = 1 - Math.exp(-dt * 5)
  const shapeK = 1 - Math.exp(-dt / 3.4)
  const shapeBall: Vec = { x: 50, y: 50 }
  // Displayed ball: stays at a player's feet (carry/pass/loose) instead of drifting alone;
  // only shots and dead-ball restarts travel freely.
  const dispBall: Vec = { x: 50, y: 50 }
  let dispBallInit = false
  let postShotCarry = false
  const cap = new Float32Array(N)

  let si = 0
  let lastKickReset = -1
  for (let f = 0; f < frameCount; f++) {
    const t = f * STEP
    while (si < segs.length - 1 && t >= segs[si].end - 1e-6) si++
    const seg = segs[si] ?? {
      start: 0, end: duration, team: 'home' as TeamId, mode: 'pass' as ScriptMode,
      from: { x: 50, y: 50 }, to: { x: 50, y: 50 },
    }
    const ball = ballAt(seg, t)
    const team = seg.team

    // Active kick-off window (0:00, after goals, start of 2nd half)
    let activeKickoff: { t: number; team: TeamId } | null = null
    for (const k of kickoffs) {
      if (t >= k.t - 1e-6 && t < k.t + KICKOFF_WINDOW) {
        if (!activeKickoff || k.t > activeKickoff.t) activeKickoff = k
      }
    }
    // Dead ball: snap both teams into the kick-off shape at the restart instant.
    for (const k of kickoffs) {
      if (k.t > 0 && lastKickReset !== k.t && t >= k.t - 1e-6 && t < k.t + 0.01) {
        for (let i = 0; i < N; i++) {
          const kt = kickoffTarget(data.players[i], k.team)
          px[i] = kt.x
          py[i] = kt.y
          vx[i] = 0
          vy[i] = 0
        }
        shapeBall.x = 50
        shapeBall.y = 50
        lastKickReset = k.t
      }
    }

    // The team block reacts to a smoothed ball position, like a real block shifting as play develops.
    shapeBall.x += (ball.x - shapeBall.x) * shapeK
    shapeBall.y += (ball.y - shapeBall.y) * shapeK

    // 1) Targets: kick-off shape before the ball is in play, team block otherwise
    for (let i = 0; i < N; i++) {
      const p = data.players[i]
      if (activeKickoff) {
        const kt = kickoffTarget(p, activeKickoff.team)
        tx[i] = kt.x
        ty[i] = kt.y
        cap[i] = p.position === 'GK' ? 1.6 : 2.2
      } else {
        const target = formationTarget(p, shapeBall, p.team === team ? 'attack' : 'defend')
        tx[i] = target.x
        ty[i] = target.y
        cap[i] = p.position === 'GK' ? 1.8 : p.position === 'DF' ? 2.0 : p.position === 'MF' ? 2.2 : 2.4
        if (p.team === team && p.position === 'FW') cap[i] = 2.8
      }
    }

    // 2) Script overrides (pass receiver / ball carrier) sprint to their targets
    if (seg.toId && playerIndex[seg.toId] !== undefined) {
      const i = playerIndex[seg.toId]
      const p = data.players[i]
      const dir = p.team === 'home' ? 1 : -1
      if (seg.mode === 'pass') {
        tx[i] = seg.to.x
        ty[i] = seg.to.y
        cap[i] = 7.1
      } else if (seg.mode === 'carry') {
        tx[i] = clamp(seg.to.x + dir * 1.4, 2, 98)
        ty[i] = seg.to.y
        cap[i] = 5.8
      }
    }

    // 3) Pressing: the two closest defenders to the ball step up when nearby (not at kick-off)
    let pressA = -1
    let pressB = -1
    let bestA = 30
    let bestB = 30
    for (let i = 0; i < N && !activeKickoff; i++) {
      const p = data.players[i]
      if (p.team === team || p.position === 'GK') continue
      const d = Math.hypot(px[i] - ball.x, py[i] - ball.y)
      if (d < bestA) {
        bestB = bestA
        pressB = pressA
        bestA = d
        pressA = i
      } else if (d < bestB) {
        bestB = d
        pressB = i
      }
    }
    const pressTarget = (i: number, offset: number) => {
      const p = data.players[i]
      const ownGoalDir = p.team === 'home' ? -1 : 1
      tx[i] = clamp(ball.x + ownGoalDir * offset, 3, 97)
      ty[i] = clamp(ball.y + (p.y > 50 ? 1.5 : -1.5) * (offset > 2 ? 1 : 0), 4, 96)
      cap[i] = 7.0
    }
    if (pressA >= 0 && bestA < 28) pressTarget(pressA, 1.4)
    if (pressB >= 0 && bestB < 24) pressTarget(pressB, 3)

    // 4) Integrate player movement with speed limit (jog to shape, sprint to ball/receiver)
    for (let i = 0; i < N; i++) {
      const dx = tx[i] - px[i]
      const dy = ty[i] - py[i]
      const d = Math.hypot(dx, dy)
      let c = cap[i]
      if (c > 4.5) c = d > 11 ? 6.8 : d > 6 ? 4.6 : 3.8
      const wanted = Math.min(c, d * 0.9)
      const dvx = d > 0.01 ? (dx / d) * wanted : 0
      const dvy = d > 0.01 ? (dy / d) * wanted : 0
      vx[i] += (dvx - vx[i]) * accelK
      vy[i] += (dvy - vy[i]) * accelK
      px[i] = clamp(px[i] + vx[i] * dt, 2, 98)
      py[i] = clamp(py[i] + vy[i] * dt, 2, 98)
    }

    // 5) Write frame
    const base = f * N
    for (let i = 0; i < N; i++) {
      playerX[base + i] = px[i]
      playerY[base + i] = py[i]
    }
    if (seg.mode === 'dead') {
      postShotCarry = false
      dispBall.x = clamp(ball.x, -1, 101)
      dispBall.y = clamp(ball.y, -1, 101)
      dispBallInit = true
    } else {
      if (seg.mode === 'shot') postShotCarry = true
      const freeBall = seg.mode === 'shot' || postShotCarry
      let desiredX = ball.x
      let desiredY = ball.y
      if (!freeBall) {
        // Attach the displayed ball to the nearest player's feet, keeping the direction of the scripted ball.
        let nearestI = 0
        let nearestD = Infinity
        for (let i = 0; i < N; i++) {
          const d = Math.hypot(px[i] - ball.x, py[i] - ball.y)
          if (d < nearestD) {
            nearestD = d
            nearestI = i
          }
        }
        const feetRadius = 1.5
        if (nearestD > feetRadius) {
          const k = feetRadius / nearestD
          desiredX = px[nearestI] + (ball.x - px[nearestI]) * k
          desiredY = py[nearestI] + (ball.y - py[nearestI]) * k
        }
      }
      if (!dispBallInit) {
        dispBall.x = desiredX
        dispBall.y = desiredY
        dispBallInit = true
      } else {
        const follow = 1 - Math.exp(-STEP / (freeBall ? 0.07 : 0.11))
        let dx = (desiredX - dispBall.x) * follow
        let dy = (desiredY - dispBall.y) * follow
        // Cap the displayed ball speed to a plausible fast pass (or shot) so switches never teleport.
        const len = Math.hypot(dx, dy)
        const maxStep = freeBall ? 8 : 4.8
        if (len > maxStep) {
          const k = maxStep / len
          dx *= k
          dy *= k
        }
        dispBall.x += dx
        dispBall.y += dy
      }
    }
    ballX[f] = clamp(dispBall.x, -1, 101)
    ballY[f] = clamp(dispBall.y, -1, 101)
    ballOpacity[f] = seg.mode === 'dead' ? 0 : 1
    possession[f] = team === 'home' ? 0 : 1
  }

  return { rate, frameCount, duration, playerIds, playerIndex, ballX, ballY, ballOpacity, playerX, playerY, possession }
}

/* ------------------------------------------------------------------ */
/* Feed queries (renderer side)                                        */
/* ------------------------------------------------------------------ */

const feedCache = new WeakMap<MatchData, MatchFeed>()

/** Build the existing MatchFeed shape from a validated SoccerTrack v2 compact replay. */
function buildReplayFeed(data: MatchData): MatchFeed {
  const replay = data.replay!
  const rate = replay.sampleRateHz
  const duration = data.durationSeconds
  const frameCount = Math.round(duration * rate) + 1
  const playerIds = data.players.map((p) => p.id)
  const playerIndex: Record<string, number> = {}
  data.players.forEach((p, i) => { playerIndex[p.id] = i })
  const N = playerIds.length
  const ballX = new Float32Array(frameCount)
  const ballY = new Float32Array(frameCount)
  const ballOpacity = new Float32Array(frameCount)
  const playerX = new Float32Array(frameCount * N)
  const playerY = new Float32Array(frameCount * N)
  const possession = new Uint8Array(frameCount)
  const active = new Uint8Array(frameCount * N)
  const secondHalfStart = data.clock.regularHalfSeconds
  const half1 = replay.halves[0]
  const half2 = replay.halves[1]
  const slotMaps = [0, 1].map((h) => {
    const half = h === 0 ? half1 : half2
    const map = new Array<number>(N).fill(-1)
    half.playerIds.forEach((id, slot) => {
      const globalIdx = playerIndex[id]
      if (globalIdx !== undefined) map[globalIdx] = slot
    })
    return map
  })
  const teamCodes = data.players.map((p) => (p.team === 'home' ? 0 : 1))
  let lastPossession = 0

  for (let f = 0; f < frameCount; f++) {
    const t = f / rate
    const useSecond = t >= secondHalfStart
    const half = useSecond ? half2 : half1
    const halfIndex = useSecond ? 1 : 0
    const localTime = useSecond ? t - secondHalfStart : t
    const sample = clamp(Math.round(localTime * rate), 0, Math.max(0, half.sampleCount - 1))
    for (let j = 0; j < N; j++) {
      const slot = slotMaps[halfIndex][j]
      const prevX = f > 0 ? playerX[(f - 1) * N + j] : 50
      const prevY = f > 0 ? playerY[(f - 1) * N + j] : 50
      if (slot < 0) {
        playerX[f * N + j] = prevX || 50
        playerY[f * N + j] = prevY || 50
        continue
      }
      const pBase = sample * half.playerIds.length * 2 + slot * 2
      const x = half.positions[pBase]
      const y = half.positions[pBase + 1]
      if (typeof x === 'number' && x >= 0 && typeof y === 'number' && y >= 0) {
        active[f * N + j] = 1
        playerX[f * N + j] = x
        playerY[f * N + j] = y
      } else {
        // Honest missing annotation: keep the slot inactive; interpolation helpers copy the last
        // recorded coordinate only so no phantom player appears at the centre.
        playerX[f * N + j] = prevX || 50
        playerY[f * N + j] = prevY || 50
      }
    }
    const bx = half.ballX[sample]
    const by = half.ballY[sample]
    const opacity = half.ballOpacity[sample]
    ballX[f] = typeof bx === 'number' && Number.isFinite(bx) ? bx : 50
    ballY[f] = typeof by === 'number' && Number.isFinite(by) ? by : 50
    ballOpacity[f] = typeof opacity === 'number' && Number.isFinite(opacity) ? opacity : 0

    const recordedOwner = half.ballOwner ? half.ballOwner[sample] : undefined
    if (recordedOwner === 0 || recordedOwner === 1) {
      lastPossession = recordedOwner
    } else if (recordedOwner === undefined && ballOpacity[f] > 0.5) {
      let nearest = 0
      let best = Infinity
      for (let j = 0; j < N; j++) {
        if (active[f * N + j] === 0) continue
        const dx = playerX[f * N + j] - ballX[f]
        const dy = playerY[f * N + j] - ballY[f]
        const d = dx * dx + dy * dy
        if (d < best) {
          best = d
          nearest = j
        }
      }
      lastPossession = teamCodes[nearest] ?? lastPossession
    }
    possession[f] = lastPossession
  }
  return { rate, frameCount, duration, playerIds, playerIndex, ballX, ballY, ballOpacity, playerX, playerY, possession, active }
}

export function getMatchFeed(data: MatchData): MatchFeed {
  let feed = feedCache.get(data)
  if (!feed) {
    feed = data.replay ? buildReplayFeed(data) : buildMatchFeed(data)
    feedCache.set(data, feed)
  }
  return feed
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Sample the feed at any time, interpolating players with Catmull-Rom and the ball linearly. */
export function sampleFeedFrame(feed: MatchFeed, time: number): MatchFrame {
  const tt = clamp(time, 0, feed.duration)
  const pf = tt * feed.rate
  const i0 = Math.min(feed.frameCount - 1, Math.floor(pf))
  const i1 = Math.min(feed.frameCount - 1, i0 + 1)
  const im1 = Math.max(0, i0 - 1)
  const ip2 = Math.min(feed.frameCount - 1, i1 + 1)
  const f = pf - i0
  const N = feed.playerIds.length

  const ball = {
    x: lerp(feed.ballX[i0], feed.ballX[i1], f),
    y: lerp(feed.ballY[i0], feed.ballY[i1], f),
  }
  // Soft fade around dead-ball restarts (one 0.2s frame before/after the hidden interval).
  const ballOpacity = lerp(feed.ballOpacity[i0], feed.ballOpacity[i1], f)

  const players: Record<string, Vec> = {}
  const nearestFrame = Math.min(feed.frameCount - 1, Math.max(0, Math.round(pf)))
  for (let j = 0; j < N; j++) {
    if (feed.active && feed.active[i0 * N + j] === 0 && feed.active[i1 * N + j] === 0) continue
    const x = catmullRom(
      feed.playerX[im1 * N + j],
      feed.playerX[i0 * N + j],
      feed.playerX[i1 * N + j],
      feed.playerX[ip2 * N + j],
      f,
    )
    const y = catmullRom(
      feed.playerY[im1 * N + j],
      feed.playerY[i0 * N + j],
      feed.playerY[i1 * N + j],
      feed.playerY[ip2 * N + j],
      f,
    )
    // If a substitution happens exactly between i0 and i1, hide the incoming player until i1.
    if (feed.active && feed.active[i0 * N + j] === 0 && nearestFrame === i0) continue
    players[feed.playerIds[j]] = { x: clamp(x, 1, 99), y: clamp(y, 1, 99) }
  }

  return { t: tt, ball, ballOpacity, players }
}

export function sampleFeedPlayer(feed: MatchFeed, playerIdx: number, time: number): Vec {
  const tt = clamp(time, 0, feed.duration)
  const pf = tt * feed.rate
  const i0 = Math.min(feed.frameCount - 1, Math.floor(pf))
  const i1 = Math.min(feed.frameCount - 1, i0 + 1)
  const f = pf - i0
  const N = feed.playerIds.length
  return {
    x: lerp(feed.playerX[i0 * N + playerIdx], feed.playerX[i1 * N + playerIdx], f),
    y: lerp(feed.playerY[i0 * N + playerIdx], feed.playerY[i1 * N + playerIdx], f),
  }
}

export function possessionAtFeedTime(feed: MatchFeed, time: number): TeamId {
  const frame = clamp(Math.round(clamp(time, 0, feed.duration) * feed.rate), 0, feed.frameCount - 1)
  return feed.possession[frame] === 0 ? 'home' : 'away'
}
