import { useEffect, useMemo, useRef } from 'react'
import { defineComponent } from '@openuidev/react-lang'
import { z } from 'zod/v4'
import type { Locale } from '../i18n'
import { formatClock } from '../match-state'
import {
  BAS_ACTION_LABEL_ORDER,
  getRecordedBallActionsAnalytics,
  getSpatialOccupationAnalytics,
  type RecordedBallAction,
  type SpatialOccupationAnalytics,
  type SpatialTeamOccupation,
} from '../soccertrack'
import { useWorkspace } from './context'

const L = (locale: Locale, en: string, es: string) => (locale === 'es' ? es : en)

const ACTION_LABELS_ES: Record<string, string> = {
  Pass: 'Pase',
  Drive: 'Conducción',
  'High Pass': 'Pase alto',
  Cross: 'Centro',
  Header: 'Cabezazo',
  Out: 'Fuera',
  'Throw In': 'Saque de banda',
  Shot: 'Tiro',
  'Ball Player Block': 'Bloqueo',
  'Player Successful Tackle': 'Recuperación',
  'Free Kick': 'Falta',
  Goal: 'Gol',
}

const ACTION_LABELS_EN: Record<string, string> = {
  Pass: 'Pass',
  Drive: 'Drive',
  'High Pass': 'High pass',
  Cross: 'Cross',
  Header: 'Header',
  Out: 'Out',
  'Throw In': 'Throw-in',
  Shot: 'Shot',
  'Ball Player Block': 'Block',
  'Player Successful Tackle': 'Recovery',
  'Free Kick': 'Free kick',
  Goal: 'Goal',
}

function actionLabel(locale: Locale, label: string): string {
  return locale === 'es' ? ACTION_LABELS_ES[label] ?? label : ACTION_LABELS_EN[label] ?? label
}

function playerDisplayName(locale: Locale, name: string): string {
  const match = /^Player (\d+)$/.exec(name)
  return locale === 'es' && match ? `Jugador ${match[1]}` : name
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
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
/* TeamSpatialOccupationMap                                            */
/* ------------------------------------------------------------------ */

const SW = 430
const SH = 278
const SPAD = 20
const SIW = SW - SPAD * 2
const SIH = SH - SPAD * 2

function SpatialPitchFrame({ prefix }: { prefix: string }) {
  const toY = (y: number) => SPAD + (clamp(y, 0, 100) / 100) * SIH
  const toX = (x: number) => SPAD + (clamp(x, 0, 100) / 100) * SIW
  void toX
  void toY
  return (
    <>
      <defs>
        <linearGradient id={`${prefix}Grass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b5235" />
          <stop offset="100%" stopColor="#174530" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={SW} height={SH} fill={`url(#${prefix}Grass)`} />
      <g stroke="rgba(232,246,238,0.42)" strokeWidth="1.4" fill="none">
        <rect x={SPAD} y={SPAD} width={SIW} height={SIH} />
        <line x1={SPAD + SIW / 2} y1={SPAD} x2={SPAD + SIW / 2} y2={SPAD + SIH} />
        <circle cx={SPAD + SIW / 2} cy={SPAD + SIH / 2} r={(9.15 / 68) * SIH} />
        <rect x={SPAD} y={SPAD + SIH / 2 - (20.16 / 68) * SIH} width={(16.5 / 105) * SIW} height={(40.32 / 68) * SIH} />
        <rect x={SPAD} y={SPAD + SIH / 2 - (9.16 / 68) * SIH} width={(5.5 / 105) * SIW} height={(18.32 / 68) * SIH} />
        <rect x={SPAD + SIW - (16.5 / 105) * SIW} y={SPAD + SIH / 2 - (20.16 / 68) * SIH} width={(16.5 / 105) * SIW} height={(40.32 / 68) * SIH} />
        <rect x={SPAD + SIW - (5.5 / 105) * SIW} y={SPAD + SIH / 2 - (9.16 / 68) * SIH} width={(5.5 / 105) * SIW} height={(18.32 / 68) * SIH} />
      </g>
      <g stroke="rgba(241,250,244,0.6)" strokeWidth="1.6" fill="rgba(8,14,18,0.35)">
        <rect x={SPAD - 6} y={SPAD + SIH / 2 - 24} width="6" height="48" />
        <rect x={SPAD + SIW} y={SPAD + SIH / 2 - 24} width="6" height="48" />
      </g>
    </>
  )
}

function SpatialTeamPitch({ team, analytics, locale }: { team: SpatialTeamOccupation; analytics: SpatialOccupationAnalytics; locale: Locale }) {
  const isHome = team.team === 'home'
  const color = isHome ? '#34d399' : '#c084fc'
  const low = isHome ? [6, 78, 59] : [76, 29, 149]
  const high = isHome ? [167, 243, 208] : [233, 213, 255]
  const cols = analytics.cols
  const rows = analytics.rows
  const cellW = SIW / cols
  const cellH = SIH / rows
  void low
  void high
  const hasSamples = team.samples > 0
  const range = `${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}`
  return (
    <div className="tw-spatial-team">
      <div className="tw-spatial-team-head">
        <span className="tw-heat-head">
          <span className="tw-half-label"><span className={`tw-half-dot ${isHome ? 'first' : 'second'}`} style={{ background: color }} />{team.name}</span>
          <span className="tw-half-meta">{L(locale, `${team.samples.toLocaleString()} tracked player samples`, `${team.samples.toLocaleString()} muestras de jugadores`)}</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${SW} ${SH}`} role="img" aria-label={L(locale, `${team.name} spatial occupation map, ${range}. Player-position sample share per zone, not possession.`, `Mapa de ocupación espacial de ${team.name}, ${range}. Porcentaje de muestras de posición de jugadores por zona, no posesión.`)} className="tw-spatial-pitch">
        <SpatialPitchFrame prefix={`twSpatial${team.team}`} />
        <g style={{ pointerEvents: 'none' }}>
          {team.cells.map((cell) => {
            if (cell.count === 0) return null
            const intensity = team.maxShare > 0 ? cell.share / team.maxShare : 0
            return (
              <rect
                key={`${cell.col}-${cell.row}`}
                x={SPAD + cell.col * cellW + 1}
                y={SPAD + cell.row * cellH + 1}
                width={cellW - 2}
                height={cellH - 2}
                rx="3"
                fill={color}
                fillOpacity={Math.round((0.08 + intensity * 0.68) * 100) / 100}
                stroke={intensity > 0.75 ? 'rgba(248,250,252,0.35)' : 'none'}
                strokeWidth="0.7"
              >
                <title>{L(locale, `${team.name}: ${cell.share}% of tracked player-position samples in this zone (${cell.count})`, `${team.name}: ${cell.share}% de muestras de posición de jugadores en esta zona (${cell.count})`)}</title>
              </rect>
            )
          })}
        </g>
        {!hasSamples ? (
          <g style={{ pointerEvents: 'none' }}>
            <rect x={SPAD + 30} y={SH / 2 - 24} width={SIW - 60} height="48" rx="9" fill="rgba(7,13,17,0.86)" stroke="rgba(148,163,184,0.3)" />
            <text x={SW / 2} y={SH / 2 + 4} textAnchor="middle" fontSize="13.5" fontWeight="600" fill="#dbe4ec" fontFamily="DM Sans, sans-serif">
              {L(locale, 'No validated samples in this scope', 'Sin muestras validadas en este ámbito')}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="tw-heat-stats">
        <span><b>{team.meanX != null ? `${team.meanX.toFixed(1)}%` : '—'}</b> {L(locale, 'avg. pitch length', 'media largo campo')}</span>
        <span><b>{team.lengthM != null ? `${team.lengthM.toFixed(1)} m` : '—'}</b> {L(locale, 'team span length', 'span longitudinal')}</span>
        <span><b>{team.widthM != null ? `${team.widthM.toFixed(1)} m` : '—'}</b> {L(locale, 'team span width', 'span de anchura')}</span>
      </div>
    </div>
  )
}

export const TeamSpatialOccupationMap = defineComponent({
  name: 'TeamSpatialOccupationMap',
  description: 'Two side-by-side pitch maps showing each team’s spatial occupation from validated SoccerTrack v2 pitch-space tracking samples inside the exact analysis scope. Colours encode the share of each team’s tracked player-position samples per zone; spatial occupation is NOT possession. No tracking samples yields an explicit empty state.',
  props: z.object({
    title: z.string().describe('Short title for the spatial occupation map'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const analytics = useMemo(() => getSpatialOccupationAnalytics(ws.data, from, to), [ws.data, from, to])
    const range = `${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}`
    return (
      <section className="tw-section tw-panel tw-spatial-map">
        <SectionHead title={props.title} meta={`${range} · ${ws.data.home.short} / ${ws.data.away.short}`} />
        {!analytics.available ? (
          <p className="tw-empty">{L(locale, 'SoccerTrack v2 tracking replay is not available for this match.', 'El replay de tracking de SoccerTrack v2 no está disponible para este partido.')}</p>
        ) : (
          <>
            <div className="tw-spatial-grid">
              <SpatialTeamPitch team={analytics.home} analytics={analytics} locale={locale} />
              <SpatialTeamPitch team={analytics.away} analytics={analytics} locale={locale} />
            </div>
            <p className="tw-note">
              <InfoGlyph />
              <span>
                {L(
                  locale,
                  `Share of each team’s tracked player-position samples per pitch zone across ${analytics.frameCount.toLocaleString()} sampled tracking frames inside ${range}. Spatial occupation is not possession.`,
                  `Porcentaje de muestras de posición de jugadores de cada equipo por zona en ${analytics.frameCount.toLocaleString()} frames de tracking muestreados dentro de ${range}. La ocupación espacial no es posesión.`,
                )}
              </span>
            </p>
          </>
        )}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* SpatialOccupationOverTime                                           */
/* ------------------------------------------------------------------ */

export const SpatialOccupationOverTime = defineComponent({
  name: 'SpatialOccupationOverTime',
  description: 'Time-series chart of both teams’ average tracked player position along the pitch length across five-minute blocks inside the exact analysis scope, computed from validated SoccerTrack v2 tracking samples. Missing blocks are left empty; no possession claim.',
  props: z.object({
    title: z.string().describe('Short title for the spatial occupation over time chart'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const analytics = useMemo(() => getSpatialOccupationAnalytics(ws.data, from, to), [ws.data, from, to])
    const blocks = analytics.blocks
    const withData = blocks.filter((b) => b.home || b.away)
    const W = 860
    const H = 270
    const M = { left: 48, right: 22, top: 26, bottom: 36 }
    const IW = W - M.left - M.right
    const IH = H - M.top - M.bottom
    const span = Math.max(1, analytics.toSeconds - analytics.fromSeconds)
    const xOf = (t: number) => M.left + ((t - analytics.fromSeconds) / span) * IW
    const yOf = (v: number) => M.top + (1 - clamp(v, 0, 100) / 100) * IH
    const paths = (key: 'home' | 'away') => {
      const segments: string[] = []
      let current = ''
      for (const block of blocks) {
        const stat = block[key]
        if (!stat) {
          if (current) segments.push(current)
          current = ''
          continue
        }
        const mid = (block.startSeconds + block.endSeconds) / 2
        const cmd = `${current ? 'L' : 'M'} ${xOf(mid).toFixed(1)} ${yOf(stat.meanX).toFixed(1)}`
        current += `${current ? ' ' : ''}${cmd}`
      }
      if (current) segments.push(current)
      return segments
    }
    const homePaths = paths('home')
    const awayPaths = paths('away')
    const homeColor = '#34d399'
    const awayColor = '#c084fc'
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => analytics.fromSeconds + span * f)
    return (
      <section className="tw-section tw-panel tw-spatial-over-time">
        <SectionHead
          title={props.title}
          meta={
            <span className="tw-metric-legend">
              <span><i className="tw-swatch first" style={{ background: homeColor }} />{ws.data.home.short}</span>
              <span><i className="tw-swatch second" style={{ background: awayColor }} />{ws.data.away.short}</span>
            </span>
          }
        />
        {withData.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No validated tracking blocks inside this analysis scope.', 'Sin bloques de tracking validados dentro de este ámbito de análisis.')}</p>
        ) : (
          <>
            <div className="tw-mom-wrap">
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={L(locale, `Average tracked player position along pitch length for ${ws.data.home.name} and ${ws.data.away.name} from ${formatClock(analytics.fromSeconds)} to ${formatClock(analytics.toSeconds)}`, `Posición media de jugadores a lo largo del campo para ${ws.data.home.name} y ${ws.data.away.name} de ${formatClock(analytics.fromSeconds)} a ${formatClock(analytics.toSeconds)}`)} className="tw-mom-svg tw-spatial-time-svg">
                {[0, 25, 50, 75, 100].map((v) => (
                  <g key={v}>
                    <line x1={M.left} y1={yOf(v)} x2={W - M.right} y2={yOf(v)} stroke="rgba(148,163,184,0.14)" strokeDasharray="4 5" />
                    <text x={M.left - 8} y={yOf(v) + 4} textAnchor="end" fontSize="12" fill="rgba(203,213,225,0.7)" fontFamily="DM Sans, sans-serif">{v}%</text>
                  </g>
                ))}
                {ticks.map((tick, i) => (
                  <text key={i} x={xOf(tick)} y={H - 10} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} fontSize="12" fill="rgba(203,213,225,0.7)" fontFamily="DM Sans, sans-serif">
                    {formatClock(tick)}
                  </text>
                ))}
                {homePaths.map((d, i) => <path key={`h-${i}`} d={d} fill="none" stroke={homeColor} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />)}
                {awayPaths.map((d, i) => <path key={`a-${i}`} d={d} fill="none" stroke={awayColor} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />)}
                {blocks.map((block, idx) => {
                  const mid = (block.startSeconds + block.endSeconds) / 2
                  return (
                    <g key={idx}>
                      {block.home ? (
                        <circle cx={xOf(mid)} cy={yOf(block.home.meanX)} r="4.5" fill={homeColor} stroke="#07130e" strokeWidth="1.4">
                          <title>{L(locale, `${ws.data.home.name} ${formatClock(block.startSeconds)}–${formatClock(block.endSeconds)}: avg. position ${block.home.meanX}% · span ${block.home.lengthM} m × ${block.home.widthM} m`, `${ws.data.home.name} ${formatClock(block.startSeconds)}–${formatClock(block.endSeconds)}: posición media ${block.home.meanX}% · span ${block.home.lengthM} m × ${block.home.widthM} m`)}</title>
                        </circle>
                      ) : null}
                      {block.away ? (
                        <circle cx={xOf(mid)} cy={yOf(block.away.meanX)} r="4.5" fill={awayColor} stroke="#07130e" strokeWidth="1.4">
                          <title>{L(locale, `${ws.data.away.name} ${formatClock(block.startSeconds)}–${formatClock(block.endSeconds)}: avg. position ${block.away.meanX}% · span ${block.away.lengthM} m × ${block.away.widthM} m`, `${ws.data.away.name} ${formatClock(block.startSeconds)}–${formatClock(block.endSeconds)}: posición media ${block.away.meanX}% · span ${block.away.lengthM} m × ${block.away.widthM} m`)}</title>
                        </circle>
                      ) : null}
                    </g>
                  )
                })}
              </svg>
            </div>
            <p className="tw-note">
              <InfoGlyph />
              <span>
                {L(
                  locale,
                  `Average tracked player position along the pitch length (0% = left goal, 100% = right goal) per five-minute block inside ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}. Values come only from sampled tracking frames in this scope; spatial occupation is not possession.`,
                  `Posición media de jugadores a lo largo del campo (0% = portería izquierda, 100% = portería derecha) por bloque de cinco minutos dentro de ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}. Solo se usan frames de tracking muestreados en este ámbito; la ocupación espacial no es posesión.`,
                )}
              </span>
            </p>
          </>
        )}
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* ActionTimeline — readable five-minute action blocks by type         */
/* ------------------------------------------------------------------ */

const TIMELINE_GROUPS = [
  { key: 'pass', labels: ['Pass', 'High Pass'], en: 'Passes', es: 'Pases' },
  { key: 'drive', labels: ['Drive'], en: 'Drives', es: 'Conducciones' },
  { key: 'cross', labels: ['Cross'], en: 'Crosses', es: 'Centros' },
  { key: 'shot', labels: ['Shot'], en: 'Shots', es: 'Tiros' },
  { key: 'goal', labels: ['Goal'], en: 'Goals', es: 'Goles' },
  { key: 'other', labels: ['Header', 'Out', 'Throw In', 'Ball Player Block', 'Player Successful Tackle', 'Free Kick'], en: 'Other actions', es: 'Otras acciones' },
] as const

interface ActionBucket {
  index: number
  start: number
  end: number
  total: number
  home: number
  away: number
  actions: RecordedBallAction[]
}

export const ActionTimeline = defineComponent({
  name: 'ActionTimeline',
  description: 'Readable time chart of recorded SoccerTrack v2 ball actions inside the exact analysis scope: grouped into passes, drives, crosses, shots, goals and other actions, counted in time blocks with team colours. Each block opens the focused historical inspection of a recorded action. No ball positions, pass recipients, xG or PPDA are inferred.',
  props: z.object({
    title: z.string().describe('Short title for the recorded action timeline'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const analytics = useMemo(() => getRecordedBallActionsAnalytics(ws.data, from, to), [ws.data, from, to])
    const span = Math.max(1e-6, analytics.toSeconds - analytics.fromSeconds)
    const maxBuckets = 20
    const bucketSeconds = span <= maxBuckets * 300 ? 300 : Math.ceil((span / maxBuckets) / 60) * 60
    const bucketCount = Math.max(1, Math.ceil(span / bucketSeconds))
    const bucketTimes = Array.from({ length: bucketCount }, (_, index) => ({
      start: analytics.fromSeconds + index * bucketSeconds,
      end: Math.min(analytics.toSeconds, analytics.fromSeconds + (index + 1) * bucketSeconds),
    }))
    const hasOther = analytics.actions.some((action) => (TIMELINE_GROUPS[5].labels as readonly string[]).includes(action.label))
    const rows = useMemo(() => {
      return TIMELINE_GROUPS
        .filter((group) => group.key !== 'other' || hasOther)
        .map((group) => {
          const buckets: ActionBucket[] = bucketTimes.map((time, index) => ({
            index, start: time.start, end: time.end, total: 0, home: 0, away: 0, actions: [],
          }))
          for (const action of analytics.actions) {
            if (!(group.labels as readonly string[]).includes(action.label)) continue
            const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((action.timeSeconds - analytics.fromSeconds) / bucketSeconds)))
            const bucket = buckets[idx]
            bucket.total++
            if (action.team === 'home') bucket.home++
            else bucket.away++
            bucket.actions.push(action)
          }
          return { key: group.key, label: L(locale, group.en, group.es), buckets }
        })
    }, [analytics.actions, analytics.fromSeconds, bucketCount, bucketSeconds, bucketTimes, hasOther, locale])
    const maxCell = Math.max(1, ...rows.flatMap((row) => row.buckets.map((bucket) => bucket.total)))
    const inspectedId = ws.inspectedMoment?.eventId ?? ws.inspectedMoment?.evidenceId ?? null
    const inspectedAction = inspectedId ? analytics.actions.find((action) => action.id === inspectedId) : undefined
    const inspectedBucketKey = useMemo(() => {
      if (!inspectedId) return null
      for (const row of rows) {
        for (const bucket of row.buckets) {
          if (bucket.actions.some((action) => action.id === inspectedId)) return `${row.key}-${bucket.index}`
        }
      }
      return null
    }, [inspectedId, rows])
    const chartRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
      if (!inspectedBucketKey) return
      const root = chartRef.current
      if (!root) return
      const target = root.querySelector<HTMLElement>(`[data-timeline-cell="${inspectedBucketKey}"]`)
      if (!target) return
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const timer = window.setTimeout(() => {
        target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center', inline: 'nearest' })
      }, 80)
      return () => window.clearTimeout(timer)
    }, [inspectedBucketKey])

    const tickLabel = (seconds: number) => `${Math.floor(seconds / 60)}'`
    const blockMinutes = Math.max(1, Math.round(bucketSeconds / 60))

    return (
      <section className="tw-section tw-panel tw-action-timeline">
        <SectionHead
          title={props.title}
          meta={L(
            locale,
            `${analytics.total.toLocaleString()} recorded actions`,
            `${analytics.total.toLocaleString()} acciones registradas`,
          )}
        />
        {analytics.total === 0 ? (
          <p className="tw-empty">{L(locale, 'No recorded ball actions inside this analysis period.', 'Sin acciones de balón registradas dentro de este periodo de análisis.')}</p>
        ) : (
          <>
            {inspectedAction ? (
              <div className="tw-timeline-inspected" role="status">
                <span>{L(locale, 'Selected action', 'Acción seleccionada')}</span>
                <strong>
                  {formatClock(inspectedAction.timeSeconds)} · {actionLabel(locale, inspectedAction.label)} · {playerDisplayName(locale, inspectedAction.playerName)} ({ws.data[inspectedAction.team].short})
                </strong>
              </div>
            ) : null}
            <div className="tw-timeline-scroll" ref={chartRef}>
              <div
                className="tw-timeline-table"
                role="table"
                aria-label={L(locale, `Recorded ball actions from ${formatClock(analytics.fromSeconds)} to ${formatClock(analytics.toSeconds)}`, `Acciones de balón registradas de ${formatClock(analytics.fromSeconds)} a ${formatClock(analytics.toSeconds)}`)}
                style={{ gridTemplateColumns: `128px repeat(${bucketCount}, minmax(28px, 1fr))` }}
              >
                <div className="tw-timeline-corner" aria-hidden="true">{L(locale, 'Action', 'Acción')}</div>
                {bucketTimes.map((time, index) => (
                  <div key={`tick-${index}`} className="tw-timeline-time" aria-hidden="true">
                    {tickLabel(time.start)}
                  </div>
                ))}
                {rows.map((row) => (
                  <div key={row.key} className="tw-timeline-row" role="row" style={{ display: 'contents' }}>
                    <div className="tw-timeline-row-label" role="rowheader">{row.label}</div>
                    {row.buckets.map((bucket) => {
                      const isInspected = inspectedBucketKey === `${row.key}-${bucket.index}`
                      const alpha = bucket.total > 0 ? 0.12 + 0.72 * (bucket.total / maxCell) : 0
                      const homeShare = bucket.total > 0 ? bucket.home / bucket.total : 0.5
                      const background = bucket.total === 0
                        ? 'rgba(148,163,184,0.045)'
                        : bucket.home > 0 && bucket.away > 0
                          ? `linear-gradient(90deg, rgba(52,211,153,${alpha.toFixed(2)}) 0 ${(homeShare * 100).toFixed(1)}%, rgba(192,132,252,${alpha.toFixed(2)}) ${(homeShare * 100).toFixed(1)}% 100%)`
                          : bucket.home > 0
                            ? `rgba(52,211,153,${alpha.toFixed(2)})`
                            : `rgba(192,132,252,${alpha.toFixed(2)})`
                      const first = bucket.actions[0]
                      const rangeLabel = `${formatClock(bucket.start)}–${formatClock(bucket.end)}`
                      const title = bucket.total === 0 || !first
                        ? L(locale, `${row.label} · ${rangeLabel} · no recorded actions`, `${row.label} · ${rangeLabel} · sin acciones registradas`)
                        : L(
                          locale,
                          `${row.label} · ${rangeLabel} · ${bucket.total} recorded ${bucket.total === 1 ? 'action' : 'actions'} (${bucket.home} ${ws.data.home.short}, ${bucket.away} ${ws.data.away.short}). Click to inspect ${formatClock(first.timeSeconds)} · ${actionLabel(locale, first.label)} · ${playerDisplayName(locale, first.playerName)}`,
                          `${row.label} · ${rangeLabel} · ${bucket.total} ${bucket.total === 1 ? 'acción registrada' : 'acciones registradas'} (${bucket.home} ${ws.data.home.short}, ${bucket.away} ${ws.data.away.short}). Clic para inspeccionar ${formatClock(first.timeSeconds)} · ${actionLabel(locale, first.label)} · ${playerDisplayName(locale, first.playerName)}`,
                        )
                      return (
                        <button
                          key={`${row.key}-${bucket.index}`}
                          type="button"
                          className={`tw-timeline-cell ${bucket.total === 0 ? 'is-empty' : ''} ${isInspected ? 'is-inspected' : ''}`}
                          style={{ background }}
                          data-timeline-cell={`${row.key}-${bucket.index}`}
                          disabled={bucket.total === 0 || !first}
                          aria-label={title}
                          title={title}
                          onClick={() => { if (first) ws.seekEvent(first.id) }}
                        >
                          {bucket.total > 0 ? (
                            <>
                              <span className="tw-timeline-cell-count">{bucket.total}</span>
                              <span className="tw-timeline-cell-split" aria-hidden="true">
                                <i style={{ width: `${(homeShare * 100).toFixed(1)}%` }} />
                                <i style={{ width: `${((1 - homeShare) * 100).toFixed(1)}%` }} />
                              </span>
                            </>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
            <div className="tw-timeline-legend" aria-hidden="true">
              <span><i className="is-home" />{ws.data.home.name}</span>
              <span><i className="is-away" />{ws.data.away.name}</span>
              <small>{L(locale, `Each block = ${blockMinutes} min`, `Cada bloque = ${blockMinutes} min`)}</small>
            </div>
          </>
        )}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Each cell counts recorded actions of that type in that ${blockMinutes}-minute block inside ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}; colour shows which team performed them. Click a cell to inspect a recorded action. Ball positions, pass recipients, pass networks, xG and PPDA are not inferred.`,
              `Cada celda cuenta las acciones registradas de ese tipo en ese bloque de ${blockMinutes} minutos dentro de ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}; el color indica el equipo que las realizó. Haz clic en una celda para inspeccionar una acción registrada. No se infieren posiciones de balón, receptores de pase, redes de pase, xG ni PPDA.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* PlayerActionSummary                                                 */
/* ------------------------------------------------------------------ */

export const PlayerActionSummary = defineComponent({
  name: 'PlayerActionSummary',
  description: 'Ranking of players involved in the most recorded SoccerTrack v2 ball actions inside the exact analysis scope, with per-type counts. Uses only recorded player identifiers; no fabricated names, recipients or metrics.',
  props: z.object({
    title: z.string().optional().describe('Optional title for the player action summary'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const analytics = useMemo(() => getRecordedBallActionsAnalytics(ws.data, from, to), [ws.data, from, to])
    const top = analytics.players.slice(0, 12)
    const maxCount = Math.max(1, top[0]?.count ?? 1)
    const attributed = analytics.players.reduce((sum, p) => sum + p.count, 0)
    return (
      <section className="tw-section tw-panel tw-player-action-summary">
        <SectionHead
          title={props.title || L(locale, 'Players in recorded ball actions', 'Jugadores en acciones de balón registradas')}
          meta={L(locale, `${analytics.players.length} players · ${analytics.total.toLocaleString()} actions`, `${analytics.players.length} jugadores · ${analytics.total.toLocaleString()} acciones`)}
        />
        {top.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No recorded ball actions attributed to players inside this analysis period.', 'Sin acciones de balón registradas atribuidas a jugadores dentro de este periodo de análisis.')}</p>
        ) : (
          <div className="tw-action-player-list">
            {top.map((entry, idx) => {
              const teamColor = entry.team === 'home' ? '#10b981' : entry.team === 'away' ? '#a855f7' : '#64748b'
              const width = clamp((entry.count / maxCount) * 100, 5, 100)
              const breakdown = BAS_ACTION_LABEL_ORDER
                .filter((label) => (entry.byLabel[label] ?? 0) > 0)
                .map((label) => `${entry.byLabel[label]} ${actionLabel(locale, label)}`)
                .join(' · ')
              const name = entry.number != null ? `#${entry.number}` : entry.label
              const canSelect = Boolean(entry.playerId)
              const isSelected = Boolean(entry.playerId && ws.selectedPlayerId === entry.playerId)
              return (
                <button
                  key={entry.key}
                  type="button"
                  className={`tw-action-player-row ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  disabled={!canSelect}
                  onClick={() => { if (entry.playerId) ws.setSelectedPlayer(entry.playerId) }}
                >
                  <span className="tw-impact-rank">{idx + 1}</span>
                  <span className="tw-action-player-main">
                    <span className="tw-action-player-top">
                      <span className="tw-shirt" style={{ background: teamColor }}>{entry.number ?? '?'}</span>
                      <strong>{name}</strong>
                      {entry.number != null ? <small>{L(locale, 'Player', 'Jugador')} {entry.number}</small> : null}
                      {entry.team ? <small>{ws.data[entry.team].short}</small> : null}
                    </span>
                    <span className="tw-action-player-breakdown">{breakdown}</span>
                  </span>
                  <span className="tw-action-player-bar">
                    <span className="tw-impact-track" aria-hidden="true">
                      <span className="tw-impact-fill" style={{ width: `${width}%`, background: teamColor }} />
                    </span>
                    <b>{entry.count}</b>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Ranked by recorded actions attributed to a player inside ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)} (${attributed.toLocaleString()} of ${analytics.total.toLocaleString()} actions with an identified player; ${analytics.unattributed} without an identified player). Counts include passes, drives, crosses, shots and every other recorded action type; no pass recipients or unrecorded actions were inferred.`,
              `Clasificado por acciones registradas atribuidas a un jugador dentro de ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)} (${attributed.toLocaleString()} de ${analytics.total.toLocaleString()} acciones con jugador identificado; ${analytics.unattributed} sin jugador identificado). Los recuentos incluyen pases, conducciones, centros, tiros y el resto de tipos de acción registrados; no se infirieron receptores ni acciones no registradas.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* ActionTypeDistribution                                              */
/* ------------------------------------------------------------------ */

export const ActionTypeDistribution = defineComponent({
  name: 'ActionTypeDistribution',
  description: 'Recorded SoccerTrack v2 ball-action type distribution (counts and share of recorded actions) inside the exact analysis scope. Uses only recorded action types; no unrecorded actions or metrics are inferred.',
  props: z.object({
    title: z.string().describe('Short title for the action distribution'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const from = ws.scope?.fromSeconds ?? 0
    const to = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const analytics = useMemo(() => getRecordedBallActionsAnalytics(ws.data, from, to), [ws.data, from, to])
    const rows = BAS_ACTION_LABEL_ORDER.map((label) => ({
      label: actionLabel(locale, label),
      rawLabel: label,
      count: analytics.countsByLabel[label] ?? 0,
      share: analytics.total > 0 ? Math.round(((analytics.countsByLabel[label] ?? 0) / analytics.total) * 1000) / 10 : 0,
    }))
    const maxCount = Math.max(1, ...rows.map((r) => r.count))
    return (
      <section className="tw-section tw-panel tw-action-distribution">
        <SectionHead
          title={props.title}
          meta={L(locale, `${analytics.total.toLocaleString()} recorded actions`, `${analytics.total.toLocaleString()} acciones registradas`)}
        />
        {analytics.total === 0 ? (
          <p className="tw-empty">{L(locale, 'No recorded ball actions inside this analysis period.', 'Sin acciones de balón registradas dentro de este periodo de análisis.')}</p>
        ) : (
          <div className="tw-action-type-list">
            {rows.map((row) => {
              const width = clamp((row.count / maxCount) * 100, row.count > 0 ? 3 : 0, 100)
              return (
                <div key={row.rawLabel} className={`tw-action-type-row ${row.count === 0 ? 'is-empty' : ''}`}>
                  <span className="tw-action-type-name">{row.label}</span>
                  <span className="tw-action-type-track" aria-hidden="true">
                    <span className="tw-action-type-fill" style={{ width: `${width}%` }} />
                  </span>
                  <span className="tw-action-type-value"><b>{row.count}</b><small>{row.share}%</small></span>
                </div>
              )
            })}
          </div>
        )}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Counts and shares of the ${analytics.total.toLocaleString()} recorded actions inside ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}. A zero means no action of that type was recorded in this period; it is not an estimate of unrecorded actions.`,
              `Recuentos y porcentajes de las ${analytics.total.toLocaleString()} acciones registradas dentro de ${formatClock(analytics.fromSeconds)}–${formatClock(analytics.toSeconds)}. Un cero significa que no hay acciones registradas de ese tipo en este periodo; no es una estimación de acciones no registradas.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})
