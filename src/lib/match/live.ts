import type { MatchClockConfig } from '../../data/types'
import { FEED_RATE } from '../sim/engine'
import { matchClockBounds, matchSecondsToTimeline, timelineToMatchSeconds } from '../match-state'

/**
 * Real-time match source built on top of the existing deterministic 5 Hz feed.
 *
 * The feed keeps advancing on its own timeline regardless of what the UI displays:
 * opening, scrubbing or updating a tactical investigation never pauses or rewinds it.
 *
 * Authoritative provider timestamps:
 * - timelineSeconds: playing timeline including first-half stoppage before half-time.
 * - processedTimelineSeconds: latest fully processed playing-timeline timestamp.
 * - matchClockSeconds: live match-clock/engine seconds (regular time + second-half stoppage).
 * - processedThroughSeconds: latest fully processed match-clock/analysis timestamp.
 * - period/finalised: provider match state; FULL_TIME is reported only when the provider's
 *   finalisation metadata confirms the end-of-match whistle, never at 45:00 or 90:00.
 */

export const LIVE_INITIAL_CLOCK_SECONDS = 86 * 60
export const LIVE_PROCESSING_DELAY_SECONDS = 8
export const LIVE_RATE = 1

export const PLAYBACK_SPEEDS = [1, 2, 4] as const
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number]
export type PlaybackMode = 'live' | 'review'
export type PlaybackState = 'live' | 'review' | 'paused' | 'half-time' | 'full-time'
export type MatchPeriod = 'first-half' | 'half-time' | 'second-half' | 'full-time'

export interface LivePlaybackViewState {
  /** LIVE follows the provider's processed edge; REVIEW shows a chosen historical timestamp. */
  mode: PlaybackMode
  /** Explicit transport/match state shown in the UI. */
  state: PlaybackState
  /** Playhead timestamp on the playing timeline (includes first-half stoppage). */
  time: number
  /** Latest fully processed provider timeline timestamp: the maximum selectable replay time. */
  availableTime: number
  /** True while live-following or historically playing. */
  playing: boolean
  speed: PlaybackSpeed
  finalised: boolean
  period: MatchPeriod
  /** Full-time timestamp on the playing timeline. */
  fullTimeSeconds: number
}

/** Clamp a requested timestamp to the provider's currently available processed data. */
export function clampReplayTime(seconds: number, processedThroughSeconds: number, durationSeconds: number): number {
  const max = clamp(Math.min(durationSeconds, processedThroughSeconds), 0, durationSeconds)
  return clamp(Number.isFinite(seconds) ? seconds : 0, 0, max)
}

/**
 * Advance the historical replay cursor using the real elapsed time and the selected speed.
 * Playback never crosses the latest processed provider timestamp.
 */
export function advanceReplayTime(
  currentSeconds: number,
  deltaSeconds: number,
  speed: PlaybackSpeed,
  processedThroughSeconds: number,
  durationSeconds: number,
): { time: number; reachedEdge: boolean } {
  const max = clamp(Math.min(durationSeconds, processedThroughSeconds), 0, durationSeconds)
  const start = clamp(currentSeconds, 0, max)
  const next = start + Math.max(0, deltaSeconds) * speed
  if (next >= max) return { time: max, reachedEdge: true }
  return { time: next, reachedEdge: false }
}

export interface LiveMatchSnapshot {
  /** True for a recorded match that is not a live feed (starts paused at 00:00 with all data available). */
  recorded?: boolean
  /** Authoritative live match-clock/engine timestamp (regular time + second-half stoppage). */
  matchClockSeconds: number
  /** Latest fully processed match-clock timestamp; analysis cutoff and live score cutoff. */
  processedThroughSeconds: number
  /** Authoritative live playing-timeline timestamp (includes first-half stoppage). */
  timelineSeconds: number
  /** Latest fully processed playing-timeline timestamp. */
  processedTimelineSeconds: number
  /** Full match duration on the playing timeline, including both stoppage periods. */
  timelineDurationSeconds: number
  /** Provider processing delay in match seconds. */
  processingDelaySeconds: number
  /** True while a half is actively being played (false during half-time and full-time). */
  running: boolean
  /** Authoritative provider match period. */
  period: MatchPeriod
  /** True only after the provider's end-of-match finalisation is confirmed. */
  finalised: boolean
  /** Provider-confirmed final timestamp on the playing timeline. */
  fullTimeTimelineSeconds: number
  /** Provider-confirmed final timestamp in match-clock seconds. */
  fullTimeSeconds: number
}

export interface LiveMatchFeedOptions {
  /** Legacy/engine duration used only when no explicit clock metadata is supplied. */
  durationSeconds?: number
  /** Authoritative match clock metadata (halves, stoppage, half-time break, finalisation). */
  clock?: MatchClockConfig
  /** Initial live match-clock timestamp in match-clock/engine seconds. */
  initialClockSeconds?: number
  processingDelaySeconds?: number
  /** Match-clock seconds elapsed per real second. */
  rate?: number
  /** Epoch ms when this live feed started (used to resume after a reload). */
  startedAtMs?: number
  /** Injectable wall clock for tests and deterministic pacing. */
  now?: () => number
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

function fallbackClock(durationSeconds: number): MatchClockConfig {
  const duration = Math.max(0, durationSeconds)
  return {
    regularHalfSeconds: duration / 2,
    firstHalfStoppage: { announcedSeconds: 0, actualSeconds: 0 },
    secondHalfStoppage: { announcedSeconds: 0, actualSeconds: 0 },
    halfTimeBreakSeconds: 0,
    finalisation: { eventId: 'match-full-time', timelineSeconds: duration, matchSeconds: duration },
  }
}

function snapToFeedFrame(seconds: number): number {
  return Math.floor(seconds * FEED_RATE + 1e-6) / FEED_RATE
}

export function staticLiveSnapshot(
  durationSeconds: number,
  initialClockSeconds = LIVE_INITIAL_CLOCK_SECONDS,
  processingDelaySeconds = LIVE_PROCESSING_DELAY_SECONDS,
  clock?: MatchClockConfig,
): LiveMatchSnapshot {
  const resolvedClock = clock ?? fallbackClock(durationSeconds)
  const bounds = matchClockBounds(resolvedClock)
  const initialMatch = clamp(initialClockSeconds, 0, bounds.engineDurationSeconds)
  const timeline = matchSecondsToTimeline(initialMatch, resolvedClock)
  const finish = bounds.fullTimeSeconds
  const finalised = Boolean(resolvedClock.finalisation) && timeline >= finish - 1e-6
  const clampedTimeline = Math.min(timeline, finish)
  const processedRaw = Math.max(0, clampedTimeline - Math.max(0, processingDelaySeconds))
  const processedTimeline = finalised
    ? finish
    : Math.min(clampedTimeline, snapToFeedFrame(processedRaw))
  const period: MatchPeriod = finalised
    ? 'full-time'
    : clampedTimeline < bounds.firstHalfEnd
      ? 'first-half'
      : 'second-half'
  return {
    matchClockSeconds: timelineToMatchSeconds(clampedTimeline, resolvedClock),
    processedThroughSeconds: timelineToMatchSeconds(processedTimeline, resolvedClock),
    timelineSeconds: clampedTimeline,
    processedTimelineSeconds: processedTimeline,
    timelineDurationSeconds: finish,
    processingDelaySeconds,
    running: period === 'first-half' || period === 'second-half',
    period,
    finalised,
    fullTimeTimelineSeconds: finish,
    fullTimeSeconds: bounds.engineDurationSeconds,
  }
}

/**
 * Snapshot for a recorded match that is not a live feed: all recorded data is available
 * immediately, the playhead starts at kick-off and the UI starts paused at 00:00.
 */
export function staticRecordedSnapshot(clock: MatchClockConfig): LiveMatchSnapshot {
  const bounds = matchClockBounds(clock)
  return {
    recorded: true,
    matchClockSeconds: 0,
    processedThroughSeconds: bounds.engineDurationSeconds,
    timelineSeconds: 0,
    processedTimelineSeconds: bounds.fullTimeSeconds,
    timelineDurationSeconds: bounds.fullTimeSeconds,
    processingDelaySeconds: 0,
    running: false,
    period: 'first-half',
    finalised: false,
    fullTimeTimelineSeconds: bounds.fullTimeSeconds,
    fullTimeSeconds: bounds.engineDurationSeconds,
  }
}

export class LiveMatchFeed {
  readonly clock: MatchClockConfig
  readonly bounds: ReturnType<typeof matchClockBounds>
  readonly durationSeconds: number
  readonly timelineDurationSeconds: number
  readonly initialClockSeconds: number
  readonly initialTimelineSeconds: number
  readonly processingDelaySeconds: number
  readonly rate: number
  readonly startedAtMs: number
  private readonly now: () => number

  constructor(options: LiveMatchFeedOptions) {
    const fallback = fallbackClock(options.durationSeconds ?? 90 * 60)
    this.clock = options.clock ?? fallback
    this.bounds = matchClockBounds(this.clock)
    this.durationSeconds = this.bounds.engineDurationSeconds
    this.timelineDurationSeconds = this.bounds.fullTimeSeconds
    this.initialClockSeconds = clamp(
      options.initialClockSeconds ?? LIVE_INITIAL_CLOCK_SECONDS,
      0,
      this.bounds.engineDurationSeconds,
    )
    // Initial clocks of 45:00+ are second-half kick-off values; first-half stoppage is reached
    // through the live timeline progression from a first-half clock.
    this.initialTimelineSeconds = matchSecondsToTimeline(this.initialClockSeconds, this.clock)
    this.processingDelaySeconds = Math.max(0, options.processingDelaySeconds ?? LIVE_PROCESSING_DELAY_SECONDS)
    this.rate = options.rate ?? LIVE_RATE
    this.now = options.now ?? (() => Date.now())
    this.startedAtMs = options.startedAtMs ?? this.now()
  }

  /**
   * Playing timeline at a real elapsed time (in match seconds). First-half stoppage is part of
   * the timeline; the half-time break holds the boundary while real time passes, then the
   * second half resumes from the same boundary.
   */
  private timelineAtElapsed(rawElapsedSeconds: number): { timeline: number; inHalfTime: boolean } {
    const start = this.initialTimelineSeconds
    const bounds = this.bounds
    const breakSeconds = Math.max(0, this.clock.halfTimeBreakSeconds)
    if (start < bounds.firstHalfEnd) {
      const preBreak = bounds.firstHalfEnd - start
      if (rawElapsedSeconds < preBreak) {
        return { timeline: Math.max(0, start + rawElapsedSeconds), inHalfTime: false }
      }
      if (rawElapsedSeconds < preBreak + breakSeconds) {
        return { timeline: bounds.firstHalfEnd, inHalfTime: true }
      }
      return {
        timeline: bounds.firstHalfEnd + (rawElapsedSeconds - preBreak - breakSeconds),
        inHalfTime: false,
      }
    }
    return { timeline: Math.max(0, start + rawElapsedSeconds), inHalfTime: false }
  }

  getSnapshot(): LiveMatchSnapshot {
    const elapsedSeconds = Math.max(0, (this.now() - this.startedAtMs) / 1000)
    const rawElapsed = elapsedSeconds * this.rate
    const bounds = this.bounds
    const finish = bounds.fullTimeSeconds
    const liveState = this.timelineAtElapsed(rawElapsed)
    const finalised = Boolean(this.clock.finalisation) && liveState.timeline >= finish - 1e-6
    const timeline = Math.min(liveState.timeline, finish)
    const period: MatchPeriod = finalised
      ? 'full-time'
      : liveState.inHalfTime
        ? 'half-time'
        : timeline < bounds.firstHalfEnd
          ? 'first-half'
          : 'second-half'

    // Processing delay is tracked independently of the live clock, so the first-half boundary
    // catches up during half-time and the provider confirmation preserves the final timestamp.
    const processedState = this.timelineAtElapsed(rawElapsed - this.processingDelaySeconds)
    const processedRaw = Math.min(processedState.timeline, finish)
    const processedTimeline = finalised
      ? finish
      : Math.min(timeline, finish, Math.max(0, snapToFeedFrame(processedRaw)))

    return {
      matchClockSeconds: timelineToMatchSeconds(timeline, this.clock),
      processedThroughSeconds: timelineToMatchSeconds(processedTimeline, this.clock),
      timelineSeconds: timeline,
      processedTimelineSeconds: processedTimeline,
      timelineDurationSeconds: finish,
      processingDelaySeconds: this.processingDelaySeconds,
      running: period === 'first-half' || period === 'second-half',
      period,
      finalised,
      fullTimeTimelineSeconds: finish,
      fullTimeSeconds: bounds.engineDurationSeconds,
    }
  }
}

/** Creates a live feed, optionally resuming a persisted start anchor (same-tab reloads). */
export function createLiveMatchFeed(
  durationOrClock: number | MatchClockConfig,
  persisted?: { startedAtMs?: number; initialClockSeconds?: number },
  clock?: MatchClockConfig,
): LiveMatchFeed {
  const now = Date.now()
  const validStart = typeof persisted?.startedAtMs === 'number' && Number.isFinite(persisted.startedAtMs) && persisted.startedAtMs <= now + 1000
  const initial = typeof persisted?.initialClockSeconds === 'number' && Number.isFinite(persisted.initialClockSeconds)
    ? persisted.initialClockSeconds
    : LIVE_INITIAL_CLOCK_SECONDS
  const options: LiveMatchFeedOptions = typeof durationOrClock === 'number'
    ? { durationSeconds: durationOrClock, clock, initialClockSeconds: initial, startedAtMs: validStart ? persisted!.startedAtMs : now }
    : { clock: durationOrClock, initialClockSeconds: initial, startedAtMs: validStart ? persisted!.startedAtMs : now }
  return new LiveMatchFeed(options)
}
