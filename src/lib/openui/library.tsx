import { useMemo, useState } from 'react'
import { action, createLibrary, defineComponent, useIsStreaming, useTriggerAction } from '@openuidev/react-lang'
import { z } from 'zod/v4'
import type { EvidenceMoment, Player } from '../../data/types'
import { evidenceNarrative } from '../evidence'
import { roleLabel, type Locale } from '../i18n'
import { eventTimeSeconds, formatClock } from '../match-state'
import {
  getPressingAnalytics,
  getPressingWindowAnalytics,
  pitchDistanceMeters,
  PRESSING_METRIC_IDS,
  type HalfPressingStats,
  type PressingMetricId,
  type PressingWindowAnalytics,
  type PressureHeatBlob,
} from '../pressing'
import { useWorkspace } from './context'
import { MomentumChart, PassNetwork, PlayerImpact, ShotMap, ShotZones, TerritoryHeatmap, TurnoverMap, XgDistribution } from './insight-components'
import { ActionTimeline, ActionTypeDistribution, PlayerActionSummary, SpatialOccupationOverTime, TeamSpatialOccupationMap } from './soccertrack-components'

const L = (locale: Locale, en: string, es: string) => (locale === 'es' ? es : en)
const TEAM_COLORS: Record<string, string> = { home: '#10b981', away: '#a855f7' }
const TEAM_BRIGHT: Record<string, string> = { home: '#6ee7b7', away: '#d8b4fe' }
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/* ------------------------------------------------------------------ */
/* Shared icons & primitives                                           */
/* ------------------------------------------------------------------ */

function ArrowGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block' }}>
      <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function InfoGlyph({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 7.2v4M8 4.9v.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function SectionHead({ title, meta }: { title: string; meta?: React.ReactNode }) {
  return (
    <header className="tw-section-head">
      <h3 className="tw-section-title">{title}</h3>
      {meta ? <span className="tw-section-meta">{meta}</span> : null}
    </header>
  )
}

/* ------------------------------------------------------------------ */
/* 1. TacticalSummary — the answer in words                            */
/* ------------------------------------------------------------------ */

const TacticalSummary = defineComponent({
  name: 'TacticalSummary',
  description: 'Editorial answer at the top of the workspace: a direct headline, 2-3 grounded sentences, an optional eyebrow and an optional one-click follow-up question. Use it first in every composition.',
  props: z.object({
    headline: z.string().describe('Direct answer to the coach question in one sentence'),
    body: z.string().describe('2-3 sentence tactical explanation grounded only in the fact sheet and selected evidence'),
    eyebrow: z.string().optional().describe('Short label such as Diagnosis or Comparison'),
    followUpLabel: z.string().optional().describe('Short label for the one-click follow-up question'),
    followUpAction: action().optional().describe('Use @ToAssistant("follow-up question") for the next investigation'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const triggerAction = useTriggerAction()
    const streaming = useIsStreaming()
    const followUpLabel = props.followUpLabel
    const followUpAction = props.followUpAction
    return (
      <section className="tw-section tw-summary">
        <div className="tw-eyebrow">
          <span className="tw-eyebrow-dot" />
          <span>{props.eyebrow || L(locale, 'Tactical reading', 'Lectura táctica')}</span>
        </div>
        <h2 className="tw-headline">{props.headline}</h2>
        <p className="tw-summary-body">{props.body}</p>
        {followUpLabel && followUpAction ? (
          <button
            type="button"
            className="tw-followup"
            disabled={streaming}
            onClick={() => {
              if (!streaming) triggerAction(followUpLabel, undefined, followUpAction as never)
            }}
          >
            <span>{followUpLabel}</span>
            <ArrowGlyph size={14} />
          </button>
        ) : null}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 2. TacticalPitch — interactive space-behind-right-back board        */
/* ------------------------------------------------------------------ */

const PW = 920
const PH = 580
const PPAD = 26
const PIW = PW - PPAD * 2
const PIH = PH - PPAD * 2
const KEY_IDS = ['a8', 'h2', 'h3', 'h6'] as const
const KEY_LABELS: Record<(typeof KEY_IDS)[number], { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' }> = {
  a8: { dx: 0, dy: -44, anchor: 'middle' },
  h2: { dx: 28, dy: 8, anchor: 'start' },
  h3: { dx: -30, dy: 8, anchor: 'end' },
  h6: { dx: 30, dy: 8, anchor: 'start' },
}
const KEY_SHORT: Record<(typeof KEY_IDS)[number], string> = { a8: 'Park', h2: 'Sato', h3: 'Voss', h6: 'Bianchi' }

function TacticalPitchSvg({
  title,
  emphasis,
  showZone,
  showArrows,
}: {
  title: string
  emphasis: 'space-behind-right-back' | 'general' | 'recorded-actions'
  showZone: boolean
  showArrows: boolean
}) {
  const ws = useWorkspace()
  const locale = ws.locale
  const t = ws.time
  const frame = ws.match.getFrame(t)
  const spaceMode = emphasis === 'space-behind-right-back'
  const recordedMode = emphasis === 'recorded-actions'
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const recordedMarkers = useMemo(() => {
    if (!recordedMode) return []
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.time
    return ws.data.events
      .filter((e) => e.actionLocation && eventTimeSeconds(e) >= from - 1e-6 && eventTimeSeconds(e) <= to + 1e-6)
      .map((e) => ({
        id: e.id,
        team: e.team,
        label: e.bas?.label ?? e.title,
        x: e.actionLocation!.x,
        y: e.actionLocation!.y,
        time: eventTimeSeconds(e),
      }))
  }, [recordedMode, ws.scope, ws.data.events, ws.time])
  const inspectedEventId = ws.inspectedMoment?.eventId ?? null

  const toX = (x: number) => PPAD + (clamp(x, 0, 100) / 100) * PIW
  const toY = (y: number) => PPAD + (clamp(y, 0, 100) / 100) * PIH
  const posOf = (id: string) => {
    const p = frame.players[id]
    if (p) return p
    const base = ws.match.getPlayer(id)
    return base ? { x: base.x, y: base.y } : { x: 50, y: 50 }
  }
  // Only the players active on the pitch at this timestamp (22, or fewer during a substitution);
  // the match roster includes all 41 players who appeared across both halves.
  const playerIds = Object.keys(frame.players)
  const selectedId = ws.selectedPlayerId

  /* Highlighted space: the area between Sato, Voss and Northbridge's own goal on the right flank. */
  const sato = posOf('h2')
  const voss = posOf('h3')
  const zone = {
    x1: clamp(sato.x - 22, 1.5, 94),
    x2: clamp(sato.x + 1, 8, 98),
    y1: clamp(Math.max(sato.y - 18, voss.y + 2, 56), 52, 94),
    y2: 99.5,
  }
  const zoneRect = {
    x: toX(zone.x1),
    y: toY(zone.y1),
    width: Math.max(8, toX(zone.x2) - toX(zone.x1)),
    height: Math.max(8, toY(zone.y2) - toY(zone.y1)),
  }
  const zoneLabel = L(locale, 'Space behind Sato', 'Espacio tras Sato')

  /* Movement arrows from tracked positions: previous position 6 s ago -> current position. */
  const arrows = spaceMode && showArrows
    ? KEY_IDS.map((id) => {
        const player = ws.match.getPlayer(id)
        if (!player) return null
        const now = posOf(id)
        const prev = ws.match.getPlayerPosition(id, Math.max(0, t - 6))
        const dist = pitchDistanceMeters(prev, now)
        if (dist < 1.2) return null
        const x1 = toX(prev.x)
        const y1 = toY(prev.y)
        const x2 = toX(now.x)
        const y2 = toY(now.y)
        const dx = x2 - x1
        const dy = y2 - y1
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        const endX = x2 - ux * 25
        const endY = y2 - uy * 25
        if (Math.hypot(endX - x1, endY - y1) < 6) return null
        return {
          id,
          player,
          color: player.team === 'away' ? '#c084fc' : '#34d399',
          marker: player.team === 'away' ? 'url(#twArrowAway)' : 'url(#twArrowHome)',
          width: player.team === 'away' ? 4.2 : 3.4,
          dashed: id === 'h3' || id === 'h6',
          x1,
          y1,
          x2: endX,
          y2: endY,
          dist,
        }
      }).filter((a): a is NonNullable<typeof a> => Boolean(a))
    : []

  const ballNow = frame.ball
  const ballPrev = ws.match.getFrame(Math.max(0, t - 2)).ball
  const ballDist = pitchDistanceMeters(ballPrev, ballNow)
  const showBallArrow = spaceMode && showArrows && ballDist > 2.2
  const ballX1 = toX(ballPrev.x)
  const ballY1 = toY(ballPrev.y)
  const ballX2raw = toX(ballNow.x)
  const ballY2raw = toY(ballNow.y)
  const ballDx = ballX2raw - ballX1
  const ballDy = ballY2raw - ballY1
  const ballLen = Math.hypot(ballDx, ballDy) || 1
  const ballX2 = ballX2raw - (ballDx / ballLen) * 13
  const ballY2 = ballY2raw - (ballDy / ballLen) * 13

  const hovered = hoveredId ? ws.match.getPlayer(hoveredId) : null
  const hoveredPos = hovered ? posOf(hovered.id) : null
  const labelWidth = (text: string) => text.length * 8.2 + 22

  return (
    <div className="tw-pitch-wrap">
      <svg
        viewBox={`0 0 ${PW} ${PH}`}
        role="img"
        aria-label={L(locale, `Tactical pitch at ${formatClock(t)}: ${title}`, `Campo táctico en ${formatClock(t)}: ${title}`)}
        className="tw-pitch-svg"
      >
        <defs>
          <linearGradient id="twGrass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1b5235" />
            <stop offset="100%" stopColor="#174530" />
          </linearGradient>
          <pattern id="twMow" width="110" height={PH} patternUnits="userSpaceOnUse">
            <rect width="55" height={PH} fill="rgba(255,255,255,0.022)" />
            <rect x="55" width="55" height={PH} fill="rgba(0,0,0,0.03)" />
          </pattern>
          <pattern id="twSpaceHatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
            <line x1="0" y1="0" x2="0" y2="12" stroke="rgba(251,191,36,0.34)" strokeWidth="2.2" />
          </pattern>
          <marker id="twArrowAway" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill="#c084fc" />
          </marker>
          <marker id="twArrowHome" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill="#34d399" />
          </marker>
          <marker id="twArrowBall" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill="#f8fafc" />
          </marker>
          <filter id="twSoftBlur" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
        </defs>

        <rect x="0" y="0" width={PW} height={PH} fill="url(#twGrass)" />
        <rect x="0" y="0" width={PW} height={PH} fill="url(#twMow)" />

        {/* Pitch markings (Northbridge defend the left goal, attack to the right) */}
        <g stroke="rgba(232,246,238,0.44)" strokeWidth="1.8" fill="none">
          <rect x={PPAD} y={PPAD} width={PIW} height={PIH} />
          <line x1={PPAD + PIW / 2} y1={PPAD} x2={PPAD + PIW / 2} y2={PPAD + PIH} />
          <circle cx={PPAD + PIW / 2} cy={PPAD + PIH / 2} r={(9.15 / 68) * PIH} />
          <circle cx={PPAD + PIW / 2} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
          <rect x={PPAD} y={PPAD + PIH / 2 - (20.16 / 68) * PIH} width={(16.5 / 105) * PIW} height={(40.32 / 68) * PIH} />
          <rect x={PPAD} y={PPAD + PIH / 2 - (9.16 / 68) * PIH} width={(5.5 / 105) * PIW} height={(18.32 / 68) * PIH} />
          <circle cx={PPAD + (11 / 105) * PIW} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
          <path d={`M ${PPAD + (16.5 / 105) * PIW} ${PPAD + PIH / 2 - (9.15 / 68) * PIH * 0.86} A ${(9.15 / 68) * PIH} ${(9.15 / 68) * PIH} 0 0 1 ${PPAD + (16.5 / 105) * PIW} ${PPAD + PIH / 2 + (9.15 / 68) * PIH * 0.86}`} />
          <rect x={PPAD + PIW - (16.5 / 105) * PIW} y={PPAD + PIH / 2 - (20.16 / 68) * PIH} width={(16.5 / 105) * PIW} height={(40.32 / 68) * PIH} />
          <rect x={PPAD + PIW - (5.5 / 105) * PIW} y={PPAD + PIH / 2 - (9.16 / 68) * PIH} width={(5.5 / 105) * PIW} height={(18.32 / 68) * PIH} />
          <circle cx={PPAD + PIW - (11 / 105) * PIW} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
          <path d={`M ${PPAD + PIW - (16.5 / 105) * PIW} ${PPAD + PIH / 2 - (9.15 / 68) * PIH * 0.86} A ${(9.15 / 68) * PIH} ${(9.15 / 68) * PIH} 0 0 0 ${PPAD + PIW - (16.5 / 105) * PIW} ${PPAD + PIH / 2 + (9.15 / 68) * PIH * 0.86}`} />
          <path d={`M ${PPAD} ${PPAD + 20} A 20 20 0 0 0 ${PPAD + 20} ${PPAD}`} />
          <path d={`M ${PPAD + PIW - 20} ${PPAD} A 20 20 0 0 0 ${PPAD + PIW} ${PPAD + 20}`} />
          <path d={`M ${PPAD} ${PPAD + PIH - 20} A 20 20 0 0 1 ${PPAD + 20} ${PPAD + PIH}`} />
          <path d={`M ${PPAD + PIW - 20} ${PPAD + PIH} A 20 20 0 0 1 ${PPAD + PIW} ${PPAD + PIH - 20}`} />
        </g>
        <g stroke="rgba(241,250,244,0.6)" strokeWidth="2" fill="rgba(8,20,14,0.35)">
          <rect x={PPAD - 11} y={PPAD + PIH / 2 - 38} width="11" height="76" />
          <rect x={PPAD + PIW} y={PPAD + PIH / 2 - 38} width="11" height="76" />
        </g>

        {/* Highlighted space behind the right-back */}
        {spaceMode && showZone ? (
          <g style={{ pointerEvents: 'none' }}>
            <rect x={zoneRect.x} y={zoneRect.y} width={zoneRect.width} height={zoneRect.height} rx="12" fill="rgba(251,191,36,0.09)" />
            <rect x={zoneRect.x} y={zoneRect.y} width={zoneRect.width} height={zoneRect.height} rx="12" fill="url(#twSpaceHatch)" />
            <rect x={zoneRect.x} y={zoneRect.y} width={zoneRect.width} height={zoneRect.height} rx="12" fill="none" stroke="rgba(251,191,36,0.85)" strokeWidth="1.8" strokeDasharray="8 6" />
            <g transform={`translate(${clamp(zoneRect.x + 12, PPAD + 6, PW - PPAD - labelWidth(zoneLabel) - 8)}, ${clamp(zoneRect.y + zoneRect.height - 42, PPAD + 6, PH - PPAD - 36)})`}>
              <rect width={labelWidth(zoneLabel)} height="28" rx="6" fill="rgba(8,14,18,0.9)" stroke="rgba(251,191,36,0.6)" strokeWidth="1.2" />
              <text x={labelWidth(zoneLabel) / 2} y="19" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fde68a" fontFamily="DM Sans, sans-serif" letterSpacing="0.2">
                {zoneLabel}
              </text>
            </g>
          </g>
        ) : null}

        {/* Ball path into the space */}
        {showBallArrow ? (
          <g style={{ pointerEvents: 'none' }}>
            <line x1={ballX1} y1={ballY1} x2={ballX2} y2={ballY2} stroke="#f8fafc" strokeWidth="3.2" strokeDasharray="9 6" strokeLinecap="round" opacity="0.92" markerEnd="url(#twArrowBall)" />
            <circle cx={ballX1} cy={ballY1} r="4.4" fill="#0b1510" stroke="#f8fafc" strokeWidth="1.8" />
          </g>
        ) : null}

        {/* Grounded movement arrows */}
        {arrows.map((a) => (
          <g key={`arrow-${a.id}`} style={{ pointerEvents: 'none' }} opacity={selectedId && selectedId !== a.id && spaceMode ? 0.5 : 1}>
            <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} stroke={a.color} strokeWidth={a.width} strokeDasharray={a.dashed ? '8 6' : undefined} strokeLinecap="round" markerEnd={a.marker} />
            <circle cx={a.x1} cy={a.y1} r="4.4" fill="rgba(8,14,18,0.92)" stroke={a.color} strokeWidth="1.8" />
          </g>
        ))}

        {/* Recorded BAS action locations: linked player positions at event frames, never fabricated ball positions */}
        {recordedMode ? (
          <g className="tw-recorded-action-markers">
            {recordedMarkers.map((marker) => {
              const active = inspectedEventId === marker.id
              const color = marker.team === 'home' ? '#34d399' : '#c084fc'
              return (
                <g
                  key={`rec-${marker.id}`}
                  transform={`translate(${toX(marker.x)},${toY(marker.y)})`}
                  className="tw-action-dot"
                  role="button"
                  tabIndex={active ? 0 : -1}
                  aria-label={`${marker.label} at ${formatClock(marker.time)} · recorded player location`}
                  onClick={(e) => { e.stopPropagation(); ws.seekEvent(marker.id) }}
                >
                  <title>{`${formatClock(marker.time)} · ${marker.label} · recorded player location (${ws.data[marker.team].short})`}</title>
                  {active ? <circle r="10" fill="none" stroke="#f8fafc" strokeWidth="2.2" /> : null}
                  <circle r={active ? 5.2 : 2.8} fill={color} fillOpacity={active ? 1 : 0.62} stroke="rgba(7,13,17,0.72)" strokeWidth="0.8" />
                </g>
              )
            })}
          </g>
        ) : null}

        {/* Players */}
        {playerIds.map((id) => {
          const player = ws.match.getPlayer(id)
          const framePos = frame.players[id]
          if (!player || !framePos) return null
          const pos = framePos
          const cx = toX(pos.x)
          const cy = toY(pos.y)
          const isSelected = selectedId === id
          const isKey = (KEY_IDS as readonly string[]).includes(id)
          const isCarrier = Math.hypot(pos.x - ballNow.x, pos.y - ballNow.y) < 2.6
          const dimmed = spaceMode ? (!isKey && !isSelected && !isCarrier ? 0.42 : 1) : 1
          const r = isKey || isSelected ? 20 : 17
          const fill = TEAM_COLORS[player.team]
          const stroke = TEAM_BRIGHT[player.team]
          return (
            <g
              key={id}
              className={`tw-pitch-player ${isSelected ? 'is-selected' : ''}`}
              transform={`translate(${cx},${cy})`}
              role="button"
              tabIndex={0}
              aria-label={`${player.name}, number ${player.number}, ${roleLabel(locale, player.role)}, ${ws.data[player.team].name}`}
              aria-pressed={isSelected}
              opacity={dimmed}
              onClick={(e) => {
                e.stopPropagation()
                ws.setSelectedPlayer(id)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  ws.setSelectedPlayer(id)
                }
              }}
              onMouseEnter={() => setHoveredId(id)}
              onMouseLeave={() => setHoveredId((cur) => (cur === id ? null : cur))}
              onFocus={() => setHoveredId(id)}
              onBlur={() => setHoveredId((cur) => (cur === id ? null : cur))}
            >
              {isSelected ? <circle r={r + 8} fill="none" stroke="#38bdf8" strokeWidth="3" opacity="0.95" /> : null}
              {isCarrier && !isSelected ? <circle r={r + 6} fill="none" stroke="rgba(248,250,252,0.82)" strokeWidth="2" strokeDasharray="4 4" /> : null}
              <circle className="tw-pitch-ring" r={r} fill={fill} stroke={isSelected ? '#f8fafc' : stroke} strokeWidth={isSelected ? 2.8 : 2.2} />
              <circle r={r - 5} fill="rgba(255,255,255,0.08)" />
              <text y="5.5" textAnchor="middle" fontSize="15.5" fontWeight="800" fill="#ffffff" fontFamily="DM Sans, sans-serif" style={{ pointerEvents: 'none', userSelect: 'none' }}>
                {player.number}
              </text>
              {spaceMode && (isKey || isSelected) ? (() => {
                const cfg = KEY_LABELS[id as (typeof KEY_IDS)[number]] ?? { dx: 0, dy: -28, anchor: 'middle' as const }
                const label = isKey ? KEY_SHORT[id as (typeof KEY_IDS)[number]] : player.name.split(' ').slice(-1)[0]
                const w = labelWidth(label)
                const tx = cx + cfg.dx
                const ty = cy + cfg.dy
                let rectX = cfg.anchor === 'middle' ? tx - w / 2 : cfg.anchor === 'start' ? tx - 6 : tx - w + 6
                rectX = clamp(rectX, PPAD + 4, PW - PPAD - w - 4)
                const rectY = clamp(ty - 21, PPAD + 4, PH - PPAD - 32)
                return (
                  <g style={{ pointerEvents: 'none' }}>
                    <rect x={rectX} y={rectY} width={w} height="28" rx="6" fill="rgba(7,13,17,0.92)" stroke={isSelected ? 'rgba(56,189,248,0.85)' : player.team === 'away' ? 'rgba(192,132,252,0.6)' : 'rgba(52,211,153,0.6)'} strokeWidth="1.2" />
                    <text x={rectX + w / 2} y={rectY + 19} textAnchor="middle" fontSize="15" fontWeight="700" fill="#f1f5f9" fontFamily="DM Sans, sans-serif">
                      {label}
                    </text>
                  </g>
                )
              })() : null}
            </g>
          )
        })}

        {/* Ball */}
        <g transform={`translate(${toX(ballNow.x)},${toY(ballNow.y)})`} opacity={frame.ballOpacity} style={{ pointerEvents: 'none' }}>
          <circle r="11.5" fill="rgba(0,0,0,0.32)" cy="2" />
          <circle r="8" fill="#f8fafc" stroke="#0f2a1d" strokeWidth="2" />
          <circle r="2.3" fill="#1b2b33" />
        </g>

        {/* Hover tooltip */}
        {hovered && hoveredPos ? (() => {
          const w = 270
          const h = 78
          const x = clamp(toX(hoveredPos.x) + 20, PPAD + 4, PW - PPAD - w - 4)
          const y = clamp(toY(hoveredPos.y) - h - 16, PPAD + 4, PH - PPAD - h - 4)
          return (
            <g transform={`translate(${x},${y})`} style={{ pointerEvents: 'none' }}>
              <rect width={w} height={h} rx="10" fill="rgba(8,14,18,0.96)" stroke="rgba(148,163,184,0.4)" strokeWidth="1.2" />
              <text x="16" y="30" fontSize="19" fontWeight="700" fill="#f1f5f9" fontFamily="DM Sans, sans-serif">{hovered.name}</text>
              <text x="16" y="54" fontSize="15" fill="#9fb0bf" fontFamily="DM Sans, sans-serif">#{hovered.number} · {roleLabel(locale, hovered.role)} · {ws.data[hovered.team].short}</text>
            </g>
          )
        })() : null}
      </svg>
    </div>
  )
}

const TacticalPitch = defineComponent({
  name: 'TacticalPitch',
  description: 'Main interactive tactical pitch. Shows every recorded tracked player and the ball at the analysis scope cutoff. Modes: "general" shows tracking positions for spatial-occupation investigations; "recorded-actions" overlays the recorded linked player locations of BAS ball-action events inside the analysis scope (never fabricated ball positions or pass endpoints); "space-behind-right-back" is the legacy defensive-space mode. Rendered from the dataset without calling the model again; players and action marks are clickable.',
  props: z.object({
    title: z.string().describe('Short title for the pitch section'),
    emphasis: z.enum(['general', 'recorded-actions', 'space-behind-right-back']).optional().describe('Use "general" for spatial occupation and "recorded-actions" for recorded BAS ball actions; "space-behind-right-back" is legacy'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const emphasis = props.emphasis ?? 'general'
    const spaceMode = emphasis === 'space-behind-right-back'
    const recordedMode = emphasis === 'recorded-actions'
    const [showZone, setShowZone] = useState(spaceMode)
    const [showArrows, setShowArrows] = useState(spaceMode)

    const selectedPlayer = ws.selectedPlayerId ? ws.match.getPlayer(ws.selectedPlayerId) : null
    const selectedInfo = useMemo(() => {
      if (!selectedPlayer) return null
      const frame = ws.match.getFrame(ws.time)
      const pos = frame.players[selectedPlayer.id] ?? { x: selectedPlayer.x, y: selectedPlayer.y }
      const prev = ws.match.getPlayerPosition(selectedPlayer.id, Math.max(0, ws.time - 6))
      return {
        distanceToBall: pitchDistanceMeters(pos, frame.ball),
        run6: pitchDistanceMeters(pos, prev),
      }
    }, [selectedPlayer, ws])

    const legendItems = spaceMode
      ? [
          { kind: 'zone', label: L(locale, 'Space behind Sato', 'Espacio tras Sato') },
          { kind: 'away', label: L(locale, 'Park run', 'Carrera de Park') },
          { kind: 'home', label: L(locale, 'Recovery / cover', 'Recuperación / cobertura') },
          { kind: 'ball', label: L(locale, 'Ball into space', 'Balón al espacio') },
        ]
      : []

    return (
      <section className="tw-section tw-panel tw-pitch">
        <SectionHead title={props.title} meta={L(locale, `Clock ${formatClock(ws.time)}`, `Reloj ${formatClock(ws.time)}`)} />
        <TacticalPitchSvg title={props.title} emphasis={emphasis} showZone={spaceMode && showZone} showArrows={spaceMode && showArrows} />
        {spaceMode ? (
          <div className="tw-pitch-bar">
            <div className="tw-pitch-legend" aria-label={L(locale, 'Pitch legend', 'Leyenda del campo')}>
              {legendItems.map((item) => (
                <span key={item.kind} className={`tw-legend-item tw-legend-${item.kind}`}>
                  <span className="tw-legend-mark" aria-hidden="true" />
                  {item.label}
                </span>
              ))}
            </div>
            <div className="tw-pitch-toggles">
              <button type="button" className={`tw-toggle ${showZone ? 'is-on' : ''}`} aria-pressed={showZone} onClick={() => setShowZone((v) => !v)}>
                {L(locale, 'Space', 'Espacio')}
              </button>
              <button type="button" className={`tw-toggle ${showArrows ? 'is-on' : ''}`} aria-pressed={showArrows} onClick={() => setShowArrows((v) => !v)}>
                {L(locale, 'Movement', 'Movimientos')}
              </button>
            </div>
          </div>
        ) : null}
        <div className="tw-pitch-foot">
          {selectedPlayer && selectedInfo ? (
            <p className="tw-selected-player">
              <span className="tw-player-dot" style={{ background: TEAM_COLORS[selectedPlayer.team] }} />
              <strong>#{selectedPlayer.number} {selectedPlayer.name}</strong>
              <span>{roleLabel(locale, selectedPlayer.role)} · {ws.data[selectedPlayer.team].name}</span>
              <span className="tw-selected-stat">{selectedInfo.distanceToBall.toFixed(1)} m {L(locale, 'from ball', 'del balón')}</span>
              <span className="tw-selected-stat">{selectedInfo.run6.toFixed(1)} m {L(locale, 'in last 6 s', 'en los últimos 6 s')}</span>
            </p>
          ) : (
            <p className="tw-hint">{L(locale, 'Click any player to inspect their live distance to the ball and recent run.', 'Haz clic en cualquier jugador para ver su distancia al balón y su recorrido reciente.')}</p>
          )}
        </div>
        {recordedMode ? (
          <p className="tw-note">
            <InfoGlyph />
            <span>
              {L(
                locale,
                'Marks show the recorded location of the player at each recorded ball action inside this analysis period. They are not ball positions, pass recipients or pass endpoints.',
                'Las marcas muestran la ubicación registrada del jugador en cada acción de balón dentro de este periodo de análisis. No son posiciones del balón, receptores de pase ni destinos de pase.',
              )}
            </span>
          </p>
        ) : null}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 3. MovementOverlay — grounded movement ledger                       */
/* ------------------------------------------------------------------ */

interface MovementCopy {
  verb: string
  detail: string
}

function describeMovement(player: Player, data: { dxMetres: number; dyMetres: number; distanceMetres: number }, locale: Locale): MovementCopy {
  const attackingLeft = player.team === 'away'
  const towardGoal = attackingLeft ? data.dxMetres < -0.5 : data.dxMetres > 0.5
  if (player.team === 'away') {
    if (player.id === 'a8' && towardGoal) {
      return {
        verb: L(locale, 'Run into space', 'Desmarque al espacio'),
        detail: L(locale, 'Attacks the space behind Sato towards goal.', 'Ataca el espacio a la espalda de Sato hacia portería.'),
      }
    }
    return {
      verb: towardGoal ? L(locale, 'Drives towards goal', 'Ataca hacia portería') : L(locale, 'Drops into the channel', 'Cae al carril'),
      detail: towardGoal ? L(locale, 'Runs at the back line.', 'Ataca a la línea defensiva.') : L(locale, 'Offers a passing option in the right channel.', 'Ofrece una opción de pase en el carril derecho.'),
    }
  }
  if (player.id === 'h2') {
    if (data.distanceMetres < 3) {
      return {
        verb: L(locale, 'Tracks the runner', 'Sigue al atacante'),
        detail: L(locale, 'Stays touch-tight in the channel as Park attacks the space.', 'Se mantiene pegado al atacante en el carril mientras Park ataca el espacio.'),
      }
    }
    return {
      verb: data.dxMetres < -0.5 ? L(locale, 'Recovery run', 'Carrera de recuperación') : L(locale, 'Steps up', 'Sale al paso'),
      detail: data.dxMetres < -0.5
        ? L(locale, 'Backpedals towards his own goal to track the runner.', 'Retrocede hacia su portería para seguir al atacante.')
        : L(locale, 'Pushes forward to close the gap.', 'Avanza para cerrar el espacio.'),
    }
  }
  if (player.position === 'DF') {
    return {
      verb: L(locale, 'Cover shift', 'Basculación de cobertura'),
      detail: L(locale, 'Slides across to protect the centre behind the full-back.', 'Bascula para proteger el centro a la espalda del lateral.'),
    }
  }
  if (player.position === 'MF') {
    return {
      verb: L(locale, 'Midfield cover', 'Cobertura del mediocentro'),
      detail: L(locale, 'Adjusts across to screen the channel in front of the back line.', 'Se ajusta para proteger el carril delante de la línea defensiva.'),
    }
  }
  return {
    verb: L(locale, 'Forward run', 'Carrera ofensiva'),
    detail: L(locale, 'Moves to offer a forward option.', 'Se mueve para ofrecer una opción de ataque.'),
  }
}

const MovementOverlay = defineComponent({
  name: 'MovementOverlay',
  description: 'Compact ledger of the off-ball movements drawn on TacticalPitch, computed from tracked positions over the last 6 seconds (distance in metres, direction arrow, role in the action). Rows are clickable and select that player on the pitch. Use it alongside TacticalPitch for the defensive-space investigation.',
  props: z.object({
    title: z.string().describe('Short title for the movement ledger'),
    playerIds: z.array(z.string()).describe('Player ids to explain, e.g. ["a8", "h2", "h3", "h6"]'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const rows = props.playerIds
      .slice(0, 6)
      .map((id) => {
        const player = ws.match.getPlayer(id)
        if (!player) return null
        const now = ws.match.getFrame(ws.time).players[id] ?? { x: player.x, y: player.y }
        const prev = ws.match.getPlayerPosition(id, Math.max(0, ws.time - 6))
        const dxMetres = (now.x - prev.x) * 1.05
        const dyMetres = (now.y - prev.y) * 0.68
        const dist = Math.hypot(dxMetres, dyMetres)
        const angleDeg = (Math.atan2(now.y - prev.y, now.x - prev.x) * 180) / Math.PI
        const copy = describeMovement(player, { dxMetres, dyMetres, distanceMetres: dist }, locale)
        return { id, player, dist, angleDeg, copy }
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row))

    return (
      <section className="tw-section tw-panel tw-movements">
        <SectionHead title={props.title} meta={L(locale, 'Tracked over 6 s', 'Tracking de 6 s')} />
        {rows.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No tracked players available for this overlay.', 'No hay jugadores con tracking para esta capa.')}</p>
        ) : (
          <div className="tw-move-list">
            {rows.map((row) => {
              const isSelected = ws.selectedPlayerId === row.id
              return (
                <button
                  key={row.id}
                  type="button"
                  className={`tw-move-row ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => ws.setSelectedPlayer(row.id)}
                >
                  <span className="tw-move-arrow" style={{ color: TEAM_BRIGHT[row.player.team] }}>
                    <span style={{ transform: `rotate(${row.angleDeg}deg)` }}>
                      <ArrowGlyph size={14} />
                    </span>
                  </span>
                  <span className="tw-move-main">
                    <span className="tw-move-top">
                      <strong>{row.player.name}</strong>
                      <span className="tw-move-role">{roleLabel(locale, row.player.role)} · {ws.data[row.player.team].short}</span>
                    </span>
                    <span className="tw-move-desc"><b>{row.copy.verb}.</b> {row.copy.detail}</span>
                  </span>
                  <span className="tw-move-dist">{row.dist.toFixed(1)} m</span>
                </button>
              )
            })}
          </div>
        )}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 4. PlayerFocus — live player snapshot                               */
/* ------------------------------------------------------------------ */

const PlayerFocus = defineComponent({
  name: 'PlayerFocus',
  description: 'Compact live snapshot of one to three players involved in the action: distance to the ball, running distance over the last 6 seconds, passes and duels won, bound to the current replay clock. Clicking a player selects them on the pitch. Optional supporting component.',
  props: z.object({
    playerIds: z.array(z.string()).describe('One to three player ids, e.g. ["h2", "a8"]'),
    title: z.string().optional().describe('Optional section title'),
    wide: z.boolean().optional().describe('Set true to use the full row when there is no side-by-side partner (e.g. player-impact comparison)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const frame = ws.match.getFrame(ws.time)
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const players = props.playerIds
      .slice(0, 3)
      .map((id) => {
        const player = ws.match.getPlayer(id)
        if (!player) return null
        const metrics = ws.match.getPlayerMetrics(id, ws.time, scopeFrom)
        const pos = frame.players[id] ?? { x: player.x, y: player.y }
        const prev = ws.match.getPlayerPosition(id, Math.max(0, ws.time - 6))
        return {
          player,
          metrics,
          distanceToBall: pitchDistanceMeters(pos, frame.ball),
          run6: pitchDistanceMeters(pos, prev),
        }
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row))

    return (
      <section className={`tw-section tw-panel tw-player-focus ${props.wide ? 'tw-player-wide' : ''}`}>
        <SectionHead title={props.title || L(locale, 'Players in the action', 'Protagonistas de la acción')} />
        {players.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No valid players selected for this focus.', 'No hay jugadores válidos para este foco.')}</p>
        ) : (
          <div className={`tw-player-grid ${players.length > 1 ? 'is-multi' : ''}`}>
            {players.map(({ player, metrics, distanceToBall, run6 }) => {
              const isSelected = ws.selectedPlayerId === player.id
              return (
                <button
                  key={player.id}
                  type="button"
                  className={`tw-player-card ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => ws.setSelectedPlayer(player.id)}
                >
                  <span className="tw-player-head">
                    <span className="tw-shirt" style={{ background: TEAM_COLORS[player.team] }}>{player.number}</span>
                    <span className="tw-player-name">
                      <strong>{player.name}</strong>
                      <small>{roleLabel(locale, player.role)} · {ws.data[player.team].short}</small>
                    </span>
                  </span>
                  <span className="tw-player-stats">
                    <span><small>{L(locale, 'To ball', 'Al balón')}</small><b>{distanceToBall.toFixed(1)} m</b></span>
                    <span><small>{L(locale, 'Run · 6 s', 'Recorrido · 6 s')}</small><b>{run6.toFixed(1)} m</b></span>
                    <span><small>{L(locale, 'Passes', 'Pases')}</small><b>{metrics?.passes ?? 0}</b></span>
                    <span><small>{L(locale, 'Duels won', 'Duelos ganados')}</small><b>{metrics?.duelsWon ?? 0}</b></span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 5. EvidenceList — timestamped evidence with Inspect moment          */
/* ------------------------------------------------------------------ */

const EvidenceList = defineComponent({
  name: 'EvidenceList',
  description: 'Backend-selected evidence moments or recorded events (sp-…/pr-… moments or e… event ids) with timestamps and an Inspect moment action that opens the historical pitch at that exact second. Cite ONLY ids from factSheet.selectedEvidence / resolvedContext.relevantEvidenceIds. Use it as the final section of every investigation.',
  props: z.object({
    evidenceIds: z.array(z.string()).describe('Ids selected by the backend: evidence moments (sp-…, pr-…) or recorded events (e…)'),
    title: z.string().optional().describe('Short section title'),
    note: z.string().optional().describe('Optional one-line note grounded in the selected evidence scope'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const typeLabels: Record<string, { en: string; es: string }> = {
      goal: { en: 'Goal', es: 'Gol' },
      shot: { en: 'Shot', es: 'Tiro' },
      save: { en: 'Save', es: 'Parada' },
      recovery: { en: 'Recovery', es: 'Recuperación' },
      transition: { en: 'Transition', es: 'Transición' },
      tactical: { en: 'Pressing', es: 'Presión' },
      foul: { en: 'Foul', es: 'Falta' },
      corner: { en: 'Corner', es: 'Córner' },
      card: { en: 'Card', es: 'Tarjeta' },
      'free-kick': { en: 'Free kick', es: 'Falta' },
      sub: { en: 'Substitution', es: 'Cambio' },
      pass: { en: 'Pass', es: 'Pase' },
      drive: { en: 'Drive', es: 'Conducción' },
      'high-pass': { en: 'High pass', es: 'Pase alto' },
      cross: { en: 'Cross', es: 'Centro' },
      header: { en: 'Header', es: 'Cabezazo' },
      out: { en: 'Out', es: 'Fuera' },
      'throw-in': { en: 'Throw in', es: 'Saque de banda' },
      tackle: { en: 'Successful tackle', es: 'Entrada recuperada' },
      block: { en: 'Ball player block', es: 'Bloqueo' },
    }
    const eventKind = (id: string): string => {
      const event = ws.match.getEvent(id)
      if (!event) return L(locale, 'Event', 'Evento')
      const copy = typeLabels[event.type]
      return copy ? L(locale, copy.en, copy.es) : L(locale, 'Event', 'Evento')
    }
    const resolveMoment = (id: string): EvidenceMoment | null => {
      const stored = ws.match.getEvidenceMoment(id)
      if (stored) return stored
      if (!/^e\d+$/.test(id)) return null
      const event = ws.match.getEvent(id)
      if (!event) return null
      return {
        id: event.id,
        kind: 'event',
        timeSeconds: eventTimeSeconds(event),
        team: event.team,
        eventId: event.id,
        playerIds: event.playerId ? [event.playerId] : [],
        weight: 0,
      }
    }
    const seen = new Set<string>()
    const scope = ws.scope
    const moments = props.evidenceIds
      .map(resolveMoment)
      .filter((m): m is EvidenceMoment => {
        if (!m) return false
        if (seen.has(m.id)) return false
        if (scope && (m.timeSeconds < scope.fromSeconds - 1e-6 || m.timeSeconds > scope.toSeconds + 1e-6)) return false
        seen.add(m.id)
        return true
      })
      .sort((a, b) => a.timeSeconds - b.timeSeconds)

    const jump = (m: EvidenceMoment) => {
      ws.inspectMoment({
        timeSeconds: m.timeSeconds,
        evidenceId: m.id,
        eventId: m.eventId,
        playerIds: m.playerIds,
      })
      const firstPlayer = m.playerIds.find((id) => ws.match.getPlayer(id))
      if (firstPlayer) ws.setSelectedPlayer(firstPlayer)
    }

    return (
      <section className="tw-section tw-panel tw-evidence">
        <SectionHead
          title={props.title || L(locale, 'Evidence moments', 'Momentos de evidencia')}
          meta={moments.length > 0 ? `${moments.length} ${moments.length === 1 ? L(locale, 'moment', 'momento') : L(locale, 'moments', 'momentos')}` : undefined}
        />
        {moments.length === 0 ? (
          <p className="tw-empty">
            {L(locale, `No valid evidence moments are attached to this workspace.`, `Este workspace no tiene momentos de evidencia válidos.`)}
          </p>
        ) : (
          <div className="tw-evidence-list">
            {moments.map((m) => {
              const narrative = evidenceNarrative(m, ws.data, locale)
              const players = m.playerIds
                .map((id) => ws.match.getPlayer(id)?.name)
                .filter((name): name is string => Boolean(name))
              const active = ws.inspectedMoment?.evidenceId === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`tw-evidence-row ${active ? 'is-active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => jump(m)}
                  aria-label={`${L(locale, 'Inspect moment', 'Inspeccionar momento')} ${formatClock(m.timeSeconds)}: ${narrative.title}`}
                >
                  <span className="tw-evidence-time">
                    <b>{formatClock(m.timeSeconds)}</b>
                    <small>{m.eventId ? eventKind(m.eventId) : L(locale, 'Tracking', 'Tracking')}</small>
                  </span>
                  <span className="tw-evidence-copy">
                    <strong>{narrative.title}</strong>
                    <span>{narrative.detail}</span>
                    {players.length > 0 ? <small>{players.join(' · ')}</small> : null}
                  </span>
                  <span className="tw-evidence-cta">
                    {active ? L(locale, 'Inspecting', 'Inspeccionando') : L(locale, 'Inspect moment', 'Inspeccionar momento')}
                    <ArrowGlyph size={13} />
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {props.note ? (
          <p className="tw-note">
            <InfoGlyph />
            <span>{props.note}</span>
          </p>
        ) : null}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 6. PressingHeatmapComparison — same pitch, same scale, both halves  */
/* ------------------------------------------------------------------ */

const HW = 380
const HH = 236
const HPAD = 18
const HIW = HW - HPAD * 2
const HIH = HH - HPAD * 2

function pressureRamp(v: number): string {
  const stops: [number, [number, number, number]][] = [
    [0, [253, 230, 138]],
    [0.35, [251, 191, 36]],
    [0.68, [245, 158, 11]],
    [1, [234, 88, 12]],
  ]
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [t0, c0] = stops[i - 1]
      const [t1, c1] = stops[i]
      const k = (v - t0) / (t1 - t0)
      return `rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * k)},${Math.round(c0[1] + (c1[1] - c0[1]) * k)},${Math.round(c0[2] + (c1[2] - c0[2]) * k)})`
    }
  }
  return 'rgb(234,88,12)'
}

function HeatPitch({ blobs, ariaLabel, emptyLabel, showEmpty }: { blobs: PressureHeatBlob[]; ariaLabel: string; emptyLabel?: string; showEmpty?: boolean }) {
  const toX = (x: number) => HPAD + (x / 100) * HIW
  const toY = (y: number) => HPAD + (y / 100) * HIH
  const prefix = ariaLabel
  return (
    <svg viewBox={`0 0 ${HW} ${HH}`} role="img" aria-label={ariaLabel} className="tw-heat-svg">
      <defs>
        <linearGradient id="twHeatGrass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#153d2b" />
          <stop offset="100%" stopColor="#112f23" />
        </linearGradient>
        <filter id="twHeatBlur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="6.5" />
        </filter>
        <clipPath id="twHeatClip">
          <rect x={HPAD} y={HPAD} width={HIW} height={HIH} />
        </clipPath>
      </defs>
      <rect x="0" y="0" width={HW} height={HH} fill="url(#twHeatGrass)" />
      <g clipPath="url(#twHeatClip)">
        <g filter="url(#twHeatBlur)">
          {blobs.map((b, i) => (
            <ellipse
              key={`${prefix}-${i}`}
              cx={toX(b.x)}
              cy={toY(b.y)}
              rx={HIW * (0.032 + b.v * 0.032)}
              ry={HIH * (0.04 + b.v * 0.036)}
              fill={pressureRamp(Math.min(1, Math.pow(b.v, 0.85)))}
              opacity={0.1 + Math.min(0.78, Math.pow(b.v, 0.9) * 0.78)}
            />
          ))}
        </g>
      </g>
      <g stroke="rgba(232,246,238,0.42)" strokeWidth="1.4" fill="none">
        <rect x={HPAD} y={HPAD} width={HIW} height={HIH} />
        <line x1={HPAD + HIW / 2} y1={HPAD} x2={HPAD + HIW / 2} y2={HPAD + HIH} />
        <circle cx={HPAD + HIW / 2} cy={HPAD + HIH / 2} r={(9.15 / 68) * HIH} />
        <rect x={HPAD} y={HPAD + HIH / 2 - (20.16 / 68) * HIH} width={(16.5 / 105) * HIW} height={(40.32 / 68) * HIH} />
        <rect x={HPAD} y={HPAD + HIH / 2 - (9.16 / 68) * HIH} width={(5.5 / 105) * HIW} height={(18.32 / 68) * HIH} />
        <rect x={HPAD + HIW - (16.5 / 105) * HIW} y={HPAD + HIH / 2 - (20.16 / 68) * HIH} width={(16.5 / 105) * HIW} height={(40.32 / 68) * HIH} />
        <rect x={HPAD + HIW - (5.5 / 105) * HIW} y={HPAD + HIH / 2 - (9.16 / 68) * HIH} width={(5.5 / 105) * HIW} height={(18.32 / 68) * HIH} />
      </g>
      <g stroke="rgba(241,250,244,0.55)" strokeWidth="1.6" fill="rgba(8,20,14,0.35)">
        <rect x={HPAD - 7} y={HPAD + HIH / 2 - 20} width="7" height="40" />
        <rect x={HPAD + HIW} y={HPAD + HIH / 2 - 20} width="7" height="40" />
      </g>
      {showEmpty && emptyLabel ? (
        <g>
          <rect x={HPAD + 20} y={HPAD + HIH / 2 - 22} width={HIW - 40} height="44" rx="9" fill="rgba(7,13,17,0.82)" stroke="rgba(148,163,184,0.28)" strokeWidth="1.2" />
          <text x={HW / 2} y={HH / 2 + 5} textAnchor="middle" fontSize="14.5" fontWeight="600" fill="#dbe4ec" fontFamily="DM Sans, sans-serif">
            {emptyLabel}
          </text>
        </g>
      ) : null}
    </svg>
  )
}


/* ------------------------------------------------------------------ */
/* Single primary pressing visualization (Overview / Pressure Actions / Recoveries) */
/* ------------------------------------------------------------------ */

const PRW = 920
const PRH = 580
const PRPAD = 26
const PRIW = PRW - PRPAD * 2
const PRIH = PRH - PRPAD * 2

const prX = (x: number) => PRPAD + (clamp(x, 0, 100) / 100) * PRIW
const prY = (y: number) => PRPAD + (clamp(y, 0, 100) / 100) * PRIH

type PressingViewMode = 'overview' | 'actions' | 'recoveries'

const PRESS_ACTION_COLOR: Record<string, string> = {
  recovery: '#34d399',
  tactical: '#fbbf24',
  transition: '#38bdf8',
}

const PRESS_ACTION_LABEL: Record<string, { en: string; es: string }> = {
  recovery: { en: 'Recovery', es: 'Recuperación' },
  tactical: { en: 'Pressing trigger', es: 'Activación de presión' },
  transition: { en: 'Transition', es: 'Transición' },
}

function PressingPitchFrame() {
  return (
    <>
      <defs>
        <linearGradient id="twPressGrass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b5235" />
          <stop offset="100%" stopColor="#174530" />
        </linearGradient>
        <pattern id="twPressMow" width="110" height={PRH} patternUnits="userSpaceOnUse">
          <rect width="55" height={PRH} fill="rgba(255,255,255,0.022)" />
          <rect x="55" width="55" height={PRH} fill="rgba(0,0,0,0.03)" />
        </pattern>
        <filter id="twPressHeatBlur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="15" />
        </filter>
        <clipPath id="twPressClip">
          <rect x={PRPAD} y={PRPAD} width={PRIW} height={PRIH} />
        </clipPath>
      </defs>
      <rect x="0" y="0" width={PRW} height={PRH} fill="url(#twPressGrass)" />
      <rect x="0" y="0" width={PRW} height={PRH} fill="url(#twPressMow)" />
      <g stroke="rgba(232,246,238,0.42)" strokeWidth="1.8" fill="none">
        <rect x={PRPAD} y={PRPAD} width={PRIW} height={PRIH} />
        <line x1={PRPAD + PRIW / 2} y1={PRPAD} x2={PRPAD + PRIW / 2} y2={PRPAD + PRIH} />
        <circle cx={PRPAD + PRIW / 2} cy={PRPAD + PRIH / 2} r={(9.15 / 68) * PRIH} />
        <circle cx={PRPAD + PRIW / 2} cy={PRPAD + PRIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
        <rect x={PRPAD} y={PRPAD + PRIH / 2 - (20.16 / 68) * PRIH} width={(16.5 / 105) * PRIW} height={(40.32 / 68) * PRIH} />
        <rect x={PRPAD} y={PRPAD + PRIH / 2 - (9.16 / 68) * PRIH} width={(5.5 / 105) * PRIW} height={(18.32 / 68) * PRIH} />
        <circle cx={PRPAD + (11 / 105) * PRIW} cy={PRPAD + PRIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
        <rect x={PRPAD + PRIW - (16.5 / 105) * PRIW} y={PRPAD + PRIH / 2 - (20.16 / 68) * PRIH} width={(16.5 / 105) * PRIW} height={(40.32 / 68) * PRIH} />
        <rect x={PRPAD + PRIW - (5.5 / 105) * PRIW} y={PRPAD + PRIH / 2 - (9.16 / 68) * PRIH} width={(5.5 / 105) * PRIW} height={(18.32 / 68) * PRIH} />
        <circle cx={PRPAD + PRIW - (11 / 105) * PRIW} cy={PRPAD + PRIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
      </g>
      <g stroke="rgba(241,250,244,0.6)" strokeWidth="2" fill="rgba(8,14,18,0.35)">
        <rect x={PRPAD - 11} y={PRPAD + PRIH / 2 - 38} width="11" height="76" />
        <rect x={PRPAD + PRIW} y={PRPAD + PRIH / 2 - 38} width="11" height="76" />
      </g>
    </>
  )
}

function PressingPrimaryPitch({
  view,
  analytics,
  locale,
  onInspectEvent,
  onInspectTime,
}: {
  view: PressingViewMode
  analytics: PressingWindowAnalytics
  locale: Locale
  onInspectEvent: (eventId: string) => void
  onInspectTime: (seconds: number) => void
}) {
  const teamName = analytics.team === 'home' ? 'Northbridge FC' : 'Riverside United'
  const teamCode = analytics.team === 'home' ? 'NFC' : 'RSU'
  const range = `${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}`
  const emptyOverview = analytics.samples === 0 || analytics.heat.length === 0
  const emptyActions = analytics.actions.length === 0
  const emptyRecoveries = analytics.recoveries.length === 0

  const emptyMessage =
    view === 'overview'
      ? L(locale, `No validated pressing samples in ${range}`, `Sin muestras de presión validadas en ${range}`)
      : view === 'actions'
        ? L(locale, `No recorded pressure actions in ${range}`, `Sin acciones de presión registradas en ${range}`)
        : L(locale, `No recoveries recorded in ${range}`, `Sin recuperaciones registradas en ${range}`)
  const showEmpty = view === 'overview' ? emptyOverview : view === 'actions' ? emptyActions : emptyRecoveries

  const aria = view === 'overview'
    ? L(locale, `${teamName} pressing heatmap inside ${range}`, `Mapa de calor de presión de ${teamName} en ${range}`)
    : view === 'actions'
      ? L(locale, `${teamName} pressure actions inside ${range}`, `Acciones de presión de ${teamName} en ${range}`)
      : L(locale, `${teamName} recovery locations inside ${range}`, `Ubicaciones de recuperaciones de ${teamName} en ${range}`)

  return (
    <svg viewBox={`0 0 ${PRW} ${PRH}`} role="img" aria-label={aria} className="tw-pitch-svg tw-pressing-pitch">
      <PressingPitchFrame />
      {view === 'overview' && !emptyOverview ? (
        <g clipPath="url(#twPressClip)" style={{ pointerEvents: 'none' }}>
          <g filter="url(#twPressHeatBlur)" opacity="0.94">
            {analytics.heat.map((blob, i) => (
              <ellipse
                key={`press-heat-${i}`}
                cx={prX(blob.x)}
                cy={prY(blob.y)}
                rx={PRIW * (0.022 + blob.v * 0.026)}
                ry={PRIH * (0.03 + blob.v * 0.03)}
                fill={pressureRamp(Math.min(1, Math.pow(blob.v, 0.85)))}
                opacity={0.1 + Math.min(0.76, Math.pow(blob.v, 0.9) * 0.76)}
              />
            ))}
          </g>
        </g>
      ) : null}

      {view === 'actions' && !emptyActions
        ? analytics.actions.map((action) => {
            const cx = prX(action.x)
            const cy = prY(action.y)
            const color = PRESS_ACTION_COLOR[action.type] ?? '#fbbf24'
            const typeLabel = PRESS_ACTION_LABEL[action.type] ?? { en: 'Pressure action', es: 'Acción de presión' }
            const timeLabel = formatClock(action.timeSeconds)
            const label = locale === 'es'
              ? `${typeLabel.es} · ${action.playerName} · ${timeLabel} · inspeccionar momento`
              : `${typeLabel.en} · ${action.playerName} · ${timeLabel} · inspect moment`
            return (
              <g
                key={action.eventId}
                className="tw-press-action-marker"
                transform={`translate(${cx},${cy})`}
                role="button"
                tabIndex={0}
                aria-label={label}
                onClick={(e) => { e.stopPropagation(); onInspectEvent(action.eventId) }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    e.stopPropagation()
                    onInspectEvent(action.eventId)
                  }
                }}
              >
                <circle r="21" fill="rgba(7,13,17,0.78)" stroke={color} strokeWidth="2.6" />
                <circle r="6" fill={color} />
                <text y="-29" textAnchor="middle" fontSize="15" fontWeight="800" fill="#f8fafc" fontFamily="DM Sans, sans-serif" stroke="rgba(7,13,17,0.9)" strokeWidth="4" paintOrder="stroke" style={{ pointerEvents: 'none' }}>
                  {timeLabel}
                </text>
                {action.playerId ? (
                  <text y="37" textAnchor="middle" fontSize="15" fontWeight="700" fill={color} fontFamily="DM Sans, sans-serif" stroke="rgba(7,13,17,0.9)" strokeWidth="4" paintOrder="stroke" style={{ pointerEvents: 'none' }}>
                    {action.playerName}
                  </text>
                ) : null}
              </g>
            )
          })
        : null}

      {view === 'recoveries' && !emptyRecoveries
        ? analytics.recoveries.map((recovery, idx) => {
            const cx = prX(recovery.x)
            const cy = prY(recovery.y)
            const timeLabel = formatClock(recovery.timeSeconds)
            return (
              <g
                key={`${recovery.timeSeconds}-${idx}`}
                className="tw-press-recovery-dot"
                transform={`translate(${cx},${cy})`}
                aria-label={L(locale, `Recovery at ${timeLabel}`, `Recuperación en ${timeLabel}`)}
                onClick={(e) => { e.stopPropagation(); onInspectTime(recovery.timeSeconds) }}
              >
                <title>{L(locale, `${teamName} recovery · ${timeLabel}`, `Recuperación de ${teamName} · ${timeLabel}`)}</title>
                <circle r="10" fill="rgba(52,211,153,0.18)" />
                <circle r="5.5" fill="#34d399" stroke="#062d1c" strokeWidth="1.6" />
              </g>
            )
          })
        : null}

      {showEmpty ? (
        <g style={{ pointerEvents: 'none' }}>
          <rect x={PRPAD + 80} y={PRH / 2 - 32} width={PRIW - 160} height="64" rx="12" fill="rgba(7,13,17,0.86)" stroke="rgba(148,163,184,0.3)" strokeWidth="1.4" />
          <text x={PRW / 2} y={PRH / 2 + 6} textAnchor="middle" fontSize="19" fontWeight="600" fill="#dbe4ec" fontFamily="DM Sans, sans-serif">
            {emptyMessage}
          </text>
        </g>
      ) : null}

      <text x={PRPAD + 12} y={PRPAD + 26} fontSize="15" fontWeight="700" fill="rgba(226,242,232,0.72)" fontFamily="DM Sans, sans-serif" style={{ pointerEvents: 'none' }}>
        {teamName} · {teamCode} · {range}
      </text>
    </svg>
  )
}

function PressingAnalysisSection({ title, team }: { title: string; team: 'home' | 'away' }) {
  const ws = useWorkspace()
  const locale = ws.locale
  const scopeFrom = ws.scope?.fromSeconds ?? 0
  const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
  const analytics = useMemo(
    () => getPressingWindowAnalytics(ws.data, team, analysisClock, scopeFrom),
    [ws.data, team, analysisClock, scopeFrom],
  )
  const [view, setView] = useState<PressingViewMode>('overview')
  const teamName = ws.data[team].name
  const range = `${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}`
  const modes: { id: PressingViewMode; label: string }[] = [
    { id: 'overview', label: L(locale, 'Overview', 'Resumen') },
    { id: 'actions', label: L(locale, 'Pressure Actions', 'Acciones de presión') },
    { id: 'recoveries', label: L(locale, 'Recoveries', 'Recuperaciones') },
  ]
  const hasSamples = analytics.samples > 0
  const actionsEmpty = analytics.actions.length === 0
  const recoveriesEmpty = analytics.recoveries.length === 0

  return (
    <section className="tw-section tw-panel tw-pressing-analysis" data-view={view}>
      <SectionHead title={title} meta={`${range} · ${teamName}`} />
      <div
        className="tw-pressing-modes tw-segmented"
        role="group"
        aria-label={L(locale, 'Pressing visualization mode', 'Modo de visualización de presión')}
      >
        {modes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            className={`tw-toggle ${view === mode.id ? 'is-on' : ''}`}
            aria-pressed={view === mode.id}
            onClick={() => setView(mode.id)}
          >
            {mode.label}
          </button>
        ))}
      </div>

      <div className="tw-pressing-primary" data-view={view}>
        <div className="tw-pitch-wrap">
          <PressingPrimaryPitch
            view={view}
            analytics={analytics}
            locale={locale}
            onInspectEvent={(eventId) => ws.seekEvent(eventId)}
            onInspectTime={(seconds) => ws.seekTime(seconds)}
          />
        </div>
      </div>

      <div className="tw-pressing-summary">
        {view === 'overview' ? (
          <>
            <span>
              <small>{L(locale, 'High-press share', 'Presión en campo rival')}</small>
              <b>{hasSamples && analytics.highPressShare != null ? `${analytics.highPressShare}%` : '—'}</b>
            </span>
            <span>
              <small>{L(locale, 'Pressure spells / min', 'Presiones / min')}</small>
              <b>{hasSamples && analytics.pressureRate != null ? analytics.pressureRate.toFixed(1) : '—'}</b>
            </span>
            <span>
              <small>{L(locale, 'Avg. distance to ball', 'Distancia media al balón')}</small>
              <b>{hasSamples && analytics.ballDistance != null ? `${analytics.ballDistance.toFixed(1)} m` : '—'}</b>
            </span>
          </>
        ) : view === 'actions' ? (
          <span className="tw-pressing-detail">
            {actionsEmpty
              ? L(locale, `No recorded pressure actions in the analysis scope ${range}.`, `No hay acciones de presión registradas en el ámbito de análisis ${range}.`)
              : L(
                  locale,
                  `${analytics.actions.length} recorded pressure ${analytics.actions.length === 1 ? 'action' : 'actions'} inside ${range}. Click a marker to inspect that moment.`,
                  `${analytics.actions.length} ${analytics.actions.length === 1 ? 'acción de presión registrada' : 'acciones de presión registradas'} dentro de ${range}. Haz clic en un marcador para inspeccionar ese momento.`,
                )}
          </span>
        ) : (
          <span className="tw-pressing-detail">
            {recoveriesEmpty
              ? L(locale, `No recoveries recorded in the analysis scope ${range}.`, `No hay recuperaciones registradas en el ámbito de análisis ${range}.`)
              : L(
                  locale,
                  `${analytics.recoveries.length} tracked ${analytics.recoveries.length === 1 ? 'recovery' : 'recoveries'} inside ${range}. Click a point to inspect that moment.`,
                  `${analytics.recoveries.length} ${analytics.recoveries.length === 1 ? 'recuperación registrada' : 'recuperaciones registradas'} por tracking dentro de ${range}. Haz clic en un punto para inspeccionar ese momento.`,
                )}
          </span>
        )}
      </div>

      {view === 'overview' && analytics.heat.length > 0 ? (
        <div className="tw-heat-scale">
          <div className="tw-heat-scale-bar" aria-hidden="true" />
          <div className="tw-heat-scale-labels">
            <span>{L(locale, 'Lower pressure', 'Menos presión')}</span>
            <span className="tw-heat-scale-note">{L(locale, 'Pitch orientation: Northbridge attack to the right', 'Orientación: Northbridge ataca hacia la derecha')}</span>
            <span>{L(locale, 'Higher pressure', 'Más presión')}</span>
          </div>
        </div>
      ) : null}

      <p className="tw-note">
        <InfoGlyph />
        <span>
          {L(
            locale,
            `Showing only ${range} from the 5 Hz tracking feed and recorded event log. Switching modes replaces this primary visualization and never changes the analysis scope or substitutes full-match data.`,
            `Se muestra solo ${range} del tracking a 5 Hz y del registro de eventos. Cambiar de modo sustituye esta visualización principal y nunca cambia el ámbito de análisis ni usa datos del partido completo como sustituto.`,
          )}
        </span>
      </p>
    </section>
  )
}

function halfMeta(stats: HalfPressingStats, locale: Locale): string {
  if (stats.minutes <= 0) return L(locale, 'Not started', 'Sin comenzar')
  return `${Math.round(stats.minutes)} ${L(locale, 'min analysed', 'min analizados')}`
}

const PressingHeatmapComparison = defineComponent({
  name: 'PressingHeatmapComparison',
  description: 'Primary pressing visualization. With layout="analysis" (default for a specific period), it renders one pitch container with mutually exclusive Overview, Pressure Actions and Recoveries modes, all computed from the 5 Hz tracking feed and recorded events inside the exact analysis scope. With layout="comparison" (explicit half-vs-half comparison only), it renders two side-by-side pressing heatmaps for the first and second half with one shared colour scale and exact scope bounds.',
  props: z.object({
    title: z.string().describe('Short title for the heatmap section'),
    team: z.enum(['home', 'away']).optional().describe('Team whose pressing is shown; defaults to home (Northbridge FC)'),
    layout: z.enum(['comparison', 'analysis']).optional().describe('Use "analysis" for one period with Overview/Pressure Actions/Recoveries; use "comparison" only when the question explicitly compares both halves'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    if (props.layout === 'analysis') {
      return <PressingAnalysisSection title={props.title} team={team} />
    }
    // The comparison is a snapshot at the minute the investigation was generated, so the summary,
    // the heatmaps and the metric bars always describe the same match window.
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = getPressingAnalytics(ws.data, team, analysisClock, scopeFrom)
    const first = analytics.firstHalf
    const second = analytics.secondHalf
    const teamName = ws.data[team].name

    const halfBlock = (half: 'first' | 'second') => {
      const stats = half === 'first' ? first : second
      const blobs = half === 'first' ? analytics.heatmaps.first : analytics.heatmaps.second
      const started = stats.minutes > 0
      const label = half === 'first' ? L(locale, 'First half', 'Primera parte') : L(locale, 'Second half', 'Segunda parte')
      const aria = L(
        locale,
        `${label} pressing heatmap for ${teamName}: ${stats.highPressShare ?? '—'}% high press, ${stats.pressureRate?.toFixed(1) ?? '—'} pressure spells per minute`,
        `Mapa de presión de la ${label.toLowerCase()} de ${teamName}: ${stats.highPressShare ?? '—'}% de presión alta, ${stats.pressureRate?.toFixed(1) ?? '—'} presiones por minuto`,
      )
      return (
        <div className={`tw-heat-col ${started ? '' : 'is-empty'}`}>
          <div className="tw-heat-head">
            <span className="tw-half-label"><span className={`tw-half-dot ${half}`} />{label}</span>
            <span className="tw-half-meta">{halfMeta(stats, locale)}</span>
          </div>
          <HeatPitch
            blobs={blobs}
            ariaLabel={aria}
            showEmpty={!started || stats.samples === 0}
            emptyLabel={!started ? L(locale, 'Second half not started yet', 'La segunda parte aún no ha comenzado') : L(locale, 'No out-of-possession samples yet', 'Aún no hay muestras sin posesión')}
          />
          <div className="tw-heat-stats">
            <span><b>{started && stats.highPressShare != null ? `${stats.highPressShare}%` : '—'}</b> {L(locale, 'high press', 'presión alta')}</span>
            <span><b>{started && stats.pressureRate != null ? stats.pressureRate.toFixed(1) : '—'}</b> {L(locale, 'spells / min', 'presiones / min')}</span>
          </div>
        </div>
      )
    }

    return (
      <section className="tw-section tw-panel tw-heatmaps">
        <SectionHead title={props.title} meta={teamName} />
        <div className="tw-heat-grid">
          {halfBlock('first')}
          {halfBlock('second')}
        </div>
        <div className="tw-heat-scale">
          <div className="tw-heat-scale-bar" aria-hidden="true" />
          <div className="tw-heat-scale-labels">
            <span>{L(locale, 'Lower pressure', 'Menos presión')}</span>
            <span className="tw-heat-scale-note">{L(locale, 'Same orientation · same pitch range · shared scale', 'Misma orientación · mismo rango · escala compartida')}</span>
            <span>{L(locale, 'Higher pressure', 'Más presión')}</span>
          </div>
        </div>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* 7. MetricComparison — compact paired bars, calculable metrics only  */
/* ------------------------------------------------------------------ */

const METRIC_COPY: Record<PressingMetricId, { en: string; es: string; helpEn: string; helpEs: string; format: (v: number) => string }> = {
  pressureRate: {
    en: 'Pressure spells / min',
    es: 'Presiones / min',
    helpEn: 'Separate pressing spells per minute of the half (tracking, 5 Hz).',
    helpEs: 'Rachas de presión separadas por minuto de la parte (tracking, 5 Hz).',
    format: (v) => v.toFixed(1),
  },
  highPressShare: {
    en: 'High-press share',
    es: 'Presión en campo rival',
    helpEn: 'Share of the opponent’s possession played in their own half.',
    helpEs: 'Porcentaje de la posesión rival que transcurre en su propio campo.',
    format: (v) => `${Math.round(v)}%`,
  },
  ballDistance: {
    en: 'Avg. distance to ball',
    es: 'Distancia media al balón',
    helpEn: 'Average distance of the 10 outfield players to the ball while defending; lower = closer.',
    helpEs: 'Distancia media de los 10 jugadores de campo al balón sin posesión; menor = más cerca.',
    format: (v) => `${v.toFixed(1)} m`,
  },
}

const MetricComparison = defineComponent({
  name: 'MetricComparison',
  description: 'Compact paired horizontal bars comparing first-half vs second-half pressing metrics for one team. Metrics are calculated by the backend from the same 5 Hz tracking and event data; choose a subset of ["pressureRate","highPressShare","ballDistance"]. PPDA is intentionally not offered because passes are not timestamped by possession, so it cannot be calculated honestly. Use it alongside PressingHeatmapComparison.',
  props: z.object({
    metrics: z.array(z.enum(['pressureRate', 'highPressShare', 'ballDistance'])).describe('Ordered metric ids, e.g. ["pressureRate", "highPressShare", "ballDistance"]'),
    team: z.enum(['home', 'away']).optional().describe('Team whose pressing is measured; defaults to home (Northbridge FC)'),
    title: z.string().optional().describe('Optional section title'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = getPressingAnalytics(ws.data, team, analysisClock, scopeFrom)
    const first = analytics.firstHalf
    const second = analytics.secondHalf
    const teamColor = team === 'home' ? '#10b981' : '#a855f7'
    const metrics = [...new Set(props.metrics.filter((m): m is PressingMetricId => PRESSING_METRIC_IDS.includes(m)))]
    const list = metrics.length > 0 ? metrics : PRESSING_METRIC_IDS
    const secondStarted = second.minutes > 0 && second.samples > 0

    return (
      <section className="tw-section tw-panel tw-metrics">
        <SectionHead
          title={props.title || L(locale, 'Pressing output by half', 'Rendimiento de presión por parte')}
          meta={
            <span className="tw-metric-legend">
              <span><i className="tw-swatch first" />{L(locale, '1st half', '1ª parte')}</span>
              <span><i className="tw-swatch second" style={{ background: teamColor }} />{L(locale, '2nd half', '2ª parte')}</span>
            </span>
          }
        />
        <div className="tw-metric-list">
          {list.map((metric) => {
            const copy = METRIC_COPY[metric]
            const v1 = first[metric]
            const v2 = second[metric]
            const m1 = v1 ?? 0
            const m2 = v2 ?? 0
            const max = Math.max(m1, m2, 1e-6)
            const w1 = v1 == null ? 0 : clamp((m1 / max) * 100, m1 > 0 ? 4 : 0, 100)
            const w2 = v2 == null ? 0 : clamp((m2 / max) * 100, m2 > 0 ? 4 : 0, 100)
            const label = L(locale, copy.en, copy.es)
            const help = L(locale, copy.helpEn, copy.helpEs)
            const t1 = v1 == null ? '—' : copy.format(v1)
            const t2 = v2 == null ? '—' : copy.format(v2)
            const aria = L(locale, `${label}: first half ${t1}, second half ${t2}`, `${label}: primera parte ${t1}, segunda parte ${t2}`)
            return (
              <div key={metric} className="tw-metric-row">
                <div className="tw-metric-top">
                  <span className="tw-metric-label">{label}</span>
                  <span className="tw-metric-values">
                    <span className="tw-metric-val first"><small>1H</small><b>{t1}</b></span>
                    <span className="tw-metric-val second"><small>2H</small><b style={{ color: v2 == null ? undefined : teamColor }}>{t2}</b></span>
                  </span>
                </div>
                <div className="tw-metric-bars" role="img" aria-label={aria}>
                  <span className="tw-bar-track"><span className="tw-bar first" style={{ width: `${w1}%` }} /></span>
                  <span className="tw-bar-track"><span className="tw-bar second" style={{ width: `${w2}%`, background: teamColor }} /></span>
                </div>
                <div className="tw-metric-help">{help}</div>
              </div>
            )
          })}
        </div>
        {!secondStarted ? (
          <p className="tw-note">
            <InfoGlyph />
            <span>{L(locale, 'The second half has not started at this cutoff, so 2H values are not available yet. Ask about a period after 45:00 to load them.', 'La segunda parte aún no ha comenzado en este corte, así que los valores de 2ª parte aún no están disponibles. Pregunta por un periodo posterior a 45:00 para cargarlos.')}</span>
          </p>
        ) : null}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Calculated from the 5 Hz tracking feed inside ${scopeFrom > 0 ? `${formatClock(scopeFrom)}–${formatClock(analysisClock)}` : formatClock(analysisClock)} (this investigation’s exact analysis scope). PPDA is not shown because passes are not timestamped by possession in this feed, so it cannot be calculated honestly.`,
              `Calculado con el tracking a 5 Hz dentro de ${scopeFrom > 0 ? `${formatClock(scopeFrom)}–${formatClock(analysisClock)}` : formatClock(analysisClock)} (ámbito exacto de esta investigación). No se muestra PPDA porque el feed no registra pases con marca temporal por posesión y no puede calcularse con rigor.`, 
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* Root + library                                                      */
/* ------------------------------------------------------------------ */

const sectionContent = z.union([
  TacticalSummary.ref,
  TacticalPitch.ref,
  MovementOverlay.ref,
  EvidenceList.ref,
  PressingHeatmapComparison.ref,
  MetricComparison.ref,
  PlayerFocus.ref,
  ShotMap.ref,
  ShotZones.ref,
  MomentumChart.ref,
  TurnoverMap.ref,
  PlayerImpact.ref,
  XgDistribution.ref,
  TerritoryHeatmap.ref,
  PassNetwork.ref,
  TeamSpatialOccupationMap.ref,
  SpatialOccupationOverTime.ref,
  ActionTimeline.ref,
  PlayerActionSummary.ref,
  ActionTypeDistribution.ref,
])

const TacticalWorkspace = defineComponent({
  name: 'TacticalWorkspace',
  description: 'Root generated tactical workspace. Compose only the components that answer the question. Supported demo questions: first-half spatial occupation (TacticalSummary, TacticalPitch general, TeamSpatialOccupationMap, SpatialOccupationOverTime, EvidenceList) and recorded ball actions (TacticalSummary, optional TacticalPitch recorded-actions, ActionTimeline, PlayerActionSummary, ActionTypeDistribution, EvidenceList).',
  props: z.object({
    title: z.string().describe('Short workspace title used as metadata'),
    subtitle: z.string().optional().describe('Short grounded context line: match, phase, minute or window'),
    sections: z.array(sectionContent).describe('Ordered section components; define each section as its own statement and pass the references here'),
  }),
  component: ({ props, renderNode }) => (
    <div className="tw-root">
      <div className="tw-root-meta">
        <span className="tw-root-title">{props.title}</span>
        {props.subtitle ? <span className="tw-root-sub">{props.subtitle}</span> : null}
      </div>
      <div className="tw-grid">{renderNode(props.sections)}</div>
    </div>
  ),
})

export const touchlineLibrary = createLibrary({
  root: 'TacticalWorkspace',
  components: [
    TacticalWorkspace,
    TacticalSummary,
    TacticalPitch,
    MovementOverlay,
    EvidenceList,
    PressingHeatmapComparison,
    MetricComparison,
    PlayerFocus,
    ShotMap,
    ShotZones,
    MomentumChart,
    TurnoverMap,
    PlayerImpact,
    XgDistribution,
    TerritoryHeatmap,
    PassNetwork,
    TeamSpatialOccupationMap,
    SpatialOccupationOverTime,
    ActionTimeline,
    PlayerActionSummary,
    ActionTypeDistribution,
  ],
  componentGroups: [
    { name: 'Layout', components: ['TacticalWorkspace'], notes: ['Always start with TacticalWorkspace and pass ordered section references.'] },
    { name: 'Answer & evidence', components: ['TacticalSummary', 'EvidenceList'], notes: ['Start with TacticalSummary. End with EvidenceList using only the selected evidence ids in chronological order.'] },
    { name: 'Defensive space', components: ['TacticalPitch', 'MovementOverlay', 'PlayerFocus'], notes: ['Use for the space-behind-right-back investigation only.'] },
    { name: 'Pressing comparison', components: ['PressingHeatmapComparison', 'MetricComparison'], notes: ['Use for the pressing first-half vs second-half investigation only. Do not add pitch, shot or turnover components.'] },
    { name: 'Chance creation', components: ['ShotMap', 'ShotZones', 'XgDistribution', 'PlayerFocus'], notes: ['Use for chance-creation questions only. Do not add pressing, turnover or player-impact components.'] },
    { name: 'Territory momentum', components: ['TerritoryHeatmap', 'MomentumChart'], notes: ['Use for territory/momentum questions only.'] },
    { name: 'Turnovers', components: ['TurnoverMap', 'PlayerFocus'], notes: ['Use for losing-possession/transition questions only.'] },
    { name: 'Player impact', components: ['PassNetwork', 'PlayerImpact', 'PlayerFocus'], notes: ['Use for player comparison/impact questions only.'] },
    { name: 'Spatial occupation', components: ['TacticalPitch', 'TeamSpatialOccupationMap', 'SpatialOccupationOverTime'], notes: ['Use for the first-half spatial occupation question only. Colours show the share of tracked player-position samples per zone; never describe it as possession.'] },
    { name: 'Recorded ball actions', components: ['TacticalPitch', 'ActionTimeline', 'PlayerActionSummary', 'ActionTypeDistribution'], notes: ['Use for the recorded BAS ball-actions question only. Include TacticalPitch("...", "recorded-actions") only when linked player locations exist in scope. Never invent ball positions, pass recipients, pass networks, xG or PPDA.'] },
  ],
})

export const touchlinePromptOptions = {
  preamble:
    'You are TOUCHLINE, a football tactical assistant. Reply with ONLY raw OpenUI Lang (no markdown fences, no prose) that composes a focused tactical workspace from the TOUCHLINE component library. The data comes from one recorded SoccerTrack v2 match replayed locally; use only the analysis scope, selected evidence and grounded facts supplied in the user message. Never invent metrics, events, players, ball positions, pass recipients or evidence ids.',
  additionalRules: [
    'Start with `root = TacticalWorkspace("Title", "Context line", [s1, s2, ...])` and define each section as its own statement (s1 = ..., s2 = ...). Use exactly the composition for the intent given in the user message, in that order.',
    'SPATIAL-OCCUPATION: TacticalSummary, TacticalPitch("...", "general"), TeamSpatialOccupationMap("..."), SpatialOccupationOverTime("..."), EvidenceList(all selected ids in chronological order). No other analysis sections.',
    'RECORDED-BALL-ACTIONS: TacticalSummary, then TacticalPitch("...", "recorded-actions") ONLY when factSheet.dataset.linkedActionLocations > 0, then ActionTimeline("..."), PlayerActionSummary("..."), ActionTypeDistribution("..."), EvidenceList(all selected ids in chronological order). No other analysis sections.',
    'EvidenceList must cite ONLY ids listed in factSheet.selectedEvidence / resolvedContext.relevantEvidenceIds, in chronological order. Never invent or omit an id.',
    'Never write metric values as props: all components compute their numbers from match data. In TacticalSummary cite numbers only if they appear in factSheet.dataset, factSheet.match/periods or selectedEvidence.',
    'Spatial occupation is the share of each team’s tracked player-position samples per pitch zone; never call it possession or territory control. Recorded ball action counts cover recorded actions only; never fabricate ball positions, pass recipients, pass networks, xG or PPDA. Write for football staff: avoid technical data jargon such as "BAS", "actor", "annotations" or "scope" in visible strings.',
    'Player names are unavailable in these annotations; identify players by team and shirt number (for example #49 (TSU)). Action locations, when referenced, are the recorded location of the player at the recorded action.',
    'TacticalSummary.headline must directly answer the coach in one sentence, and body must give 2-3 grounded sentences. Add a one-click follow-up using followUpLabel and @ToAssistant("...") using one of the two supported questions.',
    'Write every visible string in English unless the user question is in Spanish, in which case write all visible strings in Spanish.',
    'Never mention being a language model, never add extra sections, disclaimers about simulations, or placeholder text.',
  ],
  examples: [
    `root = TacticalWorkspace("Spatial occupation · first half", "University of Tsukuba vs University of Tsukuba - B · 00:00–45:00 · SoccerTrack v2 tracking", [s1, s2, s3, s4, s5])
s1 = TacticalSummary("Both teams record distinct spatial occupation across the pitch in the first half", "Inside 00:00–45:00, across 13,501 sampled tracking frames, University of Tsukuba averaged 47.5% along the pitch length (average span 53.9 m long × 44.2 m wide) while University of Tsukuba - B averaged 59.2% (48.6 m × 40.9 m). The coloured zones show each team’s share of tracked player-position samples per zone and are not possession.", "Spatial occupation", "See recorded ball actions", @ToAssistant("Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?"))
s2 = TacticalPitch("Recorded tracked positions at the scope cutoff", "general")
s3 = TeamSpatialOccupationMap("Share of tracked player-position samples by pitch zone")
s4 = SpatialOccupationOverTime("Average tracked position along pitch length · 5-minute blocks")
s5 = EvidenceList(["sp-11709301", "sp-11709302", "sp-11709303", "sp-11709304", "sp-11709305", "sp-11709306"], "Tracking evidence in scope", "6 validated tracking snapshots inside 00:00–45:00. The maps show shares of tracked player-position samples per zone, not possession.")`,
    `root = TacticalWorkspace("Recorded ball actions", "University of Tsukuba vs University of Tsukuba - B · 00:00–90+01:59 · SoccerTrack v2", [s1, s2, s3, s4, s5, s6])
s1 = TacticalSummary("#49 (TSU) was involved in the most recorded ball actions (157)", "There are 2,252 recorded ball actions: 951 passes, 889 drives, 45 crosses and 23 shots. The players involved in the most actions are #49 (TSU): 157 · #36 (TSU): 126 · #12 (TSU): 120. 2,244 of 2,252 actions include the recorded location of the player who performed them. No ball positions, pass recipients, pass networks, xG or PPDA are inferred.", "Recorded actions", "See first-half spatial occupation", @ToAssistant("How did both teams occupy space across the pitch during the first half?"))
s2 = TacticalPitch("Recorded player locations at ball actions", "recorded-actions")
s3 = ActionTimeline("When recorded actions occurred")
s4 = PlayerActionSummary("Players involved in the most recorded ball actions")
s5 = ActionTypeDistribution("Recorded action types")
s6 = EvidenceList(["e1170930001", "e1170930005", "e1170930016", "e1170930018", "e1170930627"], "Recorded ball-action evidence", "5 recorded actions cited with original timestamps. No ball positions, pass recipients, pass networks, xG or PPDA are inferred.")`,
  ],
}
