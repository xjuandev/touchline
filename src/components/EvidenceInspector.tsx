import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Eye, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import type { MatchData, MatchEvent, TeamId } from '../data/types'
import type { Locale } from '../lib/i18n'
import type { InspectionInsight, InspectMomentRequest } from '../lib/inspection'
import { resolveEvidenceMoment, evidenceNarrative } from '../lib/evidence'
import { getMatchDataProvider } from '../lib/match/provider'
import { eventTimeSeconds, formatClock } from '../lib/match-state'
import { pitchDistanceMeters } from '../lib/pressing'
import { eventTitle } from '../lib/i18n'
import { SHELL_COPY } from '../lib/shell-copy'
import { Pitch, type PitchHighlight, type PitchLayers } from './pitch/Pitch'

/** Focused historical inspection: pitch + trajectories at one evidence timestamp. */
const INSPECTION_LAYERS: PitchLayers = {
  heatmap: false,
  trails: true,
  passingLanes: false,
  defensiveLine: false,
  compactness: false,
  pressureZones: false,
  shotMap: false,
}

const TEAM_COLORS: Record<TeamId, string> = { home: '#34d399', away: '#c084fc' }
const KNOWN_INSIGHT_IDS = new Set(['shape', 'block', 'ball', 'action', 'protagonist', 'nearest', 'selected'])

function resolveInsightKind(insight: InspectionInsight, index: number): string {
  if (KNOWN_INSIGHT_IDS.has(insight.id)) return insight.id
  const text = `${insight.title} ${insight.detail}`.toLowerCase()
  if (/bloque|block|amplitud|width|depth/.test(text)) return 'block'
  if (/balón|ball|posesión|possession|cerca|closest/.test(text)) return 'ball'
  if (/movimiento|movement|recor|run|protagon/.test(text)) return 'protagonist'
  if (/acción|action|registrad|recorded/.test(text)) return 'action'
  if (/forma|shape|equipo|team/.test(text)) return 'shape'
  return ['shape', 'ball', 'action'][index % 3]
}

interface ShapeInfo {
  team: TeamId
  short: string
  entries: { player: MatchData['players'][number]; pos: { x: number; y: number } }[]
  meanX: number
  meanY: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  lengthM: number
  widthM: number
}

function buildTeamShape(
  data: MatchData,
  frame: { players: Record<string, { x: number; y: number }> },
  team: TeamId,
): ShapeInfo {
  const entries = data.players
    .filter((player) => player.team === team && frame.players[player.id])
    .map((player) => ({ player, pos: frame.players[player.id] }))
  if (entries.length === 0) {
    return {
      team, short: data[team].short, entries: [],
      meanX: 50, meanY: 50, minX: 50, minY: 50, maxX: 50, maxY: 50, lengthM: 0, widthM: 0,
    }
  }
  const xs = entries.map((entry) => entry.pos.x)
  const ys = entries.map((entry) => entry.pos.y)
  const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length
  const meanY = ys.reduce((sum, value) => sum + value, 0) / ys.length
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return {
    team,
    short: data[team].short,
    entries,
    meanX: Math.round(meanX * 10) / 10,
    meanY: Math.round(meanY * 10) / 10,
    minX: Math.max(0, minX - 2),
    minY: Math.max(0, minY - 2),
    maxX: Math.min(100, maxX + 2),
    maxY: Math.min(100, maxY + 2),
    lengthM: Math.round(((maxX - minX) / 100) * 105 * 10) / 10,
    widthM: Math.round(((maxY - minY) / 100) * 68 * 10) / 10,
  }
}

interface EvidenceInspectorProps {
  inspection: InspectMomentRequest
  data: MatchData
  locale: Locale
  selectedPlayerId: string | null
  onSelectPlayer: (id: string) => void
  onClearPlayer: () => void
  onClose: () => void
}

export function EvidenceInspector({
  inspection,
  data,
  locale,
  selectedPlayerId,
  onSelectPlayer,
  onClearPlayer,
  onClose,
}: EvidenceInspectorProps) {
  const copy = SHELL_COPY[locale]
  const rootRef = useRef<HTMLElement>(null)
  const previousFocusRef = useRef<Element | null>(null)
  const selectedPlayerRef = useRef<string | null>(selectedPlayerId)
  selectedPlayerRef.current = selectedPlayerId
  const [insights, setInsights] = useState<InspectionInsight[]>([])
  const [insightsLoading, setInsightsLoading] = useState(true)
  const [insightsError, setInsightsError] = useState('')
  const [insightsRetry, setInsightsRetry] = useState(0)
  const [activeInsightId, setActiveInsightId] = useState<string | null>(null)
  const playerKey = (inspection.playerIds ?? []).join(',')
  const clock = Math.max(0, Math.min(data.durationSeconds, inspection.timeSeconds))
  const provider = getMatchDataProvider(data)
  const frame = useMemo(() => provider.getFrame(clock), [provider, clock])
  const evidenceMoment = inspection.evidenceId ? resolveEvidenceMoment(data, inspection.evidenceId) : null
  const directEvent: MatchEvent | undefined = inspection.eventId
    ? data.events.find((e) => e.id === inspection.eventId)
    : evidenceMoment?.eventId
      ? data.events.find((e) => e.id === evidenceMoment.eventId)
      : undefined
  let event: MatchEvent | undefined = directEvent

  // Chart marks without a recorded event still inspect the tracked moment; nearby event adds context.
  if (!evidenceMoment && !event) {
    event = provider.getNearestEvent(clock, 20) ?? undefined
  }

  const moment = evidenceMoment ?? (event
    ? {
        id: event.id,
        kind: 'event' as const,
        timeSeconds: eventTimeSeconds(event),
        team: event.team,
        eventId: event.id,
        playerIds: event.playerId ? [event.playerId] : [],
        weight: 0,
      }
    : null)
  const narrative = moment
    ? evidenceNarrative(moment, data, locale)
    : { title: copy.inspectionTrackedTitle, detail: copy.inspectionTrackedDetail(formatClock(clock)) }

  const involvedIds = [...new Set([
    ...(inspection.playerIds ?? []),
    ...(evidenceMoment?.playerIds ?? []),
    ...(event?.playerId ? [event.playerId] : []),
  ])].filter((id) => data.players.some((p) => p.id === id)).slice(0, 8)

  const movementRows = involvedIds
    .map((id) => {
      const player = data.players.find((p) => p.id === id)
      if (!player) return null
      const end = provider.getPlayerPosition(id, clock)
      const start = provider.getPlayerPosition(id, Math.max(0, clock - 6))
      return { player, distance: pitchDistanceMeters(end, start) }
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row))

  useEffect(() => {
    let cancelled = false
    setInsights([])
    setActiveInsightId(null)
    setInsightsError('')
    setInsightsLoading(true)
    fetch('/api/insight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        timeSeconds: inspection.timeSeconds,
        ...(inspection.evidenceId ? { evidenceId: inspection.evidenceId } : {}),
        ...(inspection.eventId ? { eventId: inspection.eventId } : {}),
        ...(inspection.playerIds && inspection.playerIds.length > 0 ? { playerIds: inspection.playerIds } : {}),
        selectedPlayerId: selectedPlayerRef.current,
        locale,
      }),
    })
      .then(async (res) => {
        const payload = (await res.json().catch(() => ({}))) as { insights?: InspectionInsight[]; error?: string }
        if (!res.ok) throw new Error(payload.error || copy.insightsError)
        return payload
      })
      .then((payload) => {
        if (cancelled) return
        setInsights(Array.isArray(payload.insights) ? payload.insights.slice(0, 3) : [])
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setInsightsError(error instanceof Error && error.message ? error.message : copy.insightsError)
      })
      .finally(() => {
        if (!cancelled) setInsightsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [inspection.timeSeconds, inspection.evidenceId, inspection.eventId, playerKey, locale, insightsRetry, copy.insightsError])

  useEffect(() => {
    if (insights.length === 0) {
      setActiveInsightId(null)
      return
    }
    setActiveInsightId((current) => (current && insights.some((insight) => insight.id === current) ? current : insights[0].id))
  }, [insights])

  const activeInsight = activeInsightId
    ? insights.find((insight) => insight.id === activeInsightId) ?? insights[0] ?? null
    : insights[0] ?? null
  const activeInsightIndex = activeInsight ? Math.max(0, insights.findIndex((insight) => insight.id === activeInsight.id)) : 0

  const pitchHighlight = useMemo<PitchHighlight | null>(() => {
    if (!activeInsight) return null
    const kind = resolveInsightKind(activeInsight, activeInsightIndex)
    const caption = activeInsight.title
    const home = buildTeamShape(data, frame, 'home')
    const away = buildTeamShape(data, frame, 'away')
    const shapes: Record<TeamId, ShapeInfo> = { home, away }

    const nearestToBall = (() => {
      let best: { player: MatchData['players'][number]; pos: { x: number; y: number }; distance: number } | null = null
      for (const player of data.players) {
        const pos = frame.players[player.id]
        if (!pos) continue
        const distance = pitchDistanceMeters(pos, frame.ball)
        if (!best || distance < best.distance) best = { player, pos, distance }
      }
      return best
    })()

    const ballFocus = (): PitchHighlight => ({
      id: `focus-ball-${clock}`,
      caption,
      players: nearestToBall ? [{ id: nearestToBall.player.id, color: TEAM_COLORS[nearestToBall.player.team], r: 26 }] : [],
      markers: nearestToBall ? [
        { x: frame.ball.x, y: frame.ball.y, r: 17, color: '#f8fafc', fill: 'rgba(248,250,252,0.12)' },
        { x: nearestToBall.pos.x, y: nearestToBall.pos.y, r: 11, color: TEAM_COLORS[nearestToBall.player.team], label: `#${nearestToBall.player.number}`, labelAnchor: 'bottom' },
      ] : [{ x: frame.ball.x, y: frame.ball.y, r: 17, color: '#f8fafc', fill: 'rgba(248,250,252,0.12)' }],
      lines: nearestToBall ? [{
        x1: frame.ball.x,
        y1: frame.ball.y,
        x2: nearestToBall.pos.x,
        y2: nearestToBall.pos.y,
        color: '#f8fafc',
        dashed: true,
        label: `${nearestToBall.distance.toFixed(1)} m`,
      }] : [],
    })

    if (kind === 'block') {
      const rects = (['home', 'away'] as TeamId[]).map((team) => {
        const shape = shapes[team]
        return {
          x1: shape.minX,
          y1: shape.minY,
          x2: shape.maxX,
          y2: shape.maxY,
          color: TEAM_COLORS[team],
          fill: team === 'home' ? 'rgba(52,211,153,0.10)' : 'rgba(192,132,252,0.10)',
          label: `${shape.short} · ${shape.lengthM.toFixed(1)} × ${shape.widthM.toFixed(1)} m`,
        }
      })
      return { id: `focus-block-${clock}`, caption, rects }
    }

    if (kind === 'shape') {
      if (directEvent) {
        const team = directEvent.team
        const shape = shapes[team]
        return {
          id: `focus-team-shape-${team}-${clock}`,
          caption,
          rects: [{
            x1: shape.minX,
            y1: shape.minY,
            x2: shape.maxX,
            y2: shape.maxY,
            color: TEAM_COLORS[team],
            fill: team === 'home' ? 'rgba(52,211,153,0.10)' : 'rgba(192,132,252,0.10)',
            dashed: true,
            label: `${shape.short} · ${shape.lengthM.toFixed(1)} × ${shape.widthM.toFixed(1)} m`,
          }],
          players: shape.entries.map(({ player }) => ({ id: player.id, color: TEAM_COLORS[team] })),
          markers: [{ x: shape.meanX, y: shape.meanY, r: 20, color: TEAM_COLORS[team], label: `${shape.short} ${shape.meanX}%` }],
        }
      }
      return {
        id: `focus-team-shapes-${clock}`,
        caption,
        players: [...home.entries, ...away.entries].map(({ player }) => ({ id: player.id, color: TEAM_COLORS[player.team], r: 22 })),
        markers: (['home', 'away'] as TeamId[]).map((team) => {
          const shape = shapes[team]
          return {
            x: shape.meanX,
            y: shape.meanY,
            r: 19,
            color: TEAM_COLORS[team],
            label: `${shape.short} ${shape.meanX}%`,
          }
        }),
      }
    }

    if (kind === 'ball' || kind === 'nearest') return ballFocus()

    if (kind === 'action' && directEvent) {
      const actorPos = directEvent.playerId ? frame.players[directEvent.playerId] : undefined
      const location = directEvent.actionLocation ?? actorPos
      if (location) {
        return {
          id: `focus-action-${directEvent.id}-${clock}`,
          caption,
          players: directEvent.playerId ? [{ id: directEvent.playerId, color: TEAM_COLORS[directEvent.team], r: 27 }] : [],
          markers: [{
            x: location.x,
            y: location.y,
            r: 22,
            color: TEAM_COLORS[directEvent.team],
            fill: directEvent.team === 'home' ? 'rgba(52,211,153,0.16)' : 'rgba(192,132,252,0.16)',
            label: data[directEvent.team].short,
            labelAnchor: 'top',
          }],
        }
      }
    }

    if (kind === 'protagonist' || kind === 'movement' || kind === 'selected') {
      const targetId = kind === 'selected'
        ? selectedPlayerId
        : directEvent?.playerId ?? inspection.playerIds?.find((id) => frame.players[id]) ?? selectedPlayerId
      const targetPlayer = targetId ? data.players.find((player) => player.id === targetId) : undefined
      if (targetId && targetPlayer && frame.players[targetId]) {
        const end = frame.players[targetId]
        const start = provider.getPlayerPosition(targetId, Math.max(0, clock - 6))
        const distance = pitchDistanceMeters(start, end)
        return {
          id: `focus-movement-${targetId}-${clock}`,
          caption,
          players: [{ id: targetId, color: TEAM_COLORS[targetPlayer.team], r: 27 }],
          lines: [{
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
            color: TEAM_COLORS[targetPlayer.team],
            width: 3,
            dashed: true,
            label: `${distance.toFixed(1)} m · 6 s`,
          }],
          markers: [{
            x: end.x,
            y: end.y,
            r: 10,
            color: TEAM_COLORS[targetPlayer.team],
            label: `#${targetPlayer.number}`,
            labelAnchor: 'bottom',
          }],
        }
      }
    }

    return ballFocus()
  }, [activeInsight, activeInsightIndex, clock, data, directEvent, frame, inspection.playerIds, provider, selectedPlayerId])

  useEffect(() => {
    previousFocusRef.current = document.activeElement
    rootRef.current?.focus({ preventScroll: true })
    return () => {
      const previous = previousFocusRef.current as HTMLElement | null
      if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const target = e.target as Element | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || (target as HTMLElement).isContentEditable)) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <section ref={rootRef} className="evidence-inspector" aria-label={copy.evidenceInspection} tabIndex={-1}>
      <header className="evidence-inspector-head">
        <div className="evidence-inspector-top">
          <div className="evidence-inspector-kicker">
            <Eye size={13} aria-hidden="true" />
            <span>{copy.evidenceInspection}</span>
          </div>
          <button type="button" className="evidence-return-btn" onClick={onClose}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{copy.returnToInvestigation}</span>
          </button>
        </div>
        <div className="evidence-inspector-title-row">
          <h2>{narrative.title}</h2>
          <span className="evidence-inspector-clock">{formatClock(clock)}</span>
        </div>
        <p className="evidence-inspector-detail">{narrative.detail}</p>
        <p className="evidence-inspector-note">{copy.inspectingNote(formatClock(clock))}</p>
      </header>

      <div className="evidence-inspector-grid">
        <div className="evidence-inspector-pitch">
          <Pitch
            data={data}
            time={clock}
            layers={INSPECTION_LAYERS}
            selectedPlayerId={selectedPlayerId}
            selectedTeam="both"
            perspective="out-of-possession"
            locale={locale}
            flip={false}
            onSelectPlayer={onSelectPlayer}
            onClearPlayer={onClearPlayer}
            highlight={pitchHighlight}
          />
        </div>

        <aside className="evidence-inspector-side">
          {event ? (
            <div className="evidence-event-card">
              <span className="evidence-event-time">{formatClock(eventTimeSeconds(event))} · {data[event.team].short}</span>
              <strong>{eventTitle(locale, event)}</strong>
              <small>{event.playerName}</small>
            </div>
          ) : null}

          {movementRows.length > 0 ? (
            <div className="evidence-players">
              <h3>{copy.inspectionPlayers}</h3>
              <div className="evidence-player-list">
                {movementRows.map(({ player, distance }) => (
                  <button
                    key={player.id}
                    type="button"
                    className={`evidence-player-row ${selectedPlayerId === player.id ? 'is-selected' : ''}`}
                    aria-pressed={selectedPlayerId === player.id}
                    onClick={() => onSelectPlayer(player.id)}
                  >
                    <span className="evidence-player-dot" style={{ background: player.team === 'home' ? '#10b981' : '#a855f7' }} aria-hidden="true" />
                    <span className="evidence-player-name">
                      <strong>#{player.number} {player.name}</strong>
                      <small>{data[player.team].short}</small>
                    </span>
                    <span className="evidence-player-run">{copy.inspectionMovement(distance)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </aside>

        <div className="evidence-insights" aria-live="polite" aria-busy={insightsLoading}>
          <div className="evidence-insights-head">
            <span className="evidence-insights-kicker">
              <Sparkles size={13} aria-hidden="true" />
              {copy.insightsTitle}
            </span>
            <span className="evidence-insights-badge">{copy.insightsBadge}</span>
          </div>
          {insightsLoading ? (
            <div className="evidence-insights-loading" role="status">
              <Loader2 size={14} className="spin" aria-hidden="true" />
              <span>{copy.insightsLoading}</span>
            </div>
          ) : insightsError ? (
            <div className="evidence-insights-error" role="alert">
              <span>{insightsError}</span>
              <button type="button" className="evidence-insights-retry" onClick={() => setInsightsRetry((value) => value + 1)}>
                <RefreshCw size={12} aria-hidden="true" />
                {copy.insightsRetry}
              </button>
            </div>
          ) : (
            <ul className="evidence-insight-list">
              {insights.map((insight) => {
                const isActive = activeInsight?.id === insight.id
                return (
                  <li key={insight.id}>
                    <button
                      type="button"
                      className={`evidence-insight-item ${isActive ? 'is-active' : ''}`}
                      aria-pressed={isActive}
                      onClick={() => setActiveInsightId(insight.id)}
                    >
                      <strong>{insight.title}</strong>
                      <span>{insight.detail}</span>
                      <small>{isActive ? copy.insightsShownOnPitch : copy.insightsShowOnPitch}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="evidence-insights-note">{copy.insightsNote}</p>
        </div>
      </div>
    </section>
  )
}
