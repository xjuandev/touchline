import type { ReactNode } from 'react'
import { matchData } from '../data/match'
import { eventTimeSeconds, formatClock, formatTimelineClock, getPlayerById, timelineToMatchSeconds } from '../lib/match-state'
import type { LiveMatchSnapshot, PlaybackMode } from '../lib/match/live'
import { eventTitle, roleLabel, type Locale } from '../lib/i18n'
import { SHELL_COPY } from '../lib/shell-copy'
import { Pitch, type PitchLayers } from './pitch/Pitch'

const NO_LAYERS: PitchLayers = {
  heatmap: false,
  trails: false,
  passingLanes: false,
  defensiveLine: false,
  compactness: false,
  pressureZones: false,
  shotMap: false,
}

interface LiveMatchRoomProps {
  liveSnapshot: LiveMatchSnapshot
  /** Displayed timestamp: latest processed data in LIVE, replay timestamp in REVIEW. */
  time: number
  mode: PlaybackMode
  selectedPlayerId: string | null
  locale: Locale
  notice?: ReactNode
  onSelectPlayer: (id: string) => void
  onClearPlayer: () => void
}

export function LiveMatchRoom({ liveSnapshot, time, mode, selectedPlayerId, locale, notice, onSelectPlayer, onClearPlayer }: LiveMatchRoomProps) {
  const copy = SHELL_COPY[locale]
  const clock = matchData.clock
  const selectedPlayer = getPlayerById(matchData, selectedPlayerId) ?? null
  // The live feed strip always reports the continuing provider; the pitch follows the
  // displayed playing-timeline timestamp mapped to the match-clock/analysis feed.
  const recorded = Boolean(liveSnapshot.recorded)
  const processedTime = recorded ? timelineToMatchSeconds(time, clock) : liveSnapshot.processedThroughSeconds
  const displayMatchTime = timelineToMatchSeconds(time, clock)
  const processedEvents = matchData.events
    .filter((event) => eventTimeSeconds(event) <= processedTime + 0.001)
    .sort((a, b) => eventTimeSeconds(a) - eventTimeSeconds(b))
  const latestEvent = processedEvents[processedEvents.length - 1] ?? null
  const feedStateLabel = recorded
    ? copy.recordedBadge
    : liveSnapshot.finalised
      ? `${copy.fullTimeBadge} · ${copy.finalizedBadge}`
      : liveSnapshot.period === 'half-time'
        ? `${copy.halfTimeBadge} · ${copy.halfTimeLabel}`
        : liveSnapshot.running
          ? copy.liveBadge
          : copy.fullTime
  const feedMeta = recorded || liveSnapshot.finalised
    ? copy.recordedMatchRange(formatTimelineClock(0, clock), formatTimelineClock(liveSnapshot.fullTimeTimelineSeconds, clock))
    : copy.processedThrough(formatTimelineClock(liveSnapshot.processedTimelineSeconds, clock))

  return (
    <div className="view-scroll live-room-scroll">
      <div className="room-view live-room-view">
        <div className="room-intro">
          <div>
            <span className="room-kicker">{copy.liveKicker}</span>
            <h1>{copy.roomTitle}</h1>
          </div>
          <p>{copy.roomDescription}</p>
        </div>

        {notice}

        <div className="live-feed-strip" role="status" aria-label={copy.liveFeedAria}>
          <span className="live-feed-state">
            <span className={`live-dot ${recorded || !liveSnapshot.running ? 'is-ended' : ''}`} aria-hidden="true" />
            {feedStateLabel}
          </span>
          <span className="live-feed-processed">{feedMeta}</span>
          {!recorded && !liveSnapshot.finalised ? (
            <span className="live-feed-delay">{copy.processingDelay(Math.round(liveSnapshot.processingDelaySeconds))}</span>
          ) : null}
          {latestEvent ? (
            <span className="live-feed-latest">
              {copy.latestEvent}: <strong>{eventTitle(locale, latestEvent)}</strong> · {formatClock(eventTimeSeconds(latestEvent))}
            </span>
          ) : null}
        </div>

        <div className="room-pitch-stage">
          <section className="room-pitch-card" aria-label={copy.matchPitch}>
            <div className="room-pitch-chrome">
              <span className="pitch-chrome-label">
                <span className={`pulse-dot ${mode === 'review' ? 'is-review' : ''}`} aria-hidden="true" />
                {copy.matchPitch}
              </span>
              <span className="pitch-chrome-hint">{locale === 'es' ? `${matchData.home.short} ataca →` : `${matchData.home.short} attack →`}</span>
            </div>
            <Pitch
              data={matchData}
              time={displayMatchTime}
              layers={NO_LAYERS}
              selectedPlayerId={selectedPlayerId}
              selectedTeam="both"
              perspective="out-of-possession"
              locale={locale}
              flip={false}
              onSelectPlayer={onSelectPlayer}
              onClearPlayer={onClearPlayer}
            />
            <div className="room-pitch-foot">
              <span className="pitch-team-key">
                <i className="team-swatch home" /> {matchData.home.name}
              </span>
              <span className="pitch-team-key">
                <i className="team-swatch away" /> {matchData.away.name}
              </span>
              <span className="pitch-foot-info">
                {selectedPlayer ? (
                  <>
                    <strong>#{selectedPlayer.number} {selectedPlayer.name}</strong>
                    <span>{roleLabel(locale, selectedPlayer.role)}</span>
                  </>
                ) : (
                  <span>{copy.clickPlayerHint}</span>
                )}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
