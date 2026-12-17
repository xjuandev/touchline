import { useRef } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { MatchClockConfig, MatchEvent } from '../data/types'
import {
  eventTimeSeconds,
  formatStoppageClock,
  formatTimelineClock,
  formatTimelineClockParts,
  matchClockBounds,
  matchSecondsToTimeline,
} from '../lib/match-state'
import { eventTitle, t, type Locale } from '../lib/i18n'
import {
  PLAYBACK_SPEEDS,
  type MatchPeriod,
  type PlaybackSpeed,
  type PlaybackState,
} from '../lib/match/live'
import { SHELL_COPY } from '../lib/shell-copy'

interface Props {
  /** Displayed playing-timeline timestamp (includes first-half stoppage). */
  time: number
  /** Latest fully processed provider timeline timestamp: the maximum selectable replay time. */
  availableTime: number
  /** Full playing-timeline duration including both stoppage periods. */
  duration: number
  clock: MatchClockConfig
  state: PlaybackState
  matchPeriod: MatchPeriod
  finalised: boolean
  playing: boolean
  speed: PlaybackSpeed
  locale: Locale
  events: MatchEvent[]
  running?: boolean
  /** True for a recorded (non-live) match: starts paused at zero and hides the LIVE return button. */
  recorded?: boolean
  onTogglePlay: () => void
  onSeek: (seconds: number) => void
  onSpeed: (speed: PlaybackSpeed) => void
  onReturnLive: () => void
  onReplay: () => void
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

/**
 * Global match timeline and replay controller for the Live Match view only.
 * Supports football clocks with first/second-half stoppage time, HT as a period boundary,
 * provider-confirmed FT, LIVE/REVIEW/PAUSED/HALF_TIME/FULL_TIME states, explicit Replay after
 * full-time and historical playback at 1x/2x/4x. It never appears in Tactical Investigation.
 */
export function ReplayBar({
  time,
  availableTime,
  duration,
  clock,
  state,
  matchPeriod,
  finalised,
  playing,
  speed,
  locale,
  events,
  running = true,
  recorded = false,
  onTogglePlay,
  onSeek,
  onSpeed,
  onReturnLive,
  onReplay,
}: Props) {
  const copy = SHELL_COPY[locale]
  const L = (en: string, es: string) => (locale === 'es' ? es : en)
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const bounds = matchClockBounds(clock)
  const maxAvailable = clamp(Math.min(duration, availableTime), 0, duration)
  const displayedTime = clamp(time, 0, maxAvailable)
  const pct = duration > 0 ? Math.max(0, Math.min(100, (displayedTime / duration) * 100)) : 0
  const availablePct = duration > 0 ? Math.max(0, Math.min(100, (maxAvailable / duration) * 100)) : 0
  const leftPct = (seconds: number) => (duration > 0 ? Math.max(0, Math.min(100, (seconds / duration) * 100)) : 0)
  const widthPct = (from: number, to: number) => Math.max(0, leftPct(to) - leftPct(from))

  // HT/FT already have their own timeline boundary markers (and FT has the Finalizado pill);
  // showing them again in the mode slot duplicated the label.
  const stateLabel =
    state === 'review'
      ? copy.reviewBadge
      : state === 'paused'
        ? copy.pausedBadge
        : null

  const clockParts = formatTimelineClockParts(displayedTime, clock)
  const totalLabel = formatTimelineClock(duration, clock)
  const contextLabel =
    state === 'full-time'
      ? copy.recordedMatchRange(formatTimelineClock(0, clock), formatTimelineClock(duration, clock))
      : state === 'review' || state === 'paused'
        ? copy.reviewingTimestamp(formatTimelineClock(displayedTime, clock))
        : state === 'half-time'
          ? copy.halfTimeLabel
          : copy.latestProcessedData
  const isHalfTimePhase = state === 'half-time' || matchPeriod === 'half-time'

  const seekFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || duration <= 0) return
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1)
    // Unprocessed timestamps are never selectable: clamp to the provider's processed edge.
    onSeek(clamp(ratio * duration, 0, maxAvailable))
  }

  const seekBy = (delta: number) => {
    onSeek(clamp(displayedTime + delta, 0, maxAvailable))
  }

  // Temporal markers: interval ticks, stopwatch stoppage flags and period boundaries are
  // rendered separately from football event markers (goal/shot/card/sub/recovery circles).
  const regularTicks = [
    { key: 'kickoff', seconds: 0, label: "0'", cls: 'first' },
    { key: '15', seconds: 15 * 60, label: "15'", cls: '' },
    { key: '30', seconds: 30 * 60, label: "30'", cls: '' },
    { key: '45', seconds: bounds.firstHalfRegularEnd, label: "45'", cls: 'half' },
    { key: '60', seconds: bounds.secondHalfStart + 15 * 60, label: "60'", cls: '' },
    { key: '75', seconds: bounds.secondHalfStart + 30 * 60, label: "75'", cls: '' },
    { key: '90', seconds: bounds.secondHalfRegularEnd, label: "90'", cls: 'half' },
  ]
  const boundaryTicks = [
    {
      key: 'ht',
      seconds: bounds.firstHalfEnd,
      label: copy.halfTimeBadge,
      cls: 'is-boundary is-ht',
      title: `${copy.halfTimeLabel} · ${formatTimelineClock(bounds.firstHalfEnd, clock)}`,
    },
    {
      key: 'ft',
      seconds: bounds.fullTimeSeconds,
      label: copy.fullTimeBadge,
      cls: 'is-boundary is-ft',
      title: `${copy.finalizedBadge} · ${formatTimelineClock(bounds.fullTimeSeconds, clock)}`,
    },
  ]
  const stoppageFlags: { key: string; seconds: number; label: string; title: string }[] = []
  if (clock.firstHalfStoppage.actualSeconds > 0) {
    const end = bounds.firstHalfEnd
    stoppageFlags.push({
      key: 'stoppage-1h',
      seconds: (bounds.firstHalfRegularEnd + end) / 2,
      label: '45+',
      title: L(
        `First-half stoppage time: ${formatStoppageClock(45, clock.firstHalfStoppage.actualSeconds)} (announced minimum ${Math.round(clock.firstHalfStoppage.announcedSeconds / 60)} min)`,
        `Tiempo añadido de la primera parte: ${formatStoppageClock(45, clock.firstHalfStoppage.actualSeconds)} (mínimo anunciado ${Math.round(clock.firstHalfStoppage.announcedSeconds / 60)} min)`,
      ),
    })
  }
  if (clock.secondHalfStoppage.actualSeconds > 0) {
    stoppageFlags.push({
      key: 'stoppage-2h',
      seconds: (bounds.secondHalfRegularEnd + bounds.fullTimeSeconds) / 2,
      label: '90+',
      title: L(
        `Second-half stoppage time: ${formatStoppageClock(90, clock.secondHalfStoppage.actualSeconds)} (announced minimum ${Math.round(clock.secondHalfStoppage.announcedSeconds / 60)} min)`,
        `Tiempo añadido de la segunda parte: ${formatStoppageClock(90, clock.secondHalfStoppage.actualSeconds)} (mínimo anunciado ${Math.round(clock.secondHalfStoppage.announcedSeconds / 60)} min)`,
      ),
    })
  }

  // Only show meaningful match events on the global timeline; passing/driving actions
  // would overlap into an unreadable row of dots. Full recorded actions live in Query B.
  const markerEvents = events.filter((ev) => ev.type === 'goal' || ev.type === 'shot' || ev.type === 'card' || ev.type === 'sub' || ev.type === 'save')

  return (
    <footer
      className={`replay-bar is-${state} ${finalised ? 'is-finalised' : ''}`}
      data-state={state}
      data-period={matchPeriod}
      aria-label={t(locale, 'replay.aria')}
    >
      <div className="replay-controls">
        <button
          type="button"
          className="replay-play"
          onClick={onTogglePlay}
          aria-label={t(locale, playing ? 'replay.pause' : 'replay.play')}
          title={t(locale, playing ? 'replay.pauseTitle' : 'replay.playTitle')}
        >
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />}
        </button>

        <div className="replay-speed" role="group" aria-label={t(locale, 'replay.speedAria')}>
          {PLAYBACK_SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              className={`replay-speed-btn ${speed === value ? 'active' : ''}`}
              aria-pressed={speed === value}
              onClick={() => onSpeed(value)}
            >
              {value}x
            </button>
          ))}
        </div>

        {finalised && state === 'full-time' ? (
          <button type="button" className="replay-again-btn" onClick={onReplay} title={copy.replayButton}>
            <RotateCcw size={14} />
            <span>{copy.replayButton}</span>
          </button>
        ) : null}
      </div>

      <div className="replay-time">
        <span className="replay-clock">
          {state === 'half-time' ? (
            copy.halfTimeBadge
          ) : (
            <>
              <span className="replay-clock-regulation">{clockParts.regulation}</span>
              {clockParts.added ? <span className="replay-clock-added">+{clockParts.added}</span> : null}
            </>
          )}
        </span>
        <span className="replay-clock-total">/ {totalLabel}</span>
        <span className="replay-scope">{contextLabel}</span>
      </div>

      <div className="replay-timeline">
        <div
          ref={trackRef}
          className="timeline-track"
          role="slider"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={Math.round(displayedTime)}
          aria-valuetext={t(locale, 'replay.valuetext', {
            current: formatTimelineClock(displayedTime, clock),
            total: totalLabel,
          })}
          aria-label={t(locale, 'replay.timelineAria')}
          tabIndex={0}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            try {
              e.currentTarget.setPointerCapture(e.pointerId)
            } catch {
              // Synthetic pointer events may not have an active pointer to capture.
            }
            draggingRef.current = true
            seekFromClientX(e.clientX)
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) seekFromClientX(e.clientX)
          }}
          onPointerUp={(e) => {
            draggingRef.current = false
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false
          }}
          onKeyDown={(e) => {
            switch (e.key) {
              case 'ArrowLeft': e.preventDefault(); seekBy(e.shiftKey ? -30 : -5); break
              case 'ArrowRight': e.preventDefault(); seekBy(e.shiftKey ? 30 : 5); break
              case 'PageDown': e.preventDefault(); seekBy(-60); break
              case 'PageUp': e.preventDefault(); seekBy(60); break
              case 'Home': e.preventDefault(); onSeek(0); break
              case 'End': e.preventDefault(); onSeek(maxAvailable); break
              case ' ': e.preventDefault(); onTogglePlay(); break
              default: break
            }
          }}
        >
          <div className="timeline-rail">
            {clock.firstHalfStoppage.actualSeconds > 0 ? (
              <div
                className="timeline-stoppage-band is-first"
                style={{
                  left: `${leftPct(bounds.firstHalfRegularEnd)}%`,
                  width: `${widthPct(bounds.firstHalfRegularEnd, bounds.firstHalfEnd)}%`,
                }}
                title={stoppageFlags[0]?.title}
                aria-hidden="true"
              />
            ) : null}
            {clock.secondHalfStoppage.actualSeconds > 0 ? (
              <div
                className="timeline-stoppage-band is-second"
                style={{
                  left: `${leftPct(bounds.secondHalfRegularEnd)}%`,
                  width: `${widthPct(bounds.secondHalfRegularEnd, bounds.fullTimeSeconds)}%`,
                }}
                title={stoppageFlags[stoppageFlags.length - 1]?.title}
                aria-hidden="true"
              />
            ) : null}
            <div className="timeline-halftime-line" style={{ left: `${leftPct(bounds.firstHalfEnd)}%` }} aria-hidden="true" />
            <div
              className="timeline-unavailable"
              style={{ left: `${availablePct}%`, width: `${Math.max(0, 100 - availablePct)}%` }}
              aria-hidden="true"
            />
            <div className="timeline-progress" style={{ width: `${pct}%` }} />
            {markerEvents.map((ev) => {
              const eventTimeline = matchSecondsToTimeline(eventTimeSeconds(ev), clock)
              const left = Math.max(0.6, Math.min(99.4, leftPct(eventTimeline)))
              const cls = ev.type === 'goal' ? 'goal' : ev.type === 'card' ? 'card' : ev.type === 'sub' ? 'sub' : ev.type === 'shot' ? 'shot' : ''
              const available = eventTimeline <= maxAvailable + 0.001
              const past = eventTimeline <= displayedTime
              const markerTitle = eventTitle(locale, ev)
              const eventClock = formatTimelineClock(eventTimeline, clock)
              return (
                <button
                  key={ev.id}
                  type="button"
                  className={`timeline-marker ${cls} ${past ? 'past' : 'future'} ${available ? '' : 'unavailable'}`}
                  style={{ left: `${left}%` }}
                  disabled={!available}
                  tabIndex={available ? 0 : -1}
                  aria-label={t(locale, 'replay.markerAria', { minute: eventClock, title: markerTitle })}
                  title={`${eventClock} · ${markerTitle}${ev.playerName ? ` · ${ev.playerName}` : ''}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (available) onSeek(eventTimeline)
                  }}
                />
              )
            })}
            <div className="timeline-knob" style={{ left: `${pct}%` }} />
          </div>
        </div>
        <div className="replay-ticks">
          {regularTicks.map((tick) => {
            const unavailable = tick.seconds > maxAvailable + 0.001
            return (
              <span
                key={tick.key}
                className={`replay-tick ${tick.cls} ${unavailable ? 'unavailable' : ''}`}
                style={{ left: `${leftPct(tick.seconds)}%` }}
              >
                {tick.label}
              </span>
            )
          })}
          {boundaryTicks.map((tick) => {
            const unavailable = tick.seconds > maxAvailable + 0.001
            return (
              <span
                key={tick.key}
                className={`replay-tick ${tick.cls} ${unavailable ? 'unavailable' : ''}`}
                style={{ left: `${leftPct(tick.seconds)}%` }}
                title={tick.title}
              >
                {tick.label}
              </span>
            )
          })}
        </div>
      </div>

      <div className="replay-mode">
        {stateLabel ? (
          <span className={`replay-review-mark is-${state}`}>{stateLabel}</span>
        ) : null}
        {finalised ? (
          <span className="replay-final-mark">
            <span className="replay-final-dot" aria-hidden="true" />
            {copy.finalizedBadge}
          </span>
        ) : isHalfTimePhase ? (
          recorded || state === 'half-time' ? null : (
            <button
              type="button"
              className="replay-live-mark replay-half-return"
              onClick={onReturnLive}
              aria-label={copy.halfTimeLabel}
              title={copy.halfTimeLabel}
            >
              <span className="review-dot is-phase" aria-hidden="true" />
              {copy.halfTimeBadge}
            </button>
          )
        ) : recorded ? null : (
          <button
            type="button"
            className={`replay-live-mark ${state === 'live' ? 'is-on' : ''}`}
            onClick={onReturnLive}
            aria-pressed={state === 'live'}
            aria-label={state === 'live' ? copy.liveIndicator : copy.returnToLive}
            title={state === 'live' ? copy.liveIndicator : copy.returnToLive}
          >
            <span className={`live-dot ${state === 'live' && running ? '' : 'is-ended'}`} aria-hidden="true" />
            {copy.liveBadge}
          </button>
        )}
      </div>
    </footer>
  )
}
