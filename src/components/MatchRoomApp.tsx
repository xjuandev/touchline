import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from '@tanstack/react-router'
import type { RecentQuestion, SuggestedQuestion } from './AskBar'
import { matchData, matchIsLive } from '../data/match'
import { clamp, getPlayerById, matchClockBounds } from '../lib/match-state'
import type { InspectMomentRequest } from '../lib/inspection'
import type { ResolvedContext, WorkspaceProviderId, WorkspaceRecord } from '../lib/workspaces/contract'
import { MatchStoreProvider, useMatchStore } from '../lib/store/match-store'
import type { Locale } from '../lib/i18n'
import { SHELL_COPY } from '../lib/shell-copy'
import {
  LIVE_INITIAL_CLOCK_SECONDS,
  LIVE_PROCESSING_DELAY_SECONDS,
  advanceReplayTime,
  clampReplayTime,
  createLiveMatchFeed,
  staticLiveSnapshot,
  staticRecordedSnapshot,
  type LiveMatchFeed,
  type LiveMatchSnapshot,
  type LivePlaybackViewState,
  type PlaybackMode,
  type PlaybackSpeed,
  type PlaybackState,
} from '../lib/match/live'
import {
  recordScope,
  resolveAnalysisScope,
  scopeForLiveUpdate,
  type AnalysisScope,
} from '../lib/temporal'

export interface WorkspaceApiResponse {
  workspace: WorkspaceRecord
  reused: boolean
  resolvedContext: ResolvedContext
  providerConfigured: WorkspaceProviderId
  providerUsed: WorkspaceProviderId
  schemaVersion: number
  libraryVersion: string
}

interface ProviderOptionApi {
  id: string
  question: string
  label: string
  tag?: string
  information?: Record<string, unknown>
}

interface ProviderRecentApi {
  id: string
  question: string
  locale: 'en' | 'es'
  askedAt: string
  clockSeconds: number
  workspaceId?: string
  information?: Record<string, unknown>
}

interface WorkspaceListResponse {
  provider?: string
  workspaces?: WorkspaceRecord[]
  suggestions?: ProviderOptionApi[]
  supportQuestions?: ProviderOptionApi[]
  recentQuestions?: ProviderRecentApi[]
}

type ScopeErrorDetails = {
  supportedQuestions?: unknown
}

type StreamEvent =
  | {
      type: 'resolved'
      resolvedContext: ResolvedContext
      providerConfigured: WorkspaceProviderId
      reused: boolean
    }
  | { type: 'generating'; providerConfigured: WorkspaceProviderId }
  | { type: 'delta'; text: string }
  | ({ type: 'done' } & WorkspaceApiResponse)
  | { type: 'error'; error: string; code?: string; status?: number; details?: ScopeErrorDetails }

const normalizeQuestion = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

function scopeQuestions(details: ScopeErrorDetails | undefined, supportOptions: ProviderOptionApi[]): string[] {
  const fromServer = Array.isArray(details?.supportedQuestions)
    ? details!.supportedQuestions.filter((v): v is string => typeof v === 'string').slice(0, 2)
    : []
  if (fromServer.length > 0) return fromServer
  return supportOptions.map((option) => option.question).slice(0, 2)
}

export function referenceTimeOf(record: WorkspaceRecord | null): number | null {
  if (!record) return null
  const reference = record.generationMetadata.referenceTimeSeconds
  return typeof reference === 'number' && Number.isFinite(reference) ? reference : null
}

export interface ScopeNotice {
  message: string
  supportedQuestions: string[]
}

export interface MatchRoomContextValue {
  locale: Locale
  changeLocale: (locale: Locale) => void
  prompt: string
  setPrompt: (value: string) => void
  submitPrompt: () => void
  isGenerating: boolean
  activeQuestion: string
  activeWorkspace: WorkspaceRecord | null
  streamingSource: string
  parseError: string
  referenceClock: number | null
  analysisScope: AnalysisScope | null
  hasNewData: boolean
  liveSnapshot: LiveMatchSnapshot
  livePlayback: LivePlaybackViewState
  seekLivePlayback: (seconds: number) => void
  toggleLivePlayback: () => void
  replayFromStart: () => void
  setLivePlaybackSpeed: (speed: PlaybackSpeed) => void
  returnToLive: () => void
  updateAnalysisToLive: () => void
  inspectedMoment: InspectMomentRequest | null
  inspectMoment: (request: InspectMomentRequest) => void
  clearInspection: () => void
  scopeNotice: ScopeNotice | null
  generationError: string
  failedPrompt: string | null
  savedWorkspaces: WorkspaceRecord[]
  savedLoaded: boolean
  savedOpen: boolean
  composerOpen: boolean
  removedWorkspaceId: string | null
  recentQuestions: RecentQuestion[]
  openRecentQuestion: (entry: RecentQuestion) => void
  providerId: WorkspaceProviderId | null
  primarySuggestions: SuggestedQuestion[]
  extraSuggestions: SuggestedQuestion[]
  toggleSaved: () => void
  closeSaved: () => void
  openComposer: () => void
  closeComposer: () => void
  toggleComposer: () => void
  refreshSavedWorkspaces: () => Promise<void>
  removeSavedWorkspace: (id: string) => Promise<void>
  openSavedWorkspace: (record: WorkspaceRecord) => void
  adoptWorkspace: (record: WorkspaceRecord) => void
  mergeSavedWorkspace: (record: WorkspaceRecord) => void
  runPrompt: (question: string) => Promise<void>
  saveActiveWorkspace: (recordOverride?: WorkspaceRecord) => Promise<boolean>
  dismissNotice: () => void
  handleAskFollowUp: (question: string) => void
  handleWorkspaceError: (errors: unknown[]) => void
  handleSelectPlayer: (id: string) => void
  handleClearPlayer: () => void
  returnToRoom: () => void
}

const MatchRoomContext = createContext<MatchRoomContextValue | null>(null)

export function useMatchRoom(): MatchRoomContextValue {
  const ctx = useContext(MatchRoomContext)
  if (!ctx) throw new Error('useMatchRoom must be used inside MatchRoomProvider')
  return ctx
}

export function AppLayoutProviders({ children }: { children: ReactNode }) {
  return (
    <MatchStoreProvider>
      <MatchRoomProvider>{children}</MatchRoomProvider>
    </MatchStoreProvider>
  )
}

export function MatchRoomProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useMatchStore()
  const navigate = useNavigate()
  const location = useLocation()
  const pathname = location.pathname
  const pathnameRef = useRef(pathname)
  pathnameRef.current = pathname

  const data = matchData
  const locale = state.locale
  const isLiveMatch = matchIsLive
  const [providerId, setProviderId] = useState<WorkspaceProviderId | null>(null)
  const [primarySuggestions, setPrimarySuggestions] = useState<SuggestedQuestion[]>([])
  const [supportQuestions, setSupportQuestions] = useState<ProviderOptionApi[]>([])
  const extraSuggestions: SuggestedQuestion[] = []

  const [prompt, setPrompt] = useState('')
  const [activeQuestion, setActiveQuestion] = useState('')
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceRecord | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [streamingSource, setStreamingSource] = useState('')
  const [parseError, setParseError] = useState('')
  const [scopeNotice, setScopeNotice] = useState<ScopeNotice | null>(null)
  const [generationError, setGenerationError] = useState('')
  const [failedPrompt, setFailedPrompt] = useState<string | null>(null)
  const [savedWorkspaces, setSavedWorkspaces] = useState<WorkspaceRecord[]>([])
  const [savedLoaded, setSavedLoaded] = useState(false)
  const [savedOpen, setSavedOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [removedWorkspaceId, setRemovedWorkspaceId] = useState<string | null>(null)
  const [recentQuestions, setRecentQuestions] = useState<RecentQuestion[]>([])
  const [generationScope, setGenerationScope] = useState<AnalysisScope | null>(null)
  const [liveSnapshot, setLiveSnapshot] = useState<LiveMatchSnapshot>(() =>
    isLiveMatch
      ? staticLiveSnapshot(data.durationSeconds, LIVE_INITIAL_CLOCK_SECONDS, LIVE_PROCESSING_DELAY_SECONDS, data.clock)
      : staticRecordedSnapshot(data.clock),
  )
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>(isLiveMatch ? 'live' : 'review')
  const [reviewTime, setReviewTime] = useState(0)
  const [reviewPlaying, setReviewPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1)
  const [inspectedMoment, setInspectedMoment] = useState<InspectMomentRequest | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const activeWorkspaceRef = useRef<WorkspaceRecord | null>(null)
  activeWorkspaceRef.current = activeWorkspace
  const recentQuestionsRef = useRef<RecentQuestion[]>([])
  recentQuestionsRef.current = recentQuestions
  const liveFeedRef = useRef<LiveMatchFeed | null>(null)
  const liveSnapshotRef = useRef(liveSnapshot)
  liveSnapshotRef.current = liveSnapshot
  const playbackModeRef = useRef<PlaybackMode>(isLiveMatch ? 'live' : 'review')
  playbackModeRef.current = playbackMode
  const reviewPlayingRef = useRef(false)
  reviewPlayingRef.current = reviewPlaying
  const reviewTimeRef = useRef(0)
  const finalisedHandledRef = useRef(false)
  const isGeneratingRef = useRef(isGenerating)
  isGeneratingRef.current = isGenerating

  const analysisScope = activeWorkspace ? recordScope(activeWorkspace) : generationScope
  const activeScopeRef = useRef<AnalysisScope | null>(null)
  activeScopeRef.current = analysisScope
  const referenceClock = analysisScope?.toSeconds ?? referenceTimeOf(activeWorkspace)
  const hasNewData =
    activeWorkspace !== null &&
    !isGenerating &&
    analysisScope !== null &&
    liveSnapshot.processedThroughSeconds > analysisScope.toSeconds + 0.5

  const goToAnalysis = useCallback((workspaceId: string, options?: { replace?: boolean }) => {
    return navigate({ to: '/analysis/$workspaceId', params: { workspaceId }, replace: options?.replace })
  }, [navigate])

  const goToRoom = useCallback((replace = false) => {
    return navigate({ to: '/', replace })
  }, [navigate])

  /* ---------------------------- language ----------------------------- */

  const prevLocaleRef = useRef<Locale | null>(null)

  useEffect(() => {
    document.documentElement.lang = state.locale
    if (prevLocaleRef.current === null) {
      prevLocaleRef.current = state.locale
      return
    }
    if (prevLocaleRef.current === state.locale) return
    prevLocaleRef.current = state.locale
    try {
      window.localStorage.setItem('touchline:locale', state.locale)
    } catch {
      // ignore storage access errors
    }
  }, [state.locale])

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('touchline:locale')
      if ((stored === 'en' || stored === 'es') && stored !== state.locale) {
        dispatch({ type: 'SET_LOCALE', locale: stored })
      }
    } catch {
      // ignore storage access errors
    }
    // Hydrate only once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch])

  const changeLocale = useCallback((next: Locale) => {
    if (next === state.locale) return
    abortRef.current?.abort()
    abortRef.current = null
    setActiveWorkspace(null)
    setGenerationScope(null)
    setActiveQuestion('')
    setStreamingSource('')
    setParseError('')
    setScopeNotice(null)
    setGenerationError('')
    setFailedPrompt(null)
    setSavedOpen(false)
    setComposerOpen(false)
    setInspectedMoment(null)
    setIsGenerating(false)
    setPrompt('')
    dispatch({ type: 'SET_LOCALE', locale: next })
    if (pathnameRef.current !== '/') void goToRoom(true)
  }, [dispatch, goToRoom, state.locale])

  /* ---------------------------- live match feed ---------------------- */

  // The live feed provider runs for the whole SPA lifetime, independent from routes,
  // analysis scope and the historical playback cursor. Opening an investigation never
  // pauses ingestion. A same-tab reload resumes from the persisted start anchor.
  useEffect(() => {
    if (!isLiveMatch) {
      liveFeedRef.current = null
      setLiveSnapshot(staticRecordedSnapshot(data.clock))
      return
    }
    const storageKey = 'touchline:live-feed'
    let persisted: { startedAtMs?: number; initialClockSeconds?: number } | undefined
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as { startedAtMs?: unknown; initialClockSeconds?: unknown }
        if (typeof parsed.startedAtMs === 'number' && Number.isFinite(parsed.startedAtMs)) {
          persisted = {
            startedAtMs: parsed.startedAtMs,
            initialClockSeconds: typeof parsed.initialClockSeconds === 'number' ? parsed.initialClockSeconds : undefined,
          }
        }
      }
    } catch {
      // Storage is optional; the feed still runs from a fresh anchor.
    }
    const feed = createLiveMatchFeed(data.durationSeconds, persisted, data.clock)
    liveFeedRef.current = feed
    try {
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({ startedAtMs: feed.startedAtMs, initialClockSeconds: feed.initialClockSeconds }),
      )
    } catch {
      // ignore storage access errors
    }
    const publish = () => setLiveSnapshot(feed.getSnapshot())
    publish()
    const interval = window.setInterval(publish, 200)
    return () => window.clearInterval(interval)
  }, [data.durationSeconds, data.clock, isLiveMatch])

  /* ---------------------- live playback controller ------------------- */

  const timelineDuration = matchClockBounds(data.clock).fullTimeSeconds
  const firstHalfEndTimeline = matchClockBounds(data.clock).firstHalfEnd

  const availableLiveSeconds = useCallback(() => {
    const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    return clampReplayTime(snapshot.processedTimelineSeconds, snapshot.processedTimelineSeconds, timelineDuration)
  }, [timelineDuration])

  const commitReviewTime = useCallback((seconds: number) => {
    reviewTimeRef.current = seconds
    setReviewTime(seconds)
  }, [])

  /** Manual seek enters REVIEW mode paused; the live feed keeps running independently. */
  const seekLivePlayback = useCallback((seconds: number) => {
    const available = availableLiveSeconds()
    const next = clampReplayTime(seconds, available, timelineDuration)
    playbackModeRef.current = 'review'
    reviewPlayingRef.current = false
    setPlaybackMode('review')
    setReviewPlaying(false)
    commitReviewTime(next)
  }, [availableLiveSeconds, commitReviewTime, timelineDuration])

  /** Restarts historical playback from kick-off (used by the explicit Replay action after FT). */
  const replayFromStart = useCallback(() => {
    const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    const available = clampReplayTime(snapshot.processedTimelineSeconds, snapshot.processedTimelineSeconds, timelineDuration)
    if (available <= 0) return
    playbackModeRef.current = 'review'
    reviewPlayingRef.current = true
    setPlaybackMode('review')
    setReviewPlaying(true)
    setPlaybackSpeed(1)
    commitReviewTime(0)
  }, [commitReviewTime, timelineDuration])

  /**
   * Returning to LIVE discards the review cursor and normal real-time following resumes at 1x.
   * After full-time the provider has finalised the match: LIVE is never restored; returning
   * lands on the final timestamp in FULL_TIME state instead.
   */
  const returnToLive = useCallback(() => {
    const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    if (!isLiveMatch) {
      playbackModeRef.current = 'review'
      reviewPlayingRef.current = false
      setPlaybackMode('review')
      setReviewPlaying(false)
      commitReviewTime(snapshot.fullTimeTimelineSeconds)
      return
    }
    if (snapshot.finalised) {
      playbackModeRef.current = 'review'
      reviewPlayingRef.current = false
      setPlaybackMode('review')
      setReviewPlaying(false)
      commitReviewTime(snapshot.fullTimeTimelineSeconds)
      return
    }
    const available = availableLiveSeconds()
    playbackModeRef.current = 'live'
    reviewPlayingRef.current = false
    setPlaybackMode('live')
    setReviewPlaying(false)
    setPlaybackSpeed(1)
    commitReviewTime(available)
  }, [availableLiveSeconds, commitReviewTime, isLiveMatch])

  /**
   * Play/Pause toggles the historical replay loop in REVIEW; pausing LIVE freezes the view at
   * the latest fully processed timestamp in REVIEW. At FULL_TIME the transport restarts Replay
   * from the beginning. Half-time and full-time keep the provider state (never pretend play).
   */
  const toggleLivePlayback = useCallback(() => {
    const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    const available = clampReplayTime(snapshot.processedTimelineSeconds, snapshot.processedTimelineSeconds, timelineDuration)

    if (!isLiveMatch) {
      if (reviewPlayingRef.current) {
        reviewPlayingRef.current = false
        setReviewPlaying(false)
        return
      }
      const current = clampReplayTime(reviewTimeRef.current, available, timelineDuration)
      if (current >= available - 0.05) {
        replayFromStart()
        return
      }
      commitReviewTime(current)
      reviewPlayingRef.current = true
      setReviewPlaying(true)
      return
    }

    if (snapshot.finalised) {
      const current = clampReplayTime(reviewTimeRef.current, available, timelineDuration)
      if (reviewPlayingRef.current) {
        reviewPlayingRef.current = false
        setReviewPlaying(false)
        return
      }
      if (playbackModeRef.current === 'live' || current >= available - 0.05) {
        replayFromStart()
        return
      }
      commitReviewTime(current)
      reviewPlayingRef.current = true
      setReviewPlaying(true)
      return
    }

    if (playbackModeRef.current === 'live') {
      if (snapshot.period === 'half-time') return
      playbackModeRef.current = 'review'
      reviewPlayingRef.current = false
      setPlaybackMode('review')
      setReviewPlaying(false)
      commitReviewTime(available)
      return
    }
    if (reviewPlayingRef.current) {
      reviewPlayingRef.current = false
      setReviewPlaying(false)
      return
    }
    const current = clampReplayTime(reviewTimeRef.current, available, timelineDuration)
    commitReviewTime(current)
    reviewPlayingRef.current = true
    setReviewPlaying(true)
  }, [availableLiveSeconds, commitReviewTime, replayFromStart, timelineDuration, isLiveMatch])

  const setLivePlaybackSpeed = useCallback((speed: PlaybackSpeed) => {
    if (speed !== 1 && speed !== 2 && speed !== 4) return
    setPlaybackSpeed(speed)
  }, [])

  // Replay animation loop: advances from real frame timestamps at the selected speed along the
  // playing timeline and clamps at the provider's latest processed edge. Cleaned up on pause,
  // seek, route change or unmount; entering REVIEW never touches the live feed interval above.
  useEffect(() => {
    if (playbackMode !== 'review' || !reviewPlaying) return
    let raf = 0
    let last = performance.now()
    const step = (now: number) => {
      // Cap the frame delta so returning from a background tab cannot jump the replay clock.
      const delta = Math.min(0.25, Math.max(0, (now - last) / 1000))
      last = now
      const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
      const result = advanceReplayTime(
        reviewTimeRef.current,
        delta,
        playbackSpeed,
        snapshot.processedTimelineSeconds,
        snapshot.timelineDurationSeconds,
      )
      reviewTimeRef.current = result.time
      setReviewTime(result.time)
      if (result.reachedEdge) {
        reviewPlayingRef.current = false
        setReviewPlaying(false)
        return
      }
      raf = window.requestAnimationFrame(step)
    }
    raf = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(raf)
  }, [playbackMode, reviewPlaying, playbackSpeed, data.durationSeconds])

  // Provider-confirmed full-time: stop following the realtime playhead exactly once, preserve
  // the final timestamp (including stoppage time) and remain in FULL_TIME until the user
  // explicitly chooses Replay or seeks. Other snapshots keep updating while finalised.
  useEffect(() => {
    if (!isLiveMatch) return
    if (!liveSnapshot.finalised) {
      finalisedHandledRef.current = false
      return
    }
    if (finalisedHandledRef.current) return
    finalisedHandledRef.current = true
    playbackModeRef.current = 'review'
    reviewPlayingRef.current = false
    setPlaybackMode('review')
    setReviewPlaying(false)
    commitReviewTime(liveSnapshot.fullTimeTimelineSeconds)
  }, [liveSnapshot.finalised, liveSnapshot.fullTimeTimelineSeconds, commitReviewTime, isLiveMatch])

  // Playback state is app-level and intentionally persists across route/view changes.
  // Leaving the Live Match view never stops, resumes or rewinds the replay cursor.

  const availablePlaybackTime = liveSnapshot.processedTimelineSeconds
  const finalTime = liveSnapshot.fullTimeTimelineSeconds
  const playbackTime = playbackMode === 'live'
    ? (liveSnapshot.finalised ? finalTime : availablePlaybackTime)
    : Math.min(Math.max(reviewTime, 0), availablePlaybackTime)

  let playbackState: PlaybackState
  if (!isLiveMatch) {
    if (reviewPlaying) playbackState = 'review'
    else if (playbackTime >= finalTime - 0.05) playbackState = 'full-time'
    else if (Math.abs(playbackTime - firstHalfEndTimeline) < 0.05) playbackState = 'half-time'
    else playbackState = 'paused'
  } else if (liveSnapshot.finalised && playbackMode === 'live') {
    playbackState = 'full-time'
  } else if (playbackMode === 'live') {
    playbackState = liveSnapshot.period === 'half-time' ? 'half-time' : 'live'
  } else if (reviewPlaying) {
    playbackState = 'review'
  } else if (liveSnapshot.finalised && playbackTime >= finalTime - 0.05) {
    playbackState = 'full-time'
  } else if (!liveSnapshot.finalised && Math.abs(playbackTime - firstHalfEndTimeline) < 0.05) {
    playbackState = 'half-time'
  } else {
    playbackState = 'paused'
  }

  const livePlayback: LivePlaybackViewState = {
    mode: playbackMode,
    state: playbackState,
    time: playbackTime,
    availableTime: availablePlaybackTime,
    playing: playbackState === 'live' || playbackState === 'review',
    speed: playbackSpeed,
    finalised: isLiveMatch ? liveSnapshot.finalised : playbackState === 'full-time',
    period: liveSnapshot.period,
    fullTimeSeconds: finalTime,
  }

  /* ---------------------------- saved history ------------------------ */

  const refreshSavedWorkspaces = useCallback(async () => {
    try {
      const res = await fetch(`/api/workspace?locale=${encodeURIComponent(locale)}`, { cache: 'no-store', headers: { Accept: 'application/json' } })
      if (!res.ok) return
      const payload = (await res.json()) as WorkspaceListResponse
      if (payload.provider === 'mock' || payload.provider === 'openui') setProviderId(payload.provider)
      if (Array.isArray(payload.workspaces)) setSavedWorkspaces(payload.workspaces)
      if (Array.isArray(payload.suggestions)) {
        setPrimarySuggestions(payload.suggestions.slice(0, 3).map((item) => ({
          question: item.question,
          label: item.label || item.question,
          ...(item.tag ? { tag: item.tag } : {}),
        })))
      }
      if (Array.isArray(payload.supportQuestions)) setSupportQuestions(payload.supportQuestions.slice(0, 2))
      if (Array.isArray(payload.recentQuestions)) {
        setRecentQuestions(payload.recentQuestions.slice(0, 12).map((entry) => ({
          id: entry.id,
          question: entry.question,
          locale: entry.locale,
          askedAt: entry.askedAt,
          clockSeconds: entry.clockSeconds,
          ...(entry.workspaceId ? { workspaceId: entry.workspaceId } : {}),
        })))
      }
    } catch {
      // History is optional; it never blocks analysis.
    } finally {
      setSavedLoaded(true)
    }
  }, [locale])

  const saveRecentToServer = useCallback(async (entry: RecentQuestion): Promise<void> => {
    try {
      await fetch('/api/recent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(entry),
      })
    } catch {
      // Recent history is auxiliary; generation continues even if it cannot be saved.
    }
  }, [])

  useEffect(() => {
    void refreshSavedWorkspaces()
  }, [refreshSavedWorkspaces])

  const mergeSavedWorkspace = useCallback((record: WorkspaceRecord) => {
    setSavedWorkspaces((prev) => {
      const key = normalizeQuestion(record.question)
      const rest = prev.filter((r) =>
        r.id !== record.id &&
        !(r.matchId === record.matchId &&
          r.provider === record.provider &&
          (r.locale ?? 'en') === (record.locale ?? 'en') &&
          normalizeQuestion(r.question) === key))
      return [record, ...rest].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    })
  }, [])

  const saveActiveWorkspace = useCallback(async (recordOverride?: WorkspaceRecord): Promise<boolean> => {
    const record = recordOverride ?? activeWorkspaceRef.current
    if (!record) return false
    try {
      const res = await fetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ workspace: record }),
      })
      if (!res.ok) return false
      const payload = (await res.json()) as { workspace?: WorkspaceRecord }
      const saved = payload.workspace ?? record
      mergeSavedWorkspace(saved)
      setActiveWorkspace((prev) => (prev && prev.id === saved.id ? saved : prev))
      await refreshSavedWorkspaces()
      return true
    } catch {
      return false
    }
  }, [mergeSavedWorkspace, refreshSavedWorkspaces])

  /* ---------------------------- generation --------------------------- */

  const applyFinishedWorkspace = useCallback((result: WorkspaceApiResponse, recentId?: string) => {
    setRemovedWorkspaceId(null)
    setActiveWorkspace(result.workspace)
    setGenerationScope(result.workspace.analysisScope ?? recordScope(result.workspace))
    setActiveQuestion(result.workspace.question)
    setStreamingSource('')
    setParseError('')
    setScopeNotice(null)
    setGenerationError('')
    setFailedPrompt(null)
    setInspectedMoment(null)
    if (recentId) {
      const existing = recentQuestionsRef.current.find((entry) => entry.id === recentId)
      const updated = existing ? { ...existing, workspaceId: result.workspace.id } : null
      if (updated) {
        recentQuestionsRef.current = recentQuestionsRef.current.map((entry) => (entry.id === recentId ? updated : entry))
        setRecentQuestions((prev) => prev.map((entry) => (entry.id === recentId ? updated : entry)))
        void saveRecentToServer(updated).finally(() => { void refreshSavedWorkspaces() })
      } else {
        void refreshSavedWorkspaces()
      }
    } else {
      void refreshSavedWorkspaces()
    }
  }, [dispatch, refreshSavedWorkspaces, saveRecentToServer])

  const adoptWorkspace = useCallback((record: WorkspaceRecord) => {
    setRemovedWorkspaceId(null)
    abortRef.current?.abort()
    abortRef.current = null
    const scope = recordScope(record)
    setActiveWorkspace(record)
    setGenerationScope(scope)
    setActiveQuestion(record.question)
    setStreamingSource('')
    setParseError('')
    setScopeNotice(null)
    setGenerationError('')
    setFailedPrompt(null)
    setInspectedMoment(null)
    setIsGenerating(false)
  }, [])

  const runPrompt = useCallback(async (
    rawQuestion: string,
    options?: { fixedScope?: AnalysisScope; updateFrom?: WorkspaceRecord },
  ) => {
    const copy = SHELL_COPY[locale]
    const question = rawQuestion.trim()
    if (!question || isGeneratingRef.current) return
    const previousForUpdate = options?.updateFrom ?? null
    setInspectedMoment(null)

    // The analysis cutoff is the latest processed provider timestamp captured at submission.
    const snapshotAtSubmit = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    const processedThroughAtSubmit = snapshotAtSubmit.processedThroughSeconds
    const inheritedScope = previousForUpdate
      ? null
      : pathnameRef.current.startsWith('/analysis/')
        ? activeScopeRef.current
        : null
    const scope = options?.fixedScope
      ? options.fixedScope
      : resolveAnalysisScope({
          question,
          inheritedScope,
          processedThroughSeconds: processedThroughAtSubmit,
          durationSeconds: data.durationSeconds,
        }).scope

    setRemovedWorkspaceId(null)
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const recentId = `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const recentEntry: RecentQuestion = {
      id: recentId,
      question,
      locale,
      askedAt: new Date().toISOString(),
      clockSeconds: Math.floor(scope.toSeconds),
    }
    setRecentQuestions((prev) => {
      const next = [
        recentEntry,
        ...prev.filter((entry) => !(entry.locale === locale && normalizeQuestion(entry.question) === normalizeQuestion(question))),
      ].slice(0, 12)
      recentQuestionsRef.current = next
      return next
    })
    void saveRecentToServer(recentEntry)
    setPrompt('')
    setActiveQuestion(question)
    setGenerationScope(scope)
    setActiveWorkspace(null)
    setStreamingSource('')
    setParseError('')
    setScopeNotice(null)
    setGenerationError('')
    setFailedPrompt(null)
    setSavedOpen(false)
    setComposerOpen(false)
    setIsGenerating(true)
    isGeneratingRef.current = true

    const restorePrevious = () => {
      if (!previousForUpdate) return
      setActiveWorkspace(previousForUpdate)
      setGenerationScope(recordScope(previousForUpdate))
      setActiveQuestion(previousForUpdate.question)
      setStreamingSource('')
      setParseError('')
      setScopeNotice(null)
      setFailedPrompt(null)
      setIsGenerating(false)
      isGeneratingRef.current = false
      if (pathnameRef.current !== `/analysis/${previousForUpdate.id}`) {
        void goToAnalysis(previousForUpdate.id, { replace: true })
      }
    }

    let sourceText = ''
    let doneEvent: WorkspaceApiResponse | null = null
    let streamError: string | null = null
    let scopeIssue: ScopeNotice | null = null
    const liveNav: { promise: Promise<unknown> | null } = { promise: null }
    let navigatedToLive = false

    const ensureLiveRoute = () => {
      if (navigatedToLive) return
      navigatedToLive = true
      if (pathnameRef.current !== '/analysis/live') {
        liveNav.promise = goToAnalysis('live', { replace: pathnameRef.current.startsWith('/analysis/') })
      }
    }

    try {
      const response = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          question,
          time: scope.toSeconds,
          scope,
          processedThroughSeconds: processedThroughAtSubmit,
          locale,
          stream: true,
          ...(previousForUpdate ? { updateFromWorkspaceId: previousForUpdate.id } : {}),
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string; details?: ScopeErrorDetails }
        if (payload.code === 'UNSUPPORTED_QUESTION' || payload.code === 'INSUFFICIENT_EVIDENCE') {
          scopeIssue = {
            message: payload.error || copy.scopeFallback,
            supportedQuestions: scopeQuestions(payload.details, supportQuestions),
          }
        } else {
          throw new Error(payload.error || copy.requestFailed(response.status))
        }
      } else {
        const contentType = response.headers.get('content-type') ?? ''
        if (!contentType.includes('text/event-stream')) {
          const result = (await response.json()) as WorkspaceApiResponse
          applyFinishedWorkspace(result, recentId)
          if (pathnameRef.current !== `/analysis/${result.workspace.id}`) {
            await goToAnalysis(result.workspace.id)
          }
          return
        }
        if (!response.body) throw new Error(copy.emptyStream)

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        const consumeBlock = (block: string) => {
          for (const line of block.split('\n')) {
            if (!line.startsWith('data:')) continue
            let event: StreamEvent
            try {
              event = JSON.parse(line.slice(5).trim()) as StreamEvent
            } catch {
              continue
            }
            switch (event.type) {
              case 'resolved': {
                // The workspace is a stable snapshot at the resolved analysis scope; no playback cursor is moved.
                ensureLiveRoute()
                break
              }
              case 'generating':
                ensureLiveRoute()
                break
              case 'delta':
                ensureLiveRoute()
                sourceText += event.text
                setStreamingSource(sourceText)
                break
              case 'error': {
                streamError = event.error || copy.generationFailed
                if (event.code === 'UNSUPPORTED_QUESTION' || event.code === 'INSUFFICIENT_EVIDENCE') {
                  scopeIssue = {
                    message: event.error || copy.scopeFallback,
                    supportedQuestions: scopeQuestions(event.details, supportQuestions),
                  }
                }
                break
              }
              case 'done':
                doneEvent = event
                break
            }
          }
        }

        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let separator = buffer.indexOf('\n\n')
          while (separator !== -1) {
            consumeBlock(buffer.slice(0, separator))
            buffer = buffer.slice(separator + 2)
            separator = buffer.indexOf('\n\n')
          }
          if (streamError) {
            await reader.cancel().catch(() => undefined)
            break
          }
        }
        buffer += decoder.decode()
        if (buffer.trim()) consumeBlock(buffer)
      }

      if (liveNav.promise) await liveNav.promise

      if (scopeIssue) {
        if (previousForUpdate) {
          setGenerationError(scopeIssue.message)
          restorePrevious()
          return
        }
        setScopeNotice(scopeIssue)
        setGenerationScope(null)
        setActiveQuestion('')
        setStreamingSource('')
        setIsGenerating(false)
        if (pathnameRef.current !== '/') void goToRoom(true)
        return
      }
      if (streamError) throw new Error(streamError)
      if (!doneEvent) throw new Error(copy.streamEndedEarly)
      const finished: WorkspaceApiResponse = doneEvent
      applyFinishedWorkspace(finished, recentId)
      if (pathnameRef.current === '/analysis/live') {
        await goToAnalysis(finished.workspace.id, { replace: true })
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (liveNav.promise) await liveNav.promise.catch(() => undefined)
      if (previousForUpdate) {
        setGenerationError(error instanceof Error ? error.message : copy.errorFallbackShort)
        setFailedPrompt(question)
        restorePrevious()
        return
      }
      setActiveWorkspace(null)
      setGenerationScope(null)
      setActiveQuestion('')
      setStreamingSource('')
      setGenerationError(error instanceof Error ? error.message : copy.errorFallbackShort)
      setFailedPrompt(question)
      setIsGenerating(false)
      if (pathnameRef.current.startsWith('/analysis/')) void goToRoom(true)
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        isGeneratingRef.current = false
        setIsGenerating(false)
      }
    }
  }, [applyFinishedWorkspace, data.durationSeconds, dispatch, goToAnalysis, goToRoom, locale, saveRecentToServer, supportQuestions])

  /* ----------------------------- actions ----------------------------- */

  const returnToRoom = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    isGeneratingRef.current = false
    setActiveWorkspace(null)
    setGenerationScope(null)
    setActiveQuestion('')
    setStreamingSource('')
    setParseError('')
    setGenerationError('')
    setFailedPrompt(null)
    setSavedOpen(false)
    setComposerOpen(false)
    setInspectedMoment(null)
    setIsGenerating(false)
    void goToRoom()
  }, [goToRoom])

  // Clear the active investigation when the route is the match room (e.g. browser Back).
  useEffect(() => {
    if (pathname === '/' && !isGenerating) {
      setActiveWorkspace(null)
      setGenerationScope(null)
      setActiveQuestion('')
      setStreamingSource('')
      setParseError('')
      setInspectedMoment(null)
    }
  }, [pathname, isGenerating])

  const updateAnalysisToLive = useCallback(() => {
    const previous = activeWorkspaceRef.current
    if (!previous || isGeneratingRef.current) return
    const snapshot = liveFeedRef.current?.getSnapshot() ?? liveSnapshotRef.current
    const previousScope = recordScope(previous)
    const nextScope = scopeForLiveUpdate(previousScope, snapshot.processedThroughSeconds, data.durationSeconds)
    void runPrompt(previous.question, { fixedScope: nextScope, updateFrom: previous })
  }, [data.durationSeconds, runPrompt])

  const openSavedWorkspace = useCallback((record: WorkspaceRecord) => {
    setSavedOpen(false)
    setComposerOpen(false)
    if (pathnameRef.current === `/analysis/${record.id}`) {
      if (activeWorkspaceRef.current?.id !== record.id) adoptWorkspace(record)
      return
    }
    void goToAnalysis(record.id)
  }, [adoptWorkspace, goToAnalysis])

  const openRecentQuestion = useCallback((entry: RecentQuestion) => {
    if (entry.workspaceId) {
      const existing = savedWorkspaces.find((record) => record.id === entry.workspaceId)
      if (existing) {
        openSavedWorkspace(existing)
        return
      }
    }
    void runPrompt(entry.question)
  }, [openSavedWorkspace, runPrompt, savedWorkspaces])

  const toggleSaved = useCallback(() => {
    setComposerOpen(false)
    setSavedOpen((open) => !open)
  }, [])

  const openComposer = useCallback(() => {
    setSavedOpen(false)
    setComposerOpen(true)
  }, [])

  const closeComposer = useCallback(() => setComposerOpen(false), [])

  const toggleComposer = useCallback(() => {
    setSavedOpen(false)
    setComposerOpen((open) => !open)
  }, [])

  useEffect(() => {
    if (savedOpen) void refreshSavedWorkspaces()
  }, [savedOpen, refreshSavedWorkspaces])

  const closeSaved = useCallback(() => setSavedOpen(false), [])

  const removeSavedWorkspace = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/workspace?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (!res.ok) return
    } catch {
      return
    }
    setSavedWorkspaces((prev) => prev.filter((r) => r.id !== id))
    setRemovedWorkspaceId(id)
    if (activeWorkspaceRef.current?.id === id) {
      setActiveWorkspace(null)
      setActiveQuestion('')
      setStreamingSource('')
      setParseError('')
      setGenerationError('')
      setFailedPrompt(null)
      setIsGenerating(false)
      if (pathnameRef.current.startsWith('/analysis/')) void goToRoom(true)
    }
    void refreshSavedWorkspaces()
  }, [goToRoom, refreshSavedWorkspaces])

  const handleAskFollowUp = useCallback((question: string) => {
    void runPrompt(question)
  }, [runPrompt])

  const handleWorkspaceError = useCallback((errors: unknown[]) => {
    setParseError(errors.length ? errors.map((e) => String((e as { message?: string }).message ?? e)).join(' · ') : '')
  }, [])

  const submitPrompt = useCallback(() => {
    void runPrompt(prompt)
  }, [prompt, runPrompt])

  const handleSelectPlayer = useCallback((id: string) => {
    if (!getPlayerById(data, id)) return
    dispatch({ type: 'SELECT_PLAYER', playerId: id })
  }, [data, dispatch])

  const handleClearPlayer = useCallback(() => dispatch({ type: 'SELECT_PLAYER', playerId: null }), [dispatch])

  const inspectMoment = useCallback((request: InspectMomentRequest) => {
    setInspectedMoment({ ...request, timeSeconds: clamp(request.timeSeconds, 0, data.durationSeconds) })
  }, [data.durationSeconds])

  const clearInspection = useCallback(() => setInspectedMoment(null), [])

  const dismissNotice = useCallback(() => {
    setScopeNotice(null)
    setGenerationError('')
    setFailedPrompt(null)
  }, [])

  useEffect(() => () => {
    abortRef.current?.abort()
  }, [])

  const value = useMemo<MatchRoomContextValue>(() => ({
    locale,
    changeLocale,
    prompt,
    setPrompt,
    submitPrompt,
    isGenerating,
    activeQuestion,
    activeWorkspace,
    streamingSource,
    parseError,
    referenceClock,
    analysisScope,
    hasNewData,
    liveSnapshot,
    livePlayback,
    seekLivePlayback,
    toggleLivePlayback,
    replayFromStart,
    setLivePlaybackSpeed,
    returnToLive,
    updateAnalysisToLive,
    inspectedMoment,
    inspectMoment,
    clearInspection,
    scopeNotice,
    generationError,
    failedPrompt,
    savedWorkspaces,
    savedLoaded,
    savedOpen,
    composerOpen,
    removedWorkspaceId,
    recentQuestions,
    openRecentQuestion,
    providerId,
    primarySuggestions,
    extraSuggestions,
    toggleSaved,
    closeSaved,
    openComposer,
    closeComposer,
    toggleComposer,
    refreshSavedWorkspaces,
    removeSavedWorkspace,
    openSavedWorkspace,
    adoptWorkspace,
    mergeSavedWorkspace,
    runPrompt,
    saveActiveWorkspace,
    dismissNotice,
    handleAskFollowUp,
    handleWorkspaceError,
    handleSelectPlayer,
    handleClearPlayer,
    returnToRoom,
  }), [
    locale, changeLocale, prompt, submitPrompt, isGenerating, activeQuestion, activeWorkspace, streamingSource, parseError, referenceClock,
    analysisScope, hasNewData, liveSnapshot, livePlayback, seekLivePlayback, toggleLivePlayback, replayFromStart, setLivePlaybackSpeed, returnToLive,
    updateAnalysisToLive, inspectedMoment, inspectMoment, clearInspection,
    providerId, scopeNotice, generationError, failedPrompt, savedWorkspaces, savedLoaded, savedOpen, composerOpen, removedWorkspaceId, recentQuestions, openRecentQuestion, primarySuggestions, extraSuggestions,
    toggleSaved, closeSaved, openComposer, closeComposer, toggleComposer, refreshSavedWorkspaces, removeSavedWorkspace, openSavedWorkspace, adoptWorkspace, mergeSavedWorkspace,
    runPrompt, saveActiveWorkspace, dismissNotice, handleAskFollowUp, handleWorkspaceError, handleSelectPlayer, handleClearPlayer, returnToRoom,
  ])

  return <MatchRoomContext.Provider value={value}>{children}</MatchRoomContext.Provider>
}
