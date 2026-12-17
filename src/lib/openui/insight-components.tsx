import { useMemo, useState } from 'react'
import { defineComponent } from '@openuidev/react-lang'
import { z } from 'zod/v4'
import { roleLabel, type Locale } from '../i18n'
import { formatClock } from '../match-state'
import { getShotSummary, getShotXgList, totalShotXg, SHOT_ZONE_ORDER, shotOutcomeLabel, shotZoneLabel, type ShotOutcome, type ShotRecord, type ShotZoneId } from '../shots'
import { getMomentumAnalytics, getTerritoryControl, momentumBinLabel } from '../momentum'
import { getTurnoverAnalytics, type TurnoverCell } from '../turnovers'
import { getPassNetwork } from '../pass-network'
import { useWorkspace } from './context'

const L = (locale: Locale, en: string, es: string) => (locale === 'es' ? es : en)
const TEAM_COLORS: Record<string, string> = { home: '#10b981', away: '#a855f7' }
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

const PW = 920
const PH = 580
const PPAD = 26
const PIW = PW - PPAD * 2
const PIH = PH - PPAD * 2
const toX = (x: number) => PPAD + (clamp(x, 0, 100) / 100) * PIW
const toY = (y: number) => PPAD + (clamp(y, 0, 100) / 100) * PIH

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

function PitchBase({ prefix }: { prefix: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${prefix}Grass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b5235" />
          <stop offset="100%" stopColor="#174530" />
        </linearGradient>
        <pattern id={`${prefix}Mow`} width="110" height={PH} patternUnits="userSpaceOnUse">
          <rect width="55" height={PH} fill="rgba(255,255,255,0.022)" />
          <rect x="55" width="55" height={PH} fill="rgba(0,0,0,0.03)" />
        </pattern>
      </defs>
      <rect x="0" y="0" width={PW} height={PH} fill={`url(#${prefix}Grass)`} />
      <rect x="0" y="0" width={PW} height={PH} fill={`url(#${prefix}Mow)`} />
      <g stroke="rgba(232,246,238,0.42)" strokeWidth="1.8" fill="none">
        <rect x={PPAD} y={PPAD} width={PIW} height={PIH} />
        <line x1={PPAD + PIW / 2} y1={PPAD} x2={PPAD + PIW / 2} y2={PPAD + PIH} />
        <circle cx={PPAD + PIW / 2} cy={PPAD + PIH / 2} r={(9.15 / 68) * PIH} />
        <circle cx={PPAD + PIW / 2} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
        <rect x={PPAD} y={PPAD + PIH / 2 - (20.16 / 68) * PIH} width={(16.5 / 105) * PIW} height={(40.32 / 68) * PIH} />
        <rect x={PPAD} y={PPAD + PIH / 2 - (9.16 / 68) * PIH} width={(5.5 / 105) * PIW} height={(18.32 / 68) * PIH} />
        <circle cx={PPAD + (11 / 105) * PIW} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
        <rect x={PPAD + PIW - (16.5 / 105) * PIW} y={PPAD + PIH / 2 - (20.16 / 68) * PIH} width={(16.5 / 105) * PIW} height={(40.32 / 68) * PIH} />
        <rect x={PPAD + PIW - (5.5 / 105) * PIW} y={PPAD + PIH / 2 - (9.16 / 68) * PIH} width={(5.5 / 105) * PIW} height={(18.32 / 68) * PIH} />
        <circle cx={PPAD + PIW - (11 / 105) * PIW} cy={PPAD + PIH / 2} r="3" fill="rgba(232,246,238,0.6)" stroke="none" />
      </g>
      <g stroke="rgba(241,250,244,0.6)" strokeWidth="2" fill="rgba(8,14,18,0.35)">
        <rect x={PPAD - 11} y={PPAD + PIH / 2 - 38} width="11" height="76" />
        <rect x={PPAD + PIW} y={PPAD + PIH / 2 - 38} width="11" height="76" />
      </g>
    </>
  )
}

/* ------------------------------------------------------------------ */
/* ShotMap                                                             */
/* ------------------------------------------------------------------ */

const OUTCOME_COLOR: Record<ShotOutcome, string> = {
  goal: '#34d399',
  saved: '#fbbf24',
  blocked: '#94a3b8',
  'off-target': '#cbd5e1',
}

function shotOutcomeAccent(outcome: ShotOutcome, teamColor: string): string {
  return outcome === 'goal' ? (teamColor === '#a855f7' ? '#c084fc' : '#34d399') : OUTCOME_COLOR[outcome]
}

/** Internal SVG shared by ShotMap. */
function ShotMapSvg({
  shots,
  team,
  teamColor,
  activeId,
  hoveredId,
  onSeek,
  onHover,
  ariaLabel,
  locale,
}: {
  shots: ShotRecord[]
  team: 'home' | 'away'
  teamColor: string
  activeId: string | null
  hoveredId: string | null
  onSeek: (id: string) => void
  onHover: (id: string | null) => void
  ariaLabel: string
  locale: Locale
}) {
  return (
    <svg viewBox={`0 0 ${PW} ${PH}`} role="img" aria-label={ariaLabel} className="tw-pitch-svg">
      <PitchBase prefix="twShot" />
      <text
        x={team === 'home' ? PW - PPAD - 10 : PPAD + 10}
        y={PPAD + 22}
        textAnchor={team === 'home' ? 'end' : 'start'}
        fontSize="15"
        fontWeight="700"
        fill="rgba(226,242,232,0.68)"
        fontFamily="DM Sans, sans-serif"
        style={{ pointerEvents: 'none' }}
      >
        {team === 'home' ? L(locale, 'Attacking goal →', 'Portería atacada →') : L(locale, '← Attacking goal', '← Portería atacada')}
      </text>
      {shots.map((shot) => {
        const cx = toX(shot.x)
        const cy = toY(shot.y)
        const accent = shotOutcomeAccent(shot.outcome, teamColor)
        const isActive = activeId === shot.event.id
        const isHovered = hoveredId === shot.event.id
        const r = shot.outcome === 'goal' ? 17 : 14
        return (
          <g
            key={shot.event.id}
            className="tw-shot-marker"
            transform={`translate(${cx},${cy})`}
            role="button"
            tabIndex={0}
            aria-label={`${shot.event.minute}' ${shot.event.playerName} — ${shotOutcomeLabel(shot.outcome, locale)}`}
            aria-pressed={isActive}
            onClick={(e) => {
              e.stopPropagation()
              onSeek(shot.event.id)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.stopPropagation()
                onSeek(shot.event.id)
              }
            }}
            onMouseEnter={() => onHover(shot.event.id)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(shot.event.id)}
            onBlur={() => onHover(null)}
          >
            {(isActive || isHovered) && <circle r={r + 11} fill="none" stroke={isActive ? '#38bdf8' : 'rgba(248,250,252,0.55)'} strokeWidth={isActive ? 3 : 1.8} />}
            {shot.outcome === 'goal' ? <circle r={r + 8} fill={accent} opacity="0.2" /> : null}
            {shot.outcome === 'goal' ? (
              <>
                <circle r={r} fill={accent} stroke="#f8fafc" strokeWidth="2.6" />
                <path d={`M ${-r * 0.42} 0 L ${-r * 0.1} ${r * 0.34} L ${r * 0.48} ${-r * 0.34}`} fill="none" stroke="#07130e" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : shot.outcome === 'saved' ? (
              <>
                <circle r={r} fill="#f59e0b" stroke="#1b1607" strokeWidth="2.2" />
                <circle r={r * 0.34} fill="#1b1607" />
              </>
            ) : shot.outcome === 'blocked' ? (
              <rect x={-r * 0.86} y={-r * 0.86} width={r * 1.72} height={r * 1.72} rx="4" transform="rotate(45)" fill="#94a3b8" stroke="rgba(10,18,24,0.75)" strokeWidth="2.2" />
            ) : (
              <>
                <circle r={r} fill="rgba(8,14,18,0.55)" stroke={accent} strokeWidth="2.6" strokeDasharray="5 4" />
                <circle r={r * 0.22} fill={accent} />
              </>
            )}
            <text
              y={-r - 10}
              textAnchor="middle"
              fontSize="16"
              fontWeight="800"
              fill={accent}
              fontFamily="DM Sans, sans-serif"
              stroke="rgba(7,18,13,0.9)"
              strokeWidth="4"
              paintOrder="stroke"
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              {shot.event.minute}'
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export const ShotMap = defineComponent({
  name: 'ShotMap',
  description: 'Interactive pitch showing every recorded shot for one team up to the current analysis cutoff (goals, saves, blocked and off-target), with outcome markers, summary counts and clickable shots that open the focused historical inspection. Use it for the chance-creation investigation.',
  props: z.object({
    title: z.string().describe('Short title for the shot map section'),
    team: z.enum(['home', 'away']).optional().describe('Team whose shots are shown; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const teamColor = TEAM_COLORS[team]
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const summary = useMemo(() => getShotSummary(ws.data, team, analysisClock, scopeFrom), [ws.data, team, analysisClock, scopeFrom])
    const [hoveredId, setHoveredId] = useState<string | null>(null)
    const activeShot = summary.shots.find((s) => Math.abs(ws.time - s.timeSeconds) <= 3) ?? null
    const hoveredShot = hoveredId ? summary.shots.find((s) => s.event.id === hoveredId) ?? null : null
    const detailShot = hoveredShot ?? activeShot
    const teamName = ws.data[team].name
    const aria = L(locale, `Shot map for ${teamName}: ${summary.total} recorded shots, ${summary.goals} goals`, `Mapa de tiros de ${teamName}: ${summary.total} tiros registrados, ${summary.goals} goles`)

    return (
      <section className="tw-section tw-panel tw-shot-map">
        <SectionHead title={props.title} meta={L(locale, `Recorded shots · ${formatClock(analysisClock)}`, `Tiros registrados · ${formatClock(analysisClock)}`)} />
        <div className="tw-pitch-wrap">
          <ShotMapSvg
            shots={summary.shots}
            team={team}
            teamColor={teamColor}
            activeId={activeShot?.event.id ?? null}
            hoveredId={hoveredId}
            onSeek={(id) => ws.seekEvent(id)}
            onHover={setHoveredId}
            ariaLabel={aria}
            locale={locale}
          />
        </div>
        <div className="tw-shot-stats" aria-label={L(locale, 'Shot summary', 'Resumen de tiros')}>
          <span><b>{summary.total}</b><small>{L(locale, 'Recorded shots', 'Tiros registrados')}</small></span>
          <span><b>{summary.onTarget}</b><small>{L(locale, 'On target', 'A puerta')}</small></span>
          <span><b>{summary.goals}</b><small>{L(locale, 'Goals', 'Goles')}</small></span>
          <span><b>{summary.conversion}%</b><small>{L(locale, 'Conversion', 'Acierto')}</small></span>
        </div>
        <div className="tw-shot-bar">
          <div className="tw-pitch-legend">
            {(['goal', 'saved', 'blocked', 'off-target'] as ShotOutcome[]).map((outcome) => (
              <span key={outcome} className="tw-legend-item">
                <span className="tw-legend-mark" style={{ borderColor: shotOutcomeAccent(outcome, teamColor) }} />
                {shotOutcomeLabel(outcome, locale)}
              </span>
            ))}
          </div>
          <span className="tw-shot-detail">
            {detailShot
              ? `${formatClock(detailShot.timeSeconds)} · ${detailShot.event.playerName} — ${shotOutcomeLabel(detailShot.outcome, locale)}`
              : L(locale, 'Click a shot to inspect that moment.', 'Haz clic en un tiro para inspeccionar ese momento.')}
          </span>
        </div>
        <p className="tw-note">
          <InfoGlyph />
          <span>{L(locale, `Recorded shot events up to ${formatClock(analysisClock)}. Click a marker to inspect that shot's moment.`, `Eventos de tiro registrados hasta ${formatClock(analysisClock)}. Haz clic en un marcador para inspeccionar el momento de ese tiro.`)}</span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* ShotZones                                                           */
/* ------------------------------------------------------------------ */

export const ShotZones = defineComponent({
  name: 'ShotZones',
  description: 'Compact zone breakdown of a team’s recorded shots (central box, left/right of the box, outside the box) with segmented bars by outcome (goal, saved, blocked, off target). All numbers are calculated from recorded shot events up to the current clock. Use it alongside ShotMap for the chance-creation investigation.',
  props: z.object({
    title: z.string().describe('Short title for the shot-zone section'),
    team: z.enum(['home', 'away']).optional().describe('Team whose shots are broken down; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const teamColor = TEAM_COLORS[team]
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const summary = useMemo(() => getShotSummary(ws.data, team, analysisClock, scopeFrom), [ws.data, team, analysisClock, scopeFrom])
    const maxZone = Math.max(1, ...summary.zones.map((z) => z.total))

    const segments = (zoneId: ShotZoneId) => {
      const zone = summary.zones.find((z) => z.id === zoneId)
      if (!zone) return []
      return [
        { key: 'goal', count: zone.goals, color: teamColor === '#a855f7' ? '#c084fc' : '#34d399' },
        { key: 'saved', count: zone.saved, color: '#fbbf24' },
        { key: 'blocked', count: zone.blocked, color: '#94a3b8' },
        { key: 'off-target', count: zone.offTarget, color: 'rgba(203,213,225,0.32)' },
      ].filter((s) => s.count > 0)
    }

    return (
      <section className="tw-section tw-panel tw-shot-zones">
        <SectionHead title={props.title} meta={ws.data[team].short} />
        {summary.total === 0 ? (
          <p className="tw-empty">{L(locale, 'No recorded shots yet at this minute.', 'Aún no hay tiros registrados a este minuto.')}</p>
        ) : (
          <div className="tw-zone-list">
            {SHOT_ZONE_ORDER.map((zoneId) => {
              const zone = summary.zones.find((z) => z.id === zoneId)
              if (!zone) return null
              const parts = segments(zoneId)
              const label = shotZoneLabel(zoneId, locale)
              const detail = [
                zone.goals > 0 ? `${zone.goals} ${L(locale, zone.goals === 1 ? 'goal' : 'goals', zone.goals === 1 ? 'gol' : 'goles')}` : null,
                zone.saved > 0 ? `${zone.saved} ${L(locale, 'saved', zone.saved === 1 ? 'parado' : 'parados')}` : null,
                zone.blocked > 0 ? `${zone.blocked} ${L(locale, 'blocked', zone.blocked === 1 ? 'bloqueado' : 'bloqueados')}` : null,
                zone.offTarget > 0 ? `${zone.offTarget} ${L(locale, 'off target', 'fuera')}` : null,
              ].filter(Boolean).join(' · ')
              const aria = L(locale, `${label}: ${zone.total} ${zone.total === 1 ? 'shot' : 'shots'}${detail ? `, ${detail}` : ''}`, `${label}: ${zone.total} ${zone.total === 1 ? 'tiro' : 'tiros'}${detail ? `, ${detail}` : ''}`)
              return (
                <div key={zoneId} className={`tw-zone-row ${zone.total === 0 ? 'is-empty' : ''}`}>
                  <div className="tw-zone-top">
                    <span className="tw-zone-name">{label}</span>
                    <span className="tw-zone-count">{zone.total} {L(locale, zone.total === 1 ? 'shot' : 'shots', zone.total === 1 ? 'tiro' : 'tiros')}</span>
                  </div>
                  <div className="tw-zone-bar" role="img" aria-label={aria} style={{ width: `${(Math.max(zone.total, 0.6) / maxZone) * 100}%` }}>
                    {parts.length === 0 ? (
                      <span className="tw-zone-none" />
                    ) : (
                      parts.map((part) => (
                        <span key={part.key} style={{ width: `${(part.count / Math.max(1, zone.total)) * 100}%`, background: part.color }} />
                      ))
                    )}
                  </div>
                  <div className="tw-zone-detail">{detail || L(locale, 'No recorded shots', 'Sin tiros registrados')}</div>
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
              `Zones are relative to ${ws.data[team].short}’s attacking goal; bars share one scale and are segmented by outcome.`,
              `Las zonas son relativas a la portería atacada por ${ws.data[team].short}; las barras comparten escala y se dividen por resultado.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* MomentumChart                                                       */
/* ------------------------------------------------------------------ */

const MW = 820
const MH = 286
const MM = { left: 42, right: 16, top: 24, bottom: 38 }
const MIW = MW - MM.left - MM.right
const MIH = MH - MM.top - MM.bottom
const HOME_BAR = '#34d399'
const AWAY_BAR = '#c084fc'

export const MomentumChart = defineComponent({
  name: 'MomentumChart',
  description: 'Interactive territory-momentum chart in five-minute blocks computed from the 5 Hz tracking feed: positive bars mean Northbridge spend the block higher up the pitch, negative bars mean Riverside do. Shows possession share per block, the analysis cutoff and strongest spells; clicking a block inspects that moment. Use it for the momentum/territory investigation.',
  props: z.object({
    title: z.string().describe('Short title for the momentum chart'),
    team: z.enum(['home', 'away']).optional().describe('Team shown as the positive/upward side; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const focusTeam = props.team === 'away' ? 'away' : 'home'
    const posColor = focusTeam === 'home' ? HOME_BAR : AWAY_BAR
    const negColor = focusTeam === 'home' ? AWAY_BAR : HOME_BAR
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = useMemo(() => getMomentumAnalytics(ws.data, analysisClock, scopeFrom), [ws.data, analysisClock, scopeFrom])
    const bins = analytics.bins
    const maxAbs = Math.max(0.24, ...bins.map((b) => Math.abs(b.value)))
    const roundedMax = Math.ceil(maxAbs * 10) / 10
    const zeroY = MM.top + MIH / 2
    const colW = bins.length > 0 ? MIW / bins.length : MIW
    const barW = Math.max(8, colW * 0.58)
    const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
    const currentLabel = formatClock(analysisClock)

    const aria = L(
      locale,
      `Territory momentum by five-minute blocks up to ${currentLabel}: Northbridge ahead in ${analytics.homeAhead} of ${bins.length} blocks`,
      `Momento territorial por bloques de cinco minutos hasta ${currentLabel}: Northbridge por delante en ${analytics.homeAhead} de ${bins.length} bloques`,
    )

    return (
      <section className="tw-section tw-panel tw-momentum">
        <SectionHead title={props.title} meta={L(locale, `5-min blocks · ${currentLabel}`, `Bloques de 5 min · ${currentLabel}`)} />
        {bins.length === 0 ? (
          <p className="tw-empty">{L(locale, 'Not enough match time has been played yet.', 'Aún no se ha jugado suficiente tiempo.')}</p>
        ) : (
          <>
            <div className="tw-mom-wrap">
              <svg viewBox={`0 0 ${MW} ${MH}`} role="img" aria-label={aria} className="tw-mom-svg">
                <defs>
                  <linearGradient id="twMomUp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={posColor} stopOpacity="0.95" />
                    <stop offset="100%" stopColor={posColor} stopOpacity="1" />
                  </linearGradient>
                  <linearGradient id="twMomDown" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={negColor} stopOpacity="1" />
                    <stop offset="100%" stopColor={negColor} stopOpacity="0.95" />
                  </linearGradient>
                </defs>
                {[0.5, 1].map((frac) => (
                  <g key={frac}>
                    <line x1={MM.left} y1={zeroY - frac * (MIH / 2)} x2={MW - MM.right} y2={zeroY - frac * (MIH / 2)} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 5" />
                    <line x1={MM.left} y1={zeroY + frac * (MIH / 2)} x2={MW - MM.right} y2={zeroY + frac * (MIH / 2)} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 5" />
                  </g>
                ))}
                <line x1={MM.left} y1={zeroY} x2={MW - MM.right} y2={zeroY} stroke="rgba(203,213,225,0.38)" strokeWidth="1.4" />
                <text x={MM.left - 8} y={zeroY - 38} textAnchor="end" fontSize="14" fontWeight="700" fill={posColor} fontFamily="DM Sans, sans-serif">
                  +{roundedMax.toFixed(1)}
                </text>
                <text x={MM.left - 8} y={zeroY + 5} textAnchor="end" fontSize="14" fontWeight="600" fill="rgba(203,213,225,0.7)" fontFamily="DM Sans, sans-serif">
                  0
                </text>
                <text x={MM.left - 8} y={zeroY + 42} textAnchor="end" fontSize="14" fontWeight="700" fill={negColor} fontFamily="DM Sans, sans-serif">
                  −{roundedMax.toFixed(1)}
                </text>
                <text x={MM.left + 2} y={MM.top - 7} fontSize="13.5" fontWeight="600" fill="rgba(203,213,225,0.72)" fontFamily="DM Sans, sans-serif">
                  {L(locale, `↑ ${ws.data[posColor === HOME_BAR ? 'home' : 'away'].short} territory`, `↑ Territorio ${ws.data[posColor === HOME_BAR ? 'home' : 'away'].short}`)}
                </text>
                <text x={MW - MM.right - 2} y={MM.top - 7} textAnchor="end" fontSize="13.5" fontWeight="600" fill="rgba(203,213,225,0.72)" fontFamily="DM Sans, sans-serif">
                  {L(locale, `↓ ${ws.data[negColor === HOME_BAR ? 'home' : 'away'].short} territory`, `↓ Territorio ${ws.data[negColor === HOME_BAR ? 'home' : 'away'].short}`)}
                </text>
                {bins.map((bin) => {
                  const cx = MM.left + (bin.index + 0.5) * colW
                  const h = (Math.abs(bin.value) / roundedMax) * (MIH / 2)
                  const positive = bin.value >= 0
                  const y = positive ? zeroY - Math.max(h, 2) : zeroY
                  const barH = Math.max(h, 2)
                  const active = ws.time >= bin.startSeconds && ws.time < bin.endSeconds
                  const startLabel = Math.floor(bin.startSeconds / 60)
                  const read = L(
                    locale,
                    `${momentumBinLabel(bin)}: ${signed(bin.value)} territory momentum, ${focusTeam === 'home' ? bin.homePossession : 100 - bin.homePossession}% ${ws.data[focusTeam].short} possession, ${bin.homeShots + bin.awayShots} recorded shots`,
                    `${momentumBinLabel(bin)}: ${signed(bin.value)} momento territorial, ${focusTeam === 'home' ? bin.homePossession : 100 - bin.homePossession}% de posesión para ${ws.data[focusTeam].short}, ${bin.homeShots + bin.awayShots} tiros registrados`,
                  )
                  return (
                    <g
                      key={bin.index}
                      className={`tw-mom-bin ${active ? 'is-active' : ''}`}
                      role="button"
                      tabIndex={0}
                      aria-label={read}
                      onClick={() => ws.seekTime(bin.startSeconds + 30)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          ws.seekTime(bin.startSeconds + 30)
                        }
                      }}
                    >
                      <title>{read}</title>
                      <rect className="tw-mom-hit" x={MM.left + bin.index * colW + 1} y={MM.top} width={colW - 2} height={MIH} rx="6" fill={active ? 'rgba(56,189,248,0.09)' : 'transparent'} />
                      <rect
                        x={cx - barW / 2}
                        y={y}
                        width={barW}
                        height={barH}
                        rx="4"
                        fill={positive ? 'url(#twMomUp)' : 'url(#twMomDown)'}
                        opacity={active ? 1 : 0.86}
                      />
                      {bin.homeGoals + bin.awayGoals > 0 ? (
                        <circle cx={cx} cy={positive ? y - 7 : y + barH + 7} r="4.5" fill="#f8fafc" stroke="#0b1512" strokeWidth="1.5" />
                      ) : null}
                      {bin.startMinute % 15 === 0 ? (
                        <text
                          x={cx}
                          y={MH - MM.bottom + 24 + ((bin.startMinute / 15) % 2 === 0 ? 0 : 15)}
                          textAnchor="middle"
                          fontSize="14"
                          fontWeight={active ? 700 : 500}
                          fill={active ? '#e0f2fe' : 'rgba(203,213,225,0.66)'}
                          fontFamily="DM Sans, sans-serif"
                        >
                          {startLabel}'
                        </text>
                      ) : null}
                    </g>
                  )
                })}
                <line x1={clamp(MM.left + ((clamp(ws.time, scopeFrom, analysisClock) - scopeFrom) / Math.max(1, analysisClock - scopeFrom)) * MIW, MM.left, MW - MM.right)} y1={MM.top - 4} x2={clamp(MM.left + ((clamp(ws.time, scopeFrom, analysisClock) - scopeFrom) / Math.max(1, analysisClock - scopeFrom)) * MIW, MM.left, MW - MM.right)} y2={MM.top + MIH} stroke="#38bdf8" strokeWidth="1.6" strokeDasharray="4 4" opacity="0.7" />
              </svg>
            </div>
            <div className="tw-mom-summary">
              <span>
                <small>{L(locale, 'Blocks led', 'Bloques dominados')}</small>
                <b>{analytics.homeAhead} / {bins.length}</b>
              </span>
              <span>
                <small>{L(locale, 'Average momentum', 'Momento medio')}</small>
                <b>{signed(analytics.average)}</b>
              </span>
              <span>
                <small>{L(locale, 'Strongest spell', 'Mejor momento')}</small>
                <b>{analytics.strongestHome ? `${momentumBinLabel(analytics.strongestHome)} · ${signed(analytics.strongestHome.value)}` : '—'}</b>
              </span>
              <span>
                <small>{L(locale, 'Riverside’s best spell', 'Mejor momento rival')}</small>
                <b>{analytics.strongestAway ? `${momentumBinLabel(analytics.strongestAway)} · ${signed(analytics.strongestAway.value)}` : '—'}</b>
              </span>
            </div>
            <p className="tw-note">
              <InfoGlyph />
              <span>
                {L(
                  locale,
                  'Territory momentum is the average ball position per block mapped to [−1, 1] (+ Northbridge, − Riverside) from the 5 Hz feed. Click a block to inspect that moment.',
                  'El momento territorial es la posición media del balón por bloque en [−1, 1] (+ Northbridge, − Riverside) según el tracking a 5 Hz. Haz clic en un bloque para ir al minuto.',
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
/* TurnoverMap                                                         */
/* ------------------------------------------------------------------ */

function turnoverCellColor(count: number, maxCount: number, mode: 'lost' | 'won'): string {
  const intensity = maxCount > 0 ? count / maxCount : 0
  return mode === 'lost'
    ? `rgba(251, 146, 60, ${(0.14 + intensity * 0.62).toFixed(3)})`
    : `rgba(52, 211, 153, ${(0.14 + intensity * 0.6).toFixed(3)})`
}

export const TurnoverMap = defineComponent({
  name: 'TurnoverMap',
  description: 'Interactive pitch grid of possession changes computed from the 5 Hz feed for one team up to the current clock: where they lose the ball (Lost) and where they win it back (Won), with third shares. Clicking a cell inspects that real recorded possession change. Use it for the turnovers/transitions investigation.',
  props: z.object({
    title: z.string().describe('Short title for the turnover map'),
    team: z.enum(['home', 'away']).optional().describe('Team whose possession changes are shown; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = useMemo(() => getTurnoverAnalytics(ws.data, team, analysisClock, scopeFrom), [ws.data, team, analysisClock, scopeFrom])
    const [mode, setMode] = useState<'lost' | 'won'>('lost')
    const [selectedKey, setSelectedKey] = useState<string | null>(null)
    const side = analytics[mode]
    const cols = analytics.cols
    const rows = analytics.rows
    const cellW = PIW / cols
    const cellH = PIH / rows
    const selected: TurnoverCell | null = selectedKey
      ? side.cells.find((c) => `${c.col}:${c.row}` === selectedKey) ?? null
      : null
    const topThirdLabels = [L(locale, 'Defensive third', 'Tercio defensivo'), L(locale, 'Middle third', 'Tercio medio'), L(locale, 'Attacking third', 'Tercio ofensivo')]
    const ownGoalSide = team === 'home' ? L(locale, 'left', 'izquierda') : L(locale, 'right', 'derecha')
    const teamName = ws.data[team].name
    const modeLabel = mode === 'lost' ? L(locale, 'lost possessions', 'pérdidas de posesión') : L(locale, 'recoveries', 'recuperaciones')
    const aria = L(locale, `Turnover grid for ${teamName}: ${side.total} ${modeLabel} up to ${formatClock(analysisClock)}`, `Mapa de pérdidas de ${teamName}: ${side.total} ${modeLabel} hasta ${formatClock(analysisClock)}`)

    return (
      <section className="tw-section tw-panel tw-turnover-map">
        <SectionHead title={props.title} meta={L(locale, `Up to ${formatClock(analysisClock)}`, `Hasta ${formatClock(analysisClock)}`)} />
        <div className="tw-turnover-controls">
          <div className="tw-segmented" role="group" aria-label={L(locale, 'Possession change type', 'Tipo de cambio de posesión')}>
            <button type="button" className={`tw-toggle ${mode === 'lost' ? 'is-on' : ''}`} aria-pressed={mode === 'lost'} onClick={() => { setMode('lost'); setSelectedKey(null) }}>
              {L(locale, 'Lost', 'Pérdidas')}
            </button>
            <button type="button" className={`tw-toggle ${mode === 'won' ? 'is-on' : ''}`} aria-pressed={mode === 'won'} onClick={() => { setMode('won'); setSelectedKey(null) }}>
              {L(locale, 'Won back', 'Recuperadas')}
            </button>
          </div>
          <div className="tw-turnover-ramp" aria-hidden="true">
            <span>{L(locale, 'Fewer', 'Menos')}</span>
            <i className="low" />
            <i className="mid" />
            <i className="high" />
            <span>{L(locale, 'More', 'Más')}</span>
          </div>
        </div>
        <div className="tw-pitch-wrap">
          <svg viewBox={`0 0 ${PW} ${PH}`} role="img" aria-label={aria} className="tw-pitch-svg">
            <PitchBase prefix="twTurn" />
            {side.cells.map((cell) => {
              const x = PPAD + cell.col * cellW
              const y = PPAD + cell.row * cellH
              const key = `${cell.col}:${cell.row}`
              const isSelected = selectedKey === key
              const time = formatClock(cell.sampleTimeSeconds)
              const label = L(locale, `${cell.count} ${modeLabel} in this zone · jump to ${time}`, `${cell.count} ${modeLabel} en esta zona · ir a ${time}`)
              return (
                <g
                  key={key}
                  className="tw-turnover-cell"
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onClick={() => {
                    setSelectedKey(key)
                    ws.seekTime(cell.sampleTimeSeconds)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedKey(key)
                      ws.seekTime(cell.sampleTimeSeconds)
                    }
                  }}
                >
                  <title>{label}</title>
                  <rect
                    x={x + 1.5}
                    y={y + 1.5}
                    width={cellW - 3}
                    height={cellH - 3}
                    rx="7"
                    fill={turnoverCellColor(cell.count, side.maxCount, mode)}
                    stroke={isSelected ? '#f8fafc' : 'rgba(8,20,14,0.35)'}
                    strokeWidth={isSelected ? 2.6 : 1}
                  />
                  {cell.count >= 2 ? (
                    <text x={x + cellW / 2} y={y + cellH / 2 + 6} textAnchor="middle" fontSize="17" fontWeight="800" fill="#f8fafc" fontFamily="DM Sans, sans-serif" style={{ pointerEvents: 'none', userSelect: 'none' }}>
                      {cell.count}
                    </text>
                  ) : null}
                </g>
              )
            })}
            {side.total === 0 ? (
              <g style={{ pointerEvents: 'none' }}>
                <rect x={PW / 2 - 190} y={PH / 2 - 24} width="380" height="48" rx="10" fill="rgba(7,13,17,0.82)" stroke="rgba(148,163,184,0.25)" />
                <text x={PW / 2} y={PH / 2 + 5} textAnchor="middle" fontSize="15.5" fontWeight="600" fill="#dbe4ec" fontFamily="DM Sans, sans-serif">
                  {L(locale, 'Not enough possession changes yet', 'Aún no hay suficientes cambios de posesión')}
                </text>
              </g>
            ) : null}
          </svg>
        </div>
        <div className="tw-third-bars" aria-label={L(locale, 'Possession changes by third', 'Cambios de posesión por tercio')}>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="tw-third-row">
              <span className="tw-third-label">{topThirdLabels[idx]}</span>
              <span className="tw-third-track"><span className={`tw-third-fill ${mode}`} style={{ width: `${side.thirdShares[idx]}%` }} /></span>
              <span className="tw-third-value">{side.thirdShares[idx]}%</span>
            </div>
          ))}
        </div>
        <div className="tw-turnover-foot">
          {selected ? (
            <span className="tw-turnover-selected">
              <b>{selected.share}%</b> {L(locale, `of ${modeLabel} · ${selected.count} in this zone · clock ${formatClock(selected.sampleTimeSeconds)}`, `de ${modeLabel} · ${selected.count} en esta zona · minuto ${formatClock(selected.sampleTimeSeconds)}`)}
            </span>
          ) : (
            <span>{L(locale, 'Click a zone to inspect a recorded possession change.', 'Haz clic en una zona para inspeccionar un cambio de posesión registrado.')}</span>
          )}
        </div>
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Possession changes from the 5 Hz feed up to ${formatClock(analysisClock)}; thirds are measured from ${ws.data[team].short}’s own goal (on the ${ownGoalSide}).`,
              `Cambios de posesión del tracking a 5 Hz hasta ${formatClock(analysisClock)}; los tercios se miden desde la portería de ${ws.data[team].short} (a la ${ownGoalSide}).`,
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* PlayerImpact                                                        */
/* ------------------------------------------------------------------ */

const IMPACT_METRICS = {
  rating: {
    en: 'Rating', es: 'Valoración',
    helpEn: 'Overall performance rating at the investigation clock.', helpEs: 'Valoración global de rendimiento en el minuto de la investigación.',
    format: (v: number) => v.toFixed(1),
  },
  passes: {
    en: 'Passes', es: 'Pases',
    helpEn: 'Completed passes up to the investigation clock.', helpEs: 'Pases completados hasta el minuto de la investigación.',
    format: (v: number) => String(Math.round(v)),
  },
  progressivePasses: {
    en: 'Progressive passes', es: 'Pases progresivos',
    helpEn: 'Progressive passes completed up to the investigation clock.', helpEs: 'Pases progresivos completados hasta el minuto de la investigación.',
    format: (v: number) => String(Math.round(v)),
  },
  duelsWon: {
    en: 'Duels won', es: 'Duelos ganados',
    helpEn: 'Duels won up to the investigation clock.', helpEs: 'Duelos ganados hasta el minuto de la investigación.',
    format: (v: number) => String(Math.round(v)),
  },
  distanceKm: {
    en: 'Distance', es: 'Distancia',
    helpEn: 'Distance covered in kilometres at the investigation clock.', helpEs: 'Distancia recorrida en kilómetros en el minuto de la investigación.',
    format: (v: number) => `${v.toFixed(1)} km`,
  },
} as const

type ImpactMetric = keyof typeof IMPACT_METRICS
const IMPACT_METRIC_ORDER: ImpactMetric[] = ['rating', 'passes', 'progressivePasses', 'duelsWon', 'distanceKm']

export const PlayerImpact = defineComponent({
  name: 'PlayerImpact',
  description: 'Interactive player-impact ranking for two or three players on one live metric (rating, passes, progressive passes, duels won or distance covered). Bars are computed from the match provider at the current clock; the coach can switch metrics inside the component without re-calling the model, and clicking a player selects them (syncing PlayerFocus). Use it for the player-impact investigation.',
  props: z.object({
    playerIds: z.array(z.string()).describe('Two or three player ids to compare, e.g. ["h6", "h7", "h8"]'),
    metric: z.enum(['rating', 'passes', 'progressivePasses', 'duelsWon', 'distanceKm']).optional().describe('Initial metric shown; defaults to rating'),
    title: z.string().optional().describe('Optional section title'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    // During OpenUI streaming a partial program can briefly pass an empty metric; stay on a valid key.
    const initialMetric: ImpactMetric = props.metric && props.metric in IMPACT_METRICS ? props.metric : 'rating'
    const [metric, setMetric] = useState<ImpactMetric>(initialMetric)
    const safeMetric: ImpactMetric = metric in IMPACT_METRICS ? metric : initialMetric
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const rows = useMemo(() => {
      return (props.playerIds ?? [])
        .slice(0, 4)
        .map((id) => {
          const player = ws.match.getPlayer(id)
          const stats = ws.match.getPlayerMetrics(id, analysisClock, scopeFrom)
          if (!player || !stats) return null
          const value = stats[safeMetric]
          if (typeof value !== 'number' || !Number.isFinite(value)) return null
          return { id, player, value }
        })
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name))
    }, [props.playerIds, ws, safeMetric, analysisClock, scopeFrom])
    const maxValue = Math.max(1, ...rows.map((r) => r.value))
    const copy = IMPACT_METRICS[safeMetric]

    return (
      <section className="tw-section tw-panel tw-player-impact">
        <SectionHead title={props.title || L(locale, 'Player impact ranking', 'Ranking de impacto')} meta={L(locale, `Snapshot · ${formatClock(analysisClock)}`, `Instantánea · ${formatClock(analysisClock)}`)} />
        <div className="tw-impact-tabs" role="group" aria-label={L(locale, 'Choose a metric', 'Elige una métrica')}>
          {IMPACT_METRIC_ORDER.map((id) => {
            const item = IMPACT_METRICS[id]
            const active = id === safeMetric
            return (
              <button key={id} type="button" className={`tw-impact-tab ${active ? 'is-on' : ''}`} aria-pressed={active} onClick={() => setMetric(id)}>
                {L(locale, item.en, item.es)}
              </button>
            )
          })}
        </div>
        {rows.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No valid players selected for this comparison.', 'No hay jugadores válidos para esta comparación.')}</p>
        ) : (
          <div className="tw-impact-list">
            {rows.map((row, idx) => {
              const isSelected = ws.selectedPlayerId === row.id
              const width = clamp((row.value / maxValue) * 100, row.value > 0 ? 5 : 0, 100)
              const teamColor = TEAM_COLORS[row.player.team]
              const aria = L(
                locale,
                `${row.player.name}: ${copy.format(row.value)} ${L(locale, copy.en.toLowerCase(), copy.es.toLowerCase())}`,
                `${row.player.name}: ${copy.format(row.value)} ${copy.es.toLowerCase()}`,
              )
              return (
                <button
                  key={row.id}
                  type="button"
                  className={`tw-impact-row ${isSelected ? 'is-selected' : ''}`}
                  aria-pressed={isSelected}
                  aria-label={aria}
                  onClick={() => ws.setSelectedPlayer(row.id)}
                >
                  <span className="tw-impact-rank">{idx + 1}</span>
                  <span className="tw-impact-player">
                    <span className="tw-shirt" style={{ background: teamColor }}>{row.player.number}</span>
                    <span className="tw-impact-name">
                      <strong>{row.player.name}</strong>
                      <small>{roleLabel(locale, row.player.role)} · {ws.data[row.player.team].short}</small>
                    </span>
                  </span>
                  <span className="tw-impact-bar-area">
                    <span className="tw-impact-track" aria-hidden="true">
                      <span className="tw-impact-fill" style={{ width: `${width}%`, background: teamColor }} />
                    </span>
                    <span className="tw-impact-value">{copy.format(row.value)}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(locale, `${copy.helpEn} Switch metrics above without regenerating the workspace; click a player to sync PlayerFocus.`, `${copy.helpEs} Cambia de métrica arriba sin regenerar el workspace; haz clic en un jugador para sincronizar PlayerFocus.`)}
          </span>
        </p>
      </section>
    )
  },
})


/* ------------------------------------------------------------------ */
/* XgDistribution                                                      */
/* ------------------------------------------------------------------ */

export const XgDistribution = defineComponent({
  name: 'XgDistribution',
  description: 'Interactive xG distribution for the team’s recorded shots: horizontal bars per shot from a documented deterministic distance-based xG model, outcome colours, total xG and best chance. Clicking a bar inspects that shot. Use it alongside ShotMap and ShotZones for the chance-creation investigation.',
  props: z.object({
    title: z.string().describe('Short title for the xG distribution section'),
    team: z.enum(['home', 'away']).optional().describe('Team whose recorded shots are shown; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const teamColor = TEAM_COLORS[team]
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const summary = useMemo(() => getShotSummary(ws.data, team, analysisClock, scopeFrom), [ws.data, team, analysisClock, scopeFrom])
    const rows = useMemo(
      () => getShotXgList(summary.shots, team).sort((a, b) => b.xg - a.xg || a.shot.timeSeconds - b.shot.timeSeconds),
      [summary.shots, team],
    )
    const total = totalShotXg(summary.shots, team)
    const maxXg = Math.max(0.05, ...rows.map((r) => r.xg))
    const best = rows[0]
    const average = rows.length > 0 ? total / rows.length : 0

    return (
      <section className="tw-section tw-panel tw-xg">
        <SectionHead
          title={props.title}
          meta={L(locale, `Distance-based xG · ${formatClock(analysisClock)}`, `xG por distancia · ${formatClock(analysisClock)}`)}
        />
        {rows.length === 0 ? (
          <p className="tw-empty">{L(locale, 'No recorded shots yet at this minute.', 'Aún no hay tiros registrados a este minuto.')}</p>
        ) : (
          <>
            <div className="tw-xg-stats">
              <span>
                <small>{L(locale, 'Total xG (recorded shots)', 'xG total (tiros registrados)')}</small>
                <b>{total.toFixed(2)}</b>
              </span>
              <span>
                <small>{L(locale, 'Best chance', 'Mejor ocasión')}</small>
                <b>{best ? `${best.xg.toFixed(2)} · ${best.shot.event.playerName} ${best.shot.event.minute}'` : '—'}</b>
              </span>
              <span>
                <small>{L(locale, 'Average per shot', 'Media por tiro')}</small>
                <b>{average.toFixed(2)}</b>
              </span>
            </div>
            <div className="tw-xg-list">
              {rows.map(({ shot, xg }) => {
                const active = Math.abs(ws.time - shot.timeSeconds) <= 3
                const accent = shotOutcomeAccent(shot.outcome, teamColor)
                const label = L(
                  locale,
                  `${shot.event.minute}' ${shot.event.playerName}: ${xg.toFixed(2)} xG, ${shotOutcomeLabel(shot.outcome, locale)}`,
                  `${shot.event.minute}' ${shot.event.playerName}: ${xg.toFixed(2)} xG, ${shotOutcomeLabel(shot.outcome, locale)}`,
                )
                return (
                  <button
                    key={shot.event.id}
                    type="button"
                    className={`tw-xg-row ${active ? 'is-active' : ''}`}
                    aria-label={label}
                    aria-pressed={active}
                    title={L(locale, `Inspect ${formatClock(shot.timeSeconds)}`, `Inspeccionar ${formatClock(shot.timeSeconds)}`)}
                    onClick={() => ws.seekEvent(shot.event.id)}
                  >
                    <span className="tw-xg-meta">
                      <strong>{shot.event.minute}' {shot.event.playerName}</strong>
                      <small style={{ color: accent }}>{shotOutcomeLabel(shot.outcome, locale)}</small>
                    </span>
                    <span className="tw-xg-track" aria-hidden="true">
                      <span className="tw-xg-fill" style={{ width: `${clamp((xg / maxXg) * 100, xg > 0 ? 5 : 0, 100)}%`, background: accent }} />
                    </span>
                    <span className="tw-xg-value">{xg.toFixed(2)} <small>xG</small></span>
                  </button>
                )
              })}
            </div>
            <p className="tw-note">
              <InfoGlyph />
              <span>
                {L(
                  locale,
                  `xG is estimated from shot distance with a documented deterministic model (0.02–0.75 per recorded shot up to ${formatClock(analysisClock)}); it is not the full-match xG total. Click a bar to inspect that moment.`,
                  `El xG se estima desde la distancia del tiro con un modelo determinista documentado (0,02–0,75 por tiro registrado hasta ${formatClock(analysisClock)}); no es el total de xG del partido completo. Haz clic en una barra para inspeccionar ese momento.`,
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
/* TerritoryHeatmap                                                    */
/* ------------------------------------------------------------------ */

function territoryControlColor(homeShare: number): string {
  const away: [number, number, number] = [168, 85, 247]
  const neutral: [number, number, number] = [71, 85, 105]
  const home: [number, number, number] = [16, 185, 129]
  const t = clamp(homeShare, 0, 100)
  const from = t <= 50 ? away : neutral
  const to = t <= 50 ? neutral : home
  const k = t <= 50 ? t / 50 : (t - 50) / 50
  const mix = from.map((c, i) => Math.round(c + (to[i] - c) * k))
  return `rgb(${mix[0]},${mix[1]},${mix[2]})`
}

export const TerritoryHeatmap = defineComponent({
  name: 'TerritoryHeatmap',
  description: 'Interactive territorial control heatmap: a 5 by 3 grid over the pitch showing the share of tracked on-ball time controlled by Northbridge (emerald) vs Riverside (violet) in every zone, computed from the 5 Hz feed up to the current clock. Clicking a zone inspects a tracked moment there. Use it as the primary view for the territory investigation.',
  props: z.object({
    title: z.string().describe('Short title for the territorial control map'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = useMemo(() => getTerritoryControl(ws.data, analysisClock, scopeFrom), [ws.data, analysisClock, scopeFrom])
    const [selectedKey, setSelectedKey] = useState<string | null>(null)
    const cellW = PIW / analytics.cols
    const cellH = PIH / analytics.rows
    const selected = selectedKey ? analytics.zones.find((z) => `${z.col}:${z.row}` === selectedKey) ?? null : null
    const homeName = ws.data.home.short
    const awayName = ws.data.away.short

    return (
      <section className="tw-section tw-panel tw-territory-heat">
        <SectionHead
          title={props.title}
          meta={L(locale, `Up to ${formatClock(analysisClock)} · ${homeName} ${analytics.overallHomeShare}%`, `Hasta ${formatClock(analysisClock)} · ${homeName} ${analytics.overallHomeShare}%`)}
        />
        <div className="tw-pitch-wrap">
          <svg
            viewBox={`0 0 ${PW} ${PH}`}
            role="img"
            aria-label={L(
              locale,
              `Territorial control heatmap up to ${formatClock(analysisClock)}: ${homeName} control ${analytics.overallHomeShare}% of tracked on-ball time`,
              `Mapa de calor de control territorial hasta ${formatClock(analysisClock)}: ${homeName} controla el ${analytics.overallHomeShare}% del tiempo con balón`,
            )}
            className="tw-pitch-svg"
          >
            <PitchBase prefix="twTerr" />
            {analytics.zones.map((zone) => {
              const x = PPAD + zone.col * cellW
              const y = PPAD + zone.row * cellH
              const key = `${zone.col}:${zone.row}`
              const isSelected = selectedKey === key
              const share = zone.homeShare
              const label = share == null
                ? L(locale, 'No tracked possession samples in this zone', 'Sin muestras de posesión en esta zona')
                : L(
                    locale,
                    `${share}% ${homeName} control in this zone · jump to ${formatClock(zone.sampleTimeSeconds)}`,
                    `${share}% de control de ${homeName} en esta zona · ir a ${formatClock(zone.sampleTimeSeconds)}`,
                  )
              return (
                <g
                  key={key}
                  className="tw-territory-cell"
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onClick={() => {
                    setSelectedKey(key)
                    ws.seekTime(zone.sampleTimeSeconds)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedKey(key)
                      ws.seekTime(zone.sampleTimeSeconds)
                    }
                  }}
                >
                  <title>{label}</title>
                  <rect
                    x={x + 2}
                    y={y + 2}
                    width={cellW - 4}
                    height={cellH - 4}
                    rx="10"
                    fill={share == null ? 'rgba(15,23,42,0.4)' : territoryControlColor(share)}
                    fillOpacity={share == null ? 1 : 0.76}
                    stroke={isSelected ? '#f8fafc' : 'rgba(8,20,14,0.4)'}
                    strokeWidth={isSelected ? 3 : 1.2}
                  />
                  {share != null ? (
                    <text
                      x={x + cellW / 2}
                      y={y + cellH / 2 + 7}
                      textAnchor="middle"
                      fontSize="24"
                      fontWeight="800"
                      fill="#f8fafc"
                      stroke="rgba(7,13,17,0.55)"
                      strokeWidth="4"
                      paintOrder="stroke"
                      fontFamily="DM Sans, sans-serif"
                      style={{ pointerEvents: 'none', userSelect: 'none' }}
                    >
                      {share}%
                    </text>
                  ) : null}
                </g>
              )
            })}
          </svg>
        </div>
        <div className="tw-terr-scale">
          <span className="tw-terr-end">{L(locale, `${awayName} control`, `Control ${awayName}`)}</span>
          <span className="tw-terr-ramp" aria-hidden="true" />
          <span className="tw-terr-mid">50%</span>
          <span className="tw-terr-ramp" aria-hidden="true" />
          <span className="tw-terr-end">{L(locale, `${homeName} control`, `Control ${homeName}`)}</span>
        </div>
        <div className="tw-turnover-foot">
          {selected && selected.homeShare != null ? (
            <span className="tw-turnover-selected">
              <b>{selected.homeShare}%</b>{' '}
              {L(
                locale,
                `${homeName} control in this zone (${selected.samples} tracked samples) · clock ${formatClock(selected.sampleTimeSeconds)}`,
                `de control de ${homeName} en esta zona (${selected.samples} muestras de tracking) · minuto ${formatClock(selected.sampleTimeSeconds)}`,
              )}
            </span>
          ) : (
            <span>{L(locale, 'Click a zone to inspect a tracked moment there.', 'Haz clic en una zona para inspeccionar un momento registrado allí.')}</span>
          )}
        </div>
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Share of tracked on-ball time controlled by each team across 15 pitch zones, from the 5 Hz feed up to ${formatClock(analysisClock)}. 50% means balanced control.`,
              `Porcentaje del tiempo con balón controlado por cada equipo en 15 zonas del campo, según el tracking a 5 Hz hasta ${formatClock(analysisClock)}. El 50% indica control equilibrado.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})

/* ------------------------------------------------------------------ */
/* PassNetwork                                                         */
/* ------------------------------------------------------------------ */

export const PassNetwork = defineComponent({
  name: 'PassNetwork',
  description: 'Interactive pass network for one team: player nodes at their average tracked positions, linked by inferred pass frequency from consecutive ball carriers in the 5 Hz feed (line thickness = number of links). Clicking a player selects them and syncs PlayerFocus. Use it together with PlayerImpact (progressive passes) for the midfield investigation.',
  props: z.object({
    title: z.string().describe('Short title for the pass-network section'),
    team: z.enum(['home', 'away']).optional().describe('Team whose pass network is shown; defaults to home (Northbridge FC)'),
  }),
  component: ({ props }) => {
    const ws = useWorkspace()
    const locale = ws.locale
    const team = props.team === 'away' ? 'away' : 'home'
    const teamColor = TEAM_COLORS[team]
    const teamBright = team === 'home' ? '#6ee7b7' : '#d8b4fe'
    const analysisClock = ws.scope?.toSeconds ?? ws.referenceTime ?? ws.time
    const scopeFrom = ws.scope?.fromSeconds ?? 0
    const analytics = useMemo(() => getPassNetwork(ws.data, team, analysisClock, scopeFrom), [ws.data, team, analysisClock, scopeFrom])
    const maxCount = Math.max(1, analytics.edges[0]?.count ?? 1)
    const visibleEdges = analytics.edges.slice(0, 14)
    const nodeById = new Map(analytics.nodes.map((n) => [n.id, n]))
    const selectedId = ws.selectedPlayerId
    const topLinks = visibleEdges.slice(0, 4)
    const teamName = ws.data[team].name

    const playerName = (id: string) => ws.match.getPlayer(id)?.name ?? id

    return (
      <section className="tw-section tw-panel tw-pass-network">
        <SectionHead
          title={props.title}
          meta={L(locale, `Inferred links · ${formatClock(analysisClock)}`, `Enlaces inferidos · ${formatClock(analysisClock)}`)}
        />
        <div className="tw-pitch-wrap">
          <svg
            viewBox={`0 0 ${PW} ${PH}`}
            role="img"
            aria-label={L(
              locale,
              `Pass network for ${teamName}: ${analytics.totalLinks} inferred ball links between team-mates up to ${formatClock(analysisClock)}`,
              `Red de pases de ${teamName}: ${analytics.totalLinks} enlaces inferidos entre compañeros hasta ${formatClock(analysisClock)}`,
            )}
            className="tw-pitch-svg"
          >
            <PitchBase prefix="twPass" />
            <g style={{ pointerEvents: 'none' }}>
              {visibleEdges.map((edge) => {
                const from = nodeById.get(edge.from)
                const to = nodeById.get(edge.to)
                if (!from || !to) return null
                const weight = edge.count / maxCount
                return (
                  <line
                    key={`${edge.from}>${edge.to}`}
                    x1={toX(from.x)}
                    y1={toY(from.y)}
                    x2={toX(to.x)}
                    y2={toY(to.y)}
                    stroke={teamBright}
                    strokeWidth={1.8 + weight * 4.8}
                    strokeLinecap="round"
                    opacity={0.28 + weight * 0.5}
                  />
                )
              })}
            </g>
            {analytics.nodes.map((node) => {
              const player = ws.match.getPlayer(node.id)
              if (!player) return null
              const cx = toX(node.x)
              const cy = toY(node.y)
              const isSelected = selectedId === node.id
              const topContributor = node.passes >= Math.max(...analytics.nodes.map((n) => n.passes)) * 0.85
              const r = topContributor ? 22 : 19
              const label = L(
                locale,
                `${player.name}, ${roleLabel(locale, player.role)}: ${node.passes} inferred pass links`,
                `${player.name}, ${roleLabel(locale, player.role)}: ${node.passes} enlaces de pase inferidos`,
              )
              return (
                <g
                  key={node.id}
                  className="tw-pass-node"
                  transform={`translate(${cx},${cy})`}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  aria-pressed={isSelected}
                  onClick={(e) => {
                    e.stopPropagation()
                    ws.setSelectedPlayer(node.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      ws.setSelectedPlayer(node.id)
                    }
                  }}
                >
                  <title>{label}</title>
                  {isSelected ? <circle r={r + 8} fill="none" stroke="#38bdf8" strokeWidth="3" /> : null}
                  <circle r={r} fill={teamColor} stroke={isSelected ? '#f8fafc' : teamBright} strokeWidth={isSelected ? 2.6 : 2} />
                  <circle r={r - 5} fill="rgba(255,255,255,0.08)" />
                  <text
                    y="5.5"
                    textAnchor="middle"
                    fontSize="15.5"
                    fontWeight="800"
                    fill="#ffffff"
                    fontFamily="DM Sans, sans-serif"
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {player.number}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
        {topLinks.length > 0 ? (
          <div className="tw-pass-links" aria-label={L(locale, 'Most frequent inferred links', 'Enlaces inferidos más frecuentes')}>
            {topLinks.map((edge) => (
              <span key={`${edge.from}>${edge.to}`} className="tw-pass-link">
                <b>{playerName(edge.from).split(' ').slice(-1)[0]}</b> → <b>{playerName(edge.to).split(' ').slice(-1)[0]}</b>
                <small>{edge.count}</small>
              </span>
            ))}
          </div>
        ) : null}
        <p className="tw-note">
          <InfoGlyph />
          <span>
            {L(
              locale,
              `Pass links are inferred from consecutive ball carriers in the 5 Hz tracking feed up to ${formatClock(analysisClock)}; node positions are average tracked positions and line thickness shows link frequency. Click a player to sync PlayerFocus.`,
              `Los enlaces de pase se infieren de portadores consecutivos del balón en el tracking a 5 Hz hasta ${formatClock(analysisClock)}; las posiciones son la media del tracking y el grosor indica la frecuencia. Haz clic en un jugador para sincronizar PlayerFocus.`,
            )}
          </span>
        </p>
      </section>
    )
  },
})
