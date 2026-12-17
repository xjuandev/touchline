import { ArrowLeft, Bookmark, Database } from 'lucide-react'
import { matchData } from '../data/match'
import { formatClock, scoreAtTime } from '../lib/match-state'
import { SHELL_COPY } from '../lib/shell-copy'
import type { Locale } from '../lib/i18n'
import { TeamCrest } from './TeamCrest'

export type HeaderStatusKind = 'live' | 'review' | 'paused' | 'half-time' | 'full-time'

interface AppHeaderProps {
  /** Clock displayed in the header: static analysis cutoff in analysis, match clock in the live room. */
  time: number
  /** Timestamp used for the score and half label (processed data in the live room). */
  scoreTime?: number
  /** Preformatted match clock (regular MM:SS, 45+N, 90+N, HT or FT). */
  clockLabel?: string
  /** Separate regulation clock and elapsed added time for stoppage periods. */
  clockParts?: { regulation: string; added: string | null }
  /** Complete localized status line next to the clock (e.g. LIVE · 2ND HALF, FT · FINALIZED). */
  statusText?: string
  statusKind?: HeaderStatusKind
  live?: boolean
  /** Historical replay mode in the Live Match room (pitch is not following the live edge). */
  review?: boolean
  /** Static analysis period label (from–to); when present the header shows this instead of a clock. */
  analysisPeriod?: string
  workspaceOpen: boolean
  onBack: () => void
  locale: Locale
  onLocaleChange: (locale: Locale) => void
  savedOpen: boolean
  savedCount: number
  onToggleSaved: () => void
  datasetOpen: boolean
  onToggleDataset: () => void
}

export function AppHeader({ time, scoreTime, clockLabel, clockParts, statusText, statusKind, live = false, review = false, analysisPeriod, workspaceOpen, onBack, locale, onLocaleChange, savedOpen, savedCount, onToggleSaved, datasetOpen, onToggleDataset }: AppHeaderProps) {
  const copy = SHELL_COPY[locale]
  const scoreClock = scoreTime ?? time
  const [homeGoals, awayGoals] = scoreAtTime(matchData, scoreClock)
  const halfLabel = time < 45 * 60 ? copy.firstHalf : copy.secondHalf
  const clock = clockLabel ?? formatClock(time)
  const homeName = matchData.home.name
  const awayName = matchData.away.name

  return (
    <header className="app-topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <rect x="2.5" y="4" width="19" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
            <path d="M12 4v16" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
            <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.5" />
            <path d="M6 15.5c2.3-1.2 4-3.3 4.8-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <span className="brand-copy">
          <strong>TOUCHLINE</strong>
          <small>{copy.brandTagline}</small>
        </span>
      </div>

      <div
        className="scoreboard"
        role="group"
        aria-label={copy.scoreAria(homeName, homeGoals, awayName, awayGoals, clock, halfLabel)}
      >
        <div className="score-team home">
          <TeamCrest team="home" size={20} />
          <span className="score-team-name">{homeName}</span>
          <span className="score-team-short">{matchData.home.short}</span>
        </div>
        <div className="score-numbers" aria-hidden="true">
          <span className="score-num">{homeGoals}</span>
          <span className="score-dash">–</span>
          <span className="score-num">{awayGoals}</span>
        </div>
        <div className="score-team away">
          <span className="score-team-name">{awayName}</span>
          <span className="score-team-short">{matchData.away.short}</span>
          <TeamCrest team="away" size={20} />
        </div>
        <div className={`score-clock ${analysisPeriod !== undefined ? 'is-period' : ''}`}>
          {analysisPeriod !== undefined ? (
            <>
              <strong className="score-clock-period">{analysisPeriod}</strong>
              <small>{copy.scope}</small>
            </>
          ) : (
            <>
              <strong>
                {clockParts ? (
                  <>
                    <span className="score-clock-regulation">{clockParts.regulation}</span>
                    {clockParts.added ? <span className="score-clock-added">+{clockParts.added}</span> : null}
                  </>
                ) : clock}
              </strong>
              <small>
                {statusText ? (
                  <>
                    {statusKind === 'live' ? (
                      <span className="live-dot" aria-hidden="true" />
                    ) : statusKind === 'half-time' || statusKind === 'full-time' ? (
                      <span className="review-dot is-phase" aria-hidden="true" />
                    ) : (
                      <span className="review-dot" aria-hidden="true" />
                    )}
                    {statusText}
                  </>
                ) : live ? (
                  <>
                    <span className="live-dot" aria-hidden="true" />
                    {copy.liveBadge} · {halfLabel}
                  </>
                ) : review ? (
                  <>
                    <span className="review-dot" aria-hidden="true" />
                    {copy.reviewBadge} · {halfLabel}
                  </>
                ) : (
                  halfLabel
                )}
              </small>
            </>
          )}
        </div>
      </div>

      <div className="topbar-right">
        <div className="topbar-actions">
          {workspaceOpen ? (
            <button type="button" className="ghost-btn" onClick={onBack}>
              <ArrowLeft size={15} />
              <span>{copy.matchRoom}</span>
            </button>
          ) : null}
          <button
            type="button"
            className={`bookmark-btn dataset-toggle-btn ${datasetOpen ? 'is-open' : ''}`}
            aria-label={locale === 'es' ? 'Abrir dataset y atribución' : 'Open dataset and attribution'}
            title={locale === 'es' ? 'Dataset y atribución' : 'Dataset and attribution'}
            aria-expanded={datasetOpen}
            aria-haspopup="dialog"
            onClick={onToggleDataset}
          >
            <Database size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`bookmark-btn ${savedOpen ? 'is-open' : ''}`}
            aria-label={copy.bookmarkAria}
            title={copy.bookmarkAria}
            aria-expanded={savedOpen}
            aria-haspopup="dialog"
            onClick={onToggleSaved}
          >
            <Bookmark size={16} fill={savedOpen ? 'currentColor' : 'none'} aria-hidden="true" />
            {savedCount > 0 ? <span className="bookmark-count">{savedCount}</span> : null}
          </button>
          <div className="lang-switch" role="group" aria-label={copy.language}>
            <button
              type="button"
              className={locale === 'en' ? 'is-on' : ''}
              aria-pressed={locale === 'en'}
              aria-label="English"
              onClick={() => onLocaleChange('en')}
            >
              EN
            </button>
            <button
              type="button"
              className={locale === 'es' ? 'is-on' : ''}
              aria-pressed={locale === 'es'}
              aria-label="Español"
              onClick={() => onLocaleChange('es')}
            >
              ES
            </button>
          </div>
        </div>
      </div>
    </header>
  )
}
