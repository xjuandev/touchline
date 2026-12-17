import { useEffect, useState } from 'react'
import { Outlet, useLocation } from '@tanstack/react-router'
import { matchData, SOCCERTRACK_ATTRIBUTION } from '../data/match'
import {
  formatClock,
  formatStoppageClock,
  formatTimelineClock,
  formatTimelineClockParts,
  halfAtTimeline,
  matchClockBounds,
  timelineToMatchSeconds,
} from '../lib/match-state'
import { useMatchStore } from '../lib/store/match-store'
import { SHELL_COPY } from '../lib/shell-copy'
import type { HeaderStatusKind } from './AppHeader'
import { useMatchRoom } from './MatchRoomApp'
import { AppHeader } from './AppHeader'
import { AskDrawer } from './AskDrawer'
import { ReplayBar } from './ReplayBar'
import { SavedDrawer } from './SavedDrawer'
import { DatasetLibrary } from './DatasetLibrary'

/**
 * Persistent SPA shell: header, routed view (live room or investigation), composer dock.
 * The global match timeline lives only in the Live Match view; Tactical Investigation
 * hides it and shows a stable analysis period instead.
 */
export function AppShell() {
  const { state } = useMatchStore()
  const room = useMatchRoom()
  const [datasetOpen, setDatasetOpen] = useState(false)
  useEffect(() => {
    if (room.savedOpen || room.composerOpen) setDatasetOpen(false)
  }, [room.savedOpen, room.composerOpen])
  const location = useLocation()
  const onAnalysisRoute = location.pathname.startsWith('/analysis/')
  const localizedSaved = room.savedWorkspaces.filter((record) => (record.locale ?? 'en') === state.locale)

  const scope = room.analysisScope
  const analysisPeriod = onAnalysisRoute
    ? scope
      ? `${formatClock(scope.fromSeconds)}–${formatClock(scope.toSeconds)}`
      : '—'
    : undefined
  const playback = room.livePlayback
  const liveSnapshot = room.liveSnapshot
  const clock = matchData.clock
  const bounds = matchClockBounds(clock)
  const copy = SHELL_COPY[state.locale]

  const halfLabelAt = (timeline: number) => (halfAtTimeline(timeline, clock) === 'first' ? copy.firstHalf : copy.secondHalf)

  let headerClock = scope?.toSeconds ?? 0
  let headerScoreTime = scope?.toSeconds ?? 0
  let headerClockLabel: string | undefined
  let headerClockParts: { regulation: string; added: string | null } | undefined
  let headerStatusText: string | undefined
  let headerStatusKind: HeaderStatusKind | undefined
  let headerLive = false
  let headerReview = false

  if (!onAnalysisRoute) {
    const stateKind = playback.state
    headerLive = stateKind === 'live'
    headerReview = stateKind === 'review' || stateKind === 'paused' || stateKind === 'half-time'
    if (stateKind === 'full-time') {
      headerClock = liveSnapshot.finalised ? liveSnapshot.matchClockSeconds : timelineToMatchSeconds(playback.time, clock)
      headerScoreTime = liveSnapshot.finalised ? liveSnapshot.processedThroughSeconds : timelineToMatchSeconds(playback.time, clock)
      headerClockLabel = copy.fullTimeBadge
      headerStatusText = `${copy.finalizedBadge} · ${formatTimelineClock(liveSnapshot.finalised ? liveSnapshot.fullTimeTimelineSeconds : playback.time, clock)}`
      headerStatusKind = 'full-time'
    } else if (stateKind === 'half-time') {
      headerClock = timelineToMatchSeconds(bounds.firstHalfEnd, clock)
      headerScoreTime = liveSnapshot.processedThroughSeconds
      headerClockLabel = copy.halfTimeBadge
      const firstEndLabel = formatStoppageClock(45, clock.firstHalfStoppage.actualSeconds)
      headerStatusText = `${copy.halfTimeLabel} · ${firstEndLabel}`
      headerStatusKind = 'half-time'
    } else if (stateKind === 'live') {
      headerClock = liveSnapshot.matchClockSeconds
      headerScoreTime = liveSnapshot.processedThroughSeconds
      headerClockLabel = formatTimelineClock(liveSnapshot.timelineSeconds, clock)
      headerClockParts = formatTimelineClockParts(liveSnapshot.timelineSeconds, clock)
      headerStatusText = `${copy.liveBadge} · ${halfLabelAt(liveSnapshot.timelineSeconds)}`
      headerStatusKind = 'live'
    } else {
      const engineTime = timelineToMatchSeconds(playback.time, clock)
      headerClock = engineTime
      headerScoreTime = engineTime
      headerClockLabel = formatTimelineClock(playback.time, clock)
      headerClockParts = formatTimelineClockParts(playback.time, clock)
      headerStatusText = `${stateKind === 'paused' ? copy.pausedBadge : copy.reviewBadge} · ${halfLabelAt(playback.time)}`
      headerStatusKind = stateKind === 'paused' ? 'paused' : 'review'
    }
  }

  return (
    <div className="app-shell">
      <AppHeader
        time={headerClock}
        scoreTime={headerScoreTime}
        clockLabel={headerClockLabel}
        clockParts={headerClockParts}
        statusText={headerStatusText}
        statusKind={headerStatusKind}
        live={headerLive}
        review={headerReview}
        analysisPeriod={analysisPeriod}
        workspaceOpen={onAnalysisRoute}
        onBack={room.returnToRoom}
        locale={state.locale}
        onLocaleChange={room.changeLocale}
        savedOpen={room.savedOpen}
        savedCount={localizedSaved.length}
        onToggleSaved={room.toggleSaved}
        datasetOpen={datasetOpen}
        onToggleDataset={() => {
          if (!datasetOpen) room.closeComposer()
          setDatasetOpen((open) => !open)
        }}
      />

      <main className="app-main">
        <Outlet />
        <AskDrawer />
      </main>

      <SavedDrawer />
      <DatasetLibrary locale={state.locale} open={datasetOpen} onClose={() => setDatasetOpen(false)} />
      <p className="dataset-attribution-sr">{SOCCERTRACK_ATTRIBUTION}</p>

      {!onAnalysisRoute ? (
        <ReplayBar
          time={playback.time}
          availableTime={playback.availableTime}
          duration={bounds.fullTimeSeconds}
          clock={clock}
          state={playback.state}
          matchPeriod={playback.period}
          finalised={playback.finalised}
          playing={playback.playing}
          speed={playback.speed}
          locale={state.locale}
          events={matchData.events}
          running={liveSnapshot.running}
          recorded={Boolean(liveSnapshot.recorded)}
          onTogglePlay={room.toggleLivePlayback}
          onSeek={room.seekLivePlayback}
          onSpeed={room.setLivePlaybackSpeed}
          onReturnLive={room.returnToLive}
          onReplay={room.replayFromStart}
        />
      ) : null}
    </div>
  )
}
