import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, History, Loader2, Send, Sparkles, X } from 'lucide-react'
import { formatClock } from '../lib/match-state'
import { SHELL_COPY, savedAgo } from '../lib/shell-copy'
import type { Locale } from '../lib/i18n'

export interface SuggestedQuestion {
  question: string
  /** Short visible label (falls back to the full question). */
  label: string
  /** Optional category tag shown on chips and in the More menu. */
  tag?: string
}

export interface RecentQuestion {
  id: string
  question: string
  locale: Locale
  askedAt: string
  clockSeconds: number
  /** Attached once the generated workspace exists; absent if the question failed or was interrupted. */
  workspaceId?: string
}

interface AskBarProps {
  locale: Locale
  prompt: string
  onPromptChange: (value: string) => void
  onSubmit: () => void
  isGenerating: boolean
  suggestions: SuggestedQuestion[]
  extraSuggestions: SuggestedQuestion[]
  onSuggestion: (question: string) => void
  recentQuestions: RecentQuestion[]
  onOpenRecent: (entry: RecentQuestion) => void
  /** "dock" keeps the legacy inline bar; "drawer" renders the compact composer used in the side panel. */
  variant?: 'dock' | 'drawer'
  autoFocus?: boolean
  notice?: ReactNode
}

export function AskBar({
  locale,
  prompt,
  onPromptChange,
  onSubmit,
  isGenerating,
  suggestions,
  extraSuggestions,
  onSuggestion,
  recentQuestions,
  onOpenRecent,
  variant = 'dock',
  autoFocus = false,
  notice,
}: AskBarProps) {
  const copy = SHELL_COPY[locale]
  const dockRef = useRef<HTMLDivElement>(null)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const recentBtnRef = useRef<HTMLButtonElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)

  useEffect(() => {
    if (isGenerating) {
      setMoreOpen(false)
      setRecentOpen(false)
    }
  }, [isGenerating])

  useEffect(() => {
    if (variant !== 'dock' || (!recentOpen && !moreOpen)) return
    const onPointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setMoreOpen(false)
        setRecentOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (moreOpen) {
          setMoreOpen(false)
          moreBtnRef.current?.focus()
        }
        if (recentOpen) {
          setRecentOpen(false)
          recentBtnRef.current?.focus()
        }
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [moreOpen, recentOpen, variant])

  const toggleMore = () => {
    setRecentOpen(false)
    setMoreOpen((open) => !open)
  }

  const toggleRecent = () => {
    setMoreOpen(false)
    setRecentOpen((open) => !open)
  }

  const form = (
    <form
      className="ask-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (isGenerating) return
        onSubmit()
      }}
    >
      <div className="ask-input-wrap">
        <Sparkles size={16} className="ask-input-icon" aria-hidden="true" />
        <input
          className="ask-input"
          type="text"
          value={prompt}
          maxLength={500}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder={copy.inputPlaceholder}
          aria-label={copy.inputAria}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
        />
      </div>
      <button type="submit" className="ask-submit" disabled={!prompt.trim() || isGenerating}>
        {isGenerating ? <Loader2 size={16} className="spin" /> : <Send size={15} />}
        <span>{isGenerating ? copy.composing : copy.investigate}</span>
      </button>
    </form>
  )

  if (variant === 'drawer') {
    return (
      <div className="ask-dock ask-dock--drawer">
        <div className="ask-dock-inner ask-dock-inner--drawer">
          <div className="ask-drawer-composer">{form}</div>
          <div className="ask-drawer-scroll">
            {notice ? <div className="ask-drawer-notice">{notice}</div> : null}
            {isGenerating ? (
              <div className="ask-drawer-progress" role="status">
                <Loader2 size={15} className="spin" aria-hidden="true" />
                <span>{copy.composing}</span>
              </div>
            ) : null}
            <section className="ask-drawer-section" aria-label={copy.suggestionsTitle}>
              <div className="ask-drawer-section-head">
                <strong>{copy.suggestionsTitle}</strong>
              </div>
              <div className="ask-drawer-cards">
                {suggestions.map((item) => (
                  <button
                    key={item.question}
                    type="button"
                    className="ask-suggestion-card"
                    disabled={isGenerating}
                    title={item.question}
                    onClick={() => onSuggestion(item.question)}
                  >
                    {item.tag ? <span className="more-tag">{item.tag}</span> : null}
                    <span className="more-question">{item.label}</span>
                  </button>
                ))}
              </div>
            </section>
            {extraSuggestions.length > 0 ? (
              <section className="ask-drawer-section" aria-label={copy.moreTitle}>
                <div className="ask-drawer-section-head">
                  <div>
                    <strong>{copy.moreTitle}</strong>
                    <small>{copy.moreSubtitle}</small>
                  </div>
                </div>
                <div className="more-list">
                  {extraSuggestions.map((item) => (
                    <button
                      key={item.question}
                      type="button"
                      className="more-item"
                      disabled={isGenerating}
                      onClick={() => onSuggestion(item.question)}
                    >
                      {item.tag ? <span className="more-tag">{item.tag}</span> : null}
                      <span className="more-question">{item.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="ask-drawer-section ask-drawer-recent" aria-label={copy.recentTitle}>
              <div className="ask-drawer-section-head">
                <div>
                  <strong>{copy.recentTitle}</strong>
                  <small>{copy.recentSubtitle}</small>
                </div>
                <span className="saved-count">{recentQuestions.length}</span>
              </div>
              {recentQuestions.length === 0 ? (
                <div className="saved-empty">
                  <p>{copy.recentEmptyTitle}</p>
                  <span>{copy.recentEmptyBody}</span>
                </div>
              ) : (
                <div className="recent-list">
                  {recentQuestions.slice(0, 8).map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="recent-item"
                      disabled={isGenerating}
                      title={copy.reopenTitle(entry.question)}
                      onClick={() => onOpenRecent(entry)}
                    >
                      <span className="recent-question">{entry.question}</span>
                      <span className="recent-meta">
                        <span>{copy.minute(formatClock(entry.clockSeconds))}</span>
                        <span aria-hidden="true">·</span>
                        <span>{savedAgo(entry.askedAt, locale)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="ask-dock">
      <div className="ask-dock-inner" ref={dockRef}>
        {moreOpen ? (
          <div className="more-popover" role="menu" aria-label={copy.moreTitle}>
            <div className="more-head">
              <div>
                <strong>{copy.moreTitle}</strong>
                <small>{copy.moreSubtitle}</small>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setMoreOpen(false)
                  moreBtnRef.current?.focus()
                }}
                aria-label={copy.moreCloseAria}
              >
                <X size={16} />
              </button>
            </div>
            <div className="more-list">
              {extraSuggestions.map((item) => (
                <button
                  key={item.question}
                  type="button"
                  role="menuitem"
                  className="more-item"
                  disabled={isGenerating}
                  onClick={() => {
                    setMoreOpen(false)
                    onSuggestion(item.question)
                  }}
                >
                  {item.tag ? <span className="more-tag">{item.tag}</span> : null}
                  <span className="more-question">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {recentOpen ? (
          <div className="recent-popover" role="dialog" aria-label={copy.recentTitle}>
            <div className="more-head">
              <div>
                <strong>{copy.recentTitle}</strong>
                <small>{copy.recentSubtitle}</small>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setRecentOpen(false)
                  recentBtnRef.current?.focus()
                }}
                aria-label={locale === 'es' ? 'Cerrar preguntas recientes' : 'Close recent questions'}
              >
                <X size={16} />
              </button>
            </div>
            {recentQuestions.length === 0 ? (
              <div className="saved-empty">
                <p>{copy.recentEmptyTitle}</p>
                <span>{copy.recentEmptyBody}</span>
              </div>
            ) : (
              <div className="recent-list">
                {recentQuestions.slice(0, 8).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="recent-item"
                    disabled={isGenerating}
                    title={copy.reopenTitle(entry.question)}
                    onClick={() => {
                      setRecentOpen(false)
                      onOpenRecent(entry)
                    }}
                  >
                    <span className="recent-question">{entry.question}</span>
                    <span className="recent-meta">
                      <span>{copy.minute(formatClock(entry.clockSeconds))}</span>
                      <span aria-hidden="true">·</span>
                      <span>{savedAgo(entry.askedAt, locale)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {form}

        <div className="ask-footrow">
          <div className="ask-suggestions" aria-label={copy.suggestionsTitle}>
            <span className="ask-suggestions-label">{copy.tryLabel}</span>
            {suggestions.map((item) => (
              <button
                key={item.question}
                type="button"
                className="ask-chip"
                disabled={isGenerating}
                title={item.question}
                onClick={() => onSuggestion(item.question)}
              >
                {item.tag ? <span className="ask-chip-tag">{item.tag}</span> : null}
                <span className="ask-chip-label">{item.label}</span>
              </button>
            ))}
          </div>
          <div className="ask-foot-actions">
            {extraSuggestions.length > 0 ? (
              <button
                ref={moreBtnRef}
                type="button"
                className={`saved-toggle more-toggle ${moreOpen ? 'is-open' : ''}`}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                aria-label={copy.moreAria}
                title={copy.moreAria}
                onClick={toggleMore}
              >
                <Sparkles size={14} />
                <span>{copy.more}</span>
                <ChevronDown size={13} className="more-chevron" aria-hidden="true" />
              </button>
            ) : null}
            <button
              ref={recentBtnRef}
              type="button"
              className={`saved-toggle recent-toggle ${recentOpen ? 'is-open' : ''}`}
              aria-expanded={recentOpen}
              aria-haspopup="dialog"
              aria-label={copy.recentAria}
              title={copy.recentAria}
              onClick={toggleRecent}
            >
              <History size={14} />
              <span>{copy.recent}</span>
              <span className="saved-count">{recentQuestions.length}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
