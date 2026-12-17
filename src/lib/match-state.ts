import type { MatchClockConfig, MatchData, MatchEvent, Player, TeamId } from '../data/types'
import {
  getMatchFeed,
  sampleFeedFrame,
  sampleFeedPlayer,
  possessionAtFeedTime,
  HALF_SECONDS,
  type MatchFrame,
} from './sim/engine'

export { HALF_SECONDS }
export type { MatchFrame }

export function isSecondHalf(time: number) {
  return time >= HALF_SECONDS
}

/** Sample the dense match feed at any time (canonical frame: home attacks left->right). */
export function sampleMatchFrame(data: MatchData, time: number): MatchFrame {
  return sampleFeedFrame(getMatchFeed(data), time)
}

/** Single-player lookup used for trails without allocating a full frame. */
export function samplePlayerPosition(data: MatchData, playerId: string, time: number) {
  const feed = getMatchFeed(data)
  const idx = feed.playerIndex[playerId]
  if (idx === undefined) return { x: 50, y: 50 }
  return sampleFeedPlayer(feed, idx, time)
}

/** Ball position at any second from the deterministic feed (canonical coordinates). */
export function sampleBallPosition(data: MatchData, time: number) {
  const feed = getMatchFeed(data)
  const tt = clamp(time, 0, feed.duration)
  const pf = tt * feed.rate
  const i0 = Math.min(feed.frameCount - 1, Math.floor(pf))
  const i1 = Math.min(feed.frameCount - 1, i0 + 1)
  const f = pf - i0
  return {
    x: lerp(feed.ballX[i0], feed.ballX[i1], f),
    y: lerp(feed.ballY[i0], feed.ballY[i1], f),
  }
}

export function possessionTeamAt(data: MatchData, time: number): TeamId {
  return possessionAtFeedTime(getMatchFeed(data), time)
}

export type MatchPhase = 'in-possession' | 'out-of-possession' | 'transitions'

const TRANSITION_EVENT_TYPES = new Set(['transition', 'recovery', 'tactical'])
const TRANSITION_WINDOW_SECONDS = 12

/** True when the clock sits on a turnover / pressing trigger (not just ordinary possession). */
export function isTransitionMoment(data: MatchData, time: number): boolean {
  return data.events.some(
    (e) => TRANSITION_EVENT_TYPES.has(e.type) && Math.abs(eventTimeSeconds(e) - time) <= TRANSITION_WINDOW_SECONDS,
  )
}

/** Phase that the real feed is showing for a team at a given second (used to keep the UI coherent). */
export function phaseForTeamAt(data: MatchData, team: TeamId, time: number): MatchPhase {
  if (isTransitionMoment(data, time)) return 'transitions'
  return possessionTeamAt(data, time) === team ? 'in-possession' : 'out-of-possession'
}

/**
 * Deterministic representative second for a phase and team.
 * - in-possession: team has the ball in the opponent half, away from set-piece/event noise.
 * - out-of-possession: opponent has the ball in the team's half (team defending).
 * - transitions: a turnover/recovery/counter event for that team (+2s).
 * Falls back to the current second when nothing matches.
 */
export function findPhaseMoment(data: MatchData, team: TeamId, phase: MatchPhase, fallbackSeconds: number): number {
  const anchor = Math.max(0, Math.min(data.durationSeconds, fallbackSeconds))
  if (phase === 'transitions') {
    const events = data.events
      .filter((e) => (e.type === 'transition' || e.type === 'recovery' || e.type === 'tactical'))
      .sort((a, b) => Math.abs(eventTimeSeconds(a) - anchor) - Math.abs(eventTimeSeconds(b) - anchor))
    const preferred = events.find((e) => e.team === team) ?? events[0]
    if (preferred) return Math.min(data.durationSeconds, Math.max(0, eventTimeSeconds(preferred) + 2))
    return anchor
  }

  const feed = getMatchFeed(data)
  const frameIndex = (t: number) => Math.max(0, Math.min(feed.frameCount - 1, Math.round(t * feed.rate)))
  const targetX = team === 'home'
    ? (phase === 'in-possession' ? 68 : 34)
    : (phase === 'in-possession' ? 32 : 66)
  let bestScore = -Infinity
  let bestSeconds = anchor

  // Prefer a stable moment near the technician's current minute, not a fixed minute of the match.
  for (let s = 4; s <= feed.duration - 4; s += 2) {
    const i = frameIndex(s)
    const im = frameIndex(s - 2)
    const ip = frameIndex(s + 2)
    if (feed.possession[i] !== feed.possession[im] || feed.possession[i] !== feed.possession[ip]) continue
    const owner: TeamId = feed.possession[i] === 0 ? 'home' : 'away'
    const x = feed.ballX[i]
    const inOpponentHalf = team === 'home' ? x > 52 : x < 48
    const inOwnHalf = team === 'home' ? x < 48 : x > 52
    const matches = phase === 'in-possession' ? owner === team && inOpponentHalf : owner !== team && inOwnHalf
    if (!matches) continue
    const zoneScore = Math.max(0, 6 - Math.abs(x - targetX) / 8)
    const distanceMinutes = Math.abs(s - anchor) / 60
    const nearScore = Math.max(0, 12 - distanceMinutes * 1.4)
    const score = nearScore + zoneScore
    if (score > bestScore) {
      bestScore = score
      bestSeconds = s
    }
  }
  return Math.max(0, Math.min(data.durationSeconds, bestSeconds))
}

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

export function formatStoppageClock(baseMinute: number, extraSeconds: number): string {
  const s = Math.max(0, Math.floor(extraSeconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${baseMinute}+${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

/** Match-clock/analysis formatter: regular MM:SS, and 90+MM:SS once regular time is exceeded. */
export function formatClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  if (s > 90 * 60) return formatStoppageClock(90, s - 90 * 60)
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

export interface MatchClockBounds {
  firstHalfRegularEnd: number
  /** End of first-half stoppage = half-time boundary = start of the second half on the playing timeline. */
  firstHalfEnd: number
  secondHalfStart: number
  secondHalfRegularEnd: number
  /** Authoritative final timestamp on the playing timeline (includes both stoppage periods). */
  fullTimeSeconds: number
  /** Authoritative final timestamp in match-clock/analysis seconds (includes second-half stoppage). */
  engineDurationSeconds: number
}

export function matchClockBounds(config: MatchClockConfig): MatchClockBounds {
  const regular = Math.max(0, config.regularHalfSeconds)
  const firstStoppage = Math.max(0, config.firstHalfStoppage.actualSeconds)
  const secondStoppage = Math.max(0, config.secondHalfStoppage.actualSeconds)
  const firstHalfEnd = regular + firstStoppage
  const secondHalfRegularEnd = firstHalfEnd + regular
  const derivedFullTime = secondHalfRegularEnd + secondStoppage
  const derivedEngine = regular * 2 + secondStoppage
  return {
    firstHalfRegularEnd: regular,
    firstHalfEnd,
    secondHalfStart: firstHalfEnd,
    secondHalfRegularEnd,
    fullTimeSeconds: Math.max(secondHalfRegularEnd, config.finalisation?.timelineSeconds ?? derivedFullTime),
    engineDurationSeconds: Math.max(regular * 2, config.finalisation?.matchSeconds ?? derivedEngine),
  }
}

/** Map a playing-timeline timestamp (includes first-half stoppage) to engine/analysis match seconds. */
export function timelineToMatchSeconds(timelineSeconds: number, config: MatchClockConfig): number {
  const bounds = matchClockBounds(config)
  const t = Math.max(0, Math.min(bounds.fullTimeSeconds, Number.isFinite(timelineSeconds) ? timelineSeconds : 0))
  if (t <= bounds.firstHalfRegularEnd) return t
  // The deterministic feed has no separate first-half stoppage segment: hold the 45:00 frame.
  if (t <= bounds.firstHalfEnd) return bounds.firstHalfRegularEnd
  return Math.max(0, Math.min(bounds.engineDurationSeconds, bounds.firstHalfRegularEnd + (t - bounds.firstHalfEnd)))
}

/** Map engine/analysis match seconds to the playing timeline (inserts the first-half stoppage offset). */
export function matchSecondsToTimeline(matchSeconds: number, config: MatchClockConfig): number {
  const bounds = matchClockBounds(config)
  const m = Math.max(0, Math.min(bounds.engineDurationSeconds, Number.isFinite(matchSeconds) ? matchSeconds : 0))
  if (m < bounds.firstHalfRegularEnd) return m
  return Math.min(bounds.fullTimeSeconds, bounds.firstHalfEnd + (m - bounds.firstHalfRegularEnd))
}

export interface TimelineClockParts {
  /** Regulation clock (MM:SS) shown as the primary time. */
  regulation: string
  /** Elapsed added time in the current half (MM:SS), shown separately when in stoppage time. */
  added: string | null
}

/** Separate regulation time and elapsed added time for the playing timeline. */
export function formatTimelineClockParts(timelineSeconds: number, config: MatchClockConfig): TimelineClockParts {
  const bounds = matchClockBounds(config)
  const t = Math.max(0, Math.min(bounds.fullTimeSeconds, Number.isFinite(timelineSeconds) ? timelineSeconds : 0))
  if (t <= bounds.firstHalfRegularEnd) return { regulation: formatClock(t), added: null }
  if (t < bounds.firstHalfEnd) {
    return { regulation: '45:00', added: formatStoppageExtra(t - bounds.firstHalfRegularEnd) }
  }
  if (t <= bounds.secondHalfRegularEnd) {
    return { regulation: formatClock(bounds.firstHalfRegularEnd + (t - bounds.firstHalfEnd)), added: null }
  }
  return { regulation: '90:00', added: formatStoppageExtra(t - bounds.secondHalfRegularEnd) }
}

function formatStoppageExtra(extraSeconds: number): string {
  const s = Math.max(0, Math.floor(extraSeconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Football clock on the playing timeline: 45+02:15 and 90+04:32 for stoppage periods. */
export function formatTimelineClock(timelineSeconds: number, config: MatchClockConfig): string {
  const parts = formatTimelineClockParts(timelineSeconds, config)
  return parts.added ? `${parts.regulation.replace(/:00$/, '')}+${parts.added}` : parts.regulation
}

/** First half includes its stoppage time; second half starts at the half-time boundary. */
export function halfAtTimeline(timelineSeconds: number, config: MatchClockConfig): 'first' | 'second' {
  return timelineSeconds < matchClockBounds(config).firstHalfEnd ? 'first' : 'second'
}

export function isFirstHalfStoppageTimeline(timelineSeconds: number, config: MatchClockConfig): boolean {
  const bounds = matchClockBounds(config)
  return timelineSeconds > bounds.firstHalfRegularEnd + 1e-6 && timelineSeconds < bounds.firstHalfEnd - 1e-6
}

export function isSecondHalfStoppageTimeline(timelineSeconds: number, config: MatchClockConfig): boolean {
  const bounds = matchClockBounds(config)
  return timelineSeconds > bounds.secondHalfRegularEnd + 1e-6 && timelineSeconds < bounds.fullTimeSeconds - 1e-6
}

export function eventTimeSeconds(e: MatchEvent) {
  return typeof e.timeSeconds === 'number' && Number.isFinite(e.timeSeconds) ? e.timeSeconds : e.minute * 60 + e.second
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

export function getPlayerById(data: MatchData, id: string | null): Player | undefined {
  if (!id) return undefined
  return data.players.find((p) => p.id === id)
}

export function eventsUpTo(events: MatchEvent[], time: number) {
  return events
    .filter((e) => eventTimeSeconds(e) <= time)
    .sort((a, b) => eventTimeSeconds(a) - eventTimeSeconds(b))
}

export function scoreAtTime(data: MatchData, time: number): [number, number] {
  const done = eventsUpTo(data.events, time)
  return [
    done.filter((e) => e.type === 'goal' && e.team === 'home').length,
    done.filter((e) => e.type === 'goal' && e.team === 'away').length,
  ]
}

/** Scale a full-match counting stat to the current replay clock (deterministic). */
export function statAtTime(value: number, time: number, duration: number) {
  return Math.round(value * clamp(time / duration, 0, 1))
}

export function possessionAtTime(_data: MatchData, time: number): [number, number] {
  const base = 56
  const swing = Math.sin(time / 600) * 4 + Math.sin(time / 180) * 2
  const home = clamp(Math.round(base + swing), 45, 62)
  return [home, 100 - home]
}

export function playerDistanceKm(player: Player, time: number): number {
  const roleFactor: Record<string, number> = { GK: 0.35, DF: 0.95, MF: 1.15, FW: 1.05 }
  const basePerMin = 0.115 * (roleFactor[player.position] ?? 1)
  return +(basePerMin * (time / 60)).toFixed(2)
}

export function playerMaxSpeed(player: Player): number {
  const base: Record<string, number> = { GK: 24.2, DF: 31.4, MF: 32.8, FW: 34.6 }
  const jitter = (parseInt(player.id.replace(/\D/g, ''), 10) % 5) * 0.4
  return +(base[player.position] + jitter).toFixed(1)
}

export function playerPassAccuracy(player: Player): number {
  const base: Record<string, number> = { GK: 78, DF: 86, MF: 89, FW: 82 }
  const jitter = (parseInt(player.id.replace(/\D/g, ''), 10) % 7) - 2
  return clamp(base[player.position] + jitter, 70, 96)
}

export function playerSprints(player: Player, time: number): number {
  const base: Record<string, number> = { GK: 2, DF: 14, MF: 20, FW: 18 }
  const jitter = parseInt(player.id.replace(/\D/g, ''), 10) % 4
  return Math.max(0, Math.round((base[player.position] + jitter) * clamp(time / 5400, 0, 1)))
}

const MATCH_SECONDS = 5400
const playerSeed = (player: Player) => parseInt(player.id.replace(/\D/g, ''), 10) || 0
const matchProgress = (time: number) => clamp(time / MATCH_SECONDS, 0, 1)

/** Completed passes (full-match volume scaled to the replay clock). */
export function playerPasses(player: Player, time: number): number {
  const base: Record<string, number> = { GK: 39, DF: 72, MF: 70, FW: 34 }
  const jitter = (playerSeed(player) * 3) % 7 - 3
  const total = base[player.position] + jitter + (player.position === 'MF' && player.number === 10 ? 6 : 0)
  return Math.max(1, Math.round(total * matchProgress(time)))
}

/** Progressive passes completed by the player up to the clock. */
export function playerProgressivePasses(player: Player, time: number): number {
  const base: Record<string, number> = { GK: 2, DF: 9, MF: 13, FW: 6 }
  const jitter = (playerSeed(player) * 5) % 4 - 1
  return Math.max(0, Math.round((base[player.position] + jitter + (player.position === 'MF' ? 2 : 0)) * matchProgress(time)))
}

/** Duels won by the player up to the clock. */
export function playerDuelsWon(player: Player, time: number): number {
  const base: Record<string, number> = { GK: 1, DF: 8, MF: 10, FW: 7 }
  const jitter = (playerSeed(player) * 7) % 4
  return Math.max(0, Math.round((base[player.position] + jitter) * matchProgress(time)))
}

/** Deterministic performance rating (6.0 – 8.6) that nudges up as the match progresses. */
export function playerRating(player: Player, time: number): number {
  const bonus: Record<string, number> = { GK: 0.15, DF: 0.1, MF: 0.3, FW: 0.35 }
  const jitter = ((playerSeed(player) * 11) % 6) * 0.12
  const progress = 0.35 * matchProgress(time)
  return Math.round(clamp(6.35 + bonus[player.position] + jitter + progress, 6.0, 8.6) * 10) / 10
}

export function nearestEvent(events: MatchEvent[], time: number, windowSec = 90) {
  let best: MatchEvent | null = null
  let bestDist = Infinity
  for (const e of events) {
    const d = Math.abs(eventTimeSeconds(e) - time)
    if (d < bestDist) { bestDist = d; best = e }
  }
  if (best && bestDist <= windowSec) return best
  return null
}

export function ballCarrierId(data: MatchData, framePlayers: Record<string, { x: number; y: number }>, ball: { x: number; y: number }) {
  let bestId: string | null = null
  let best = Infinity
  for (const p of data.players) {
    const pos = framePlayers[p.id]
    if (!pos) continue
    const d = Math.hypot(pos.x - ball.x, pos.y - ball.y)
    if (d < best) { best = d; bestId = p.id }
  }
  return best < 6 ? bestId : null
}

export function phaseLabel(time: number) {
  return time < 45 * 60 ? '1.ª PARTE' : '2.ª PARTE'
}
