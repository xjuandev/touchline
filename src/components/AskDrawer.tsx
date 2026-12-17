import { useEffect, useRef } from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { AskBar } from './AskBar'
import { ComposerNotice } from './ComposerNotice'
import { useMatchRoom } from './MatchRoomApp'
import { useMatchStore } from '../lib/store/match-store'
import { SHELL_COPY } from '../lib/shell-copy'

/**
 * Persistent compact side launcher + composer drawer. It lives outside the layout flow, so the
 * Live Match pitch, timeline and Analysis views keep their full space. The prompt draft and
 * generation state stay in MatchRoomProvider; opening/closing never pauses playback or cancels a stream.
 */
export function AskDrawer() {
  const room = useMatchRoom()
  const { state } = useMatchStore()
  const locale = state.locale
  const copy = SHELL_COPY[locale]
  const open = room.composerOpen
  const closeComposer = room.closeComposer
  const launcherRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<Element | null>(null)
  const wasOpenRef = useRef(false)
  const localizedRecent = room.recentQuestions.filter((entry) => entry.locale === locale)

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement
    const focusTimer = window.requestAnimationFrame(() => {
      const input = drawerRef.current?.querySelector<HTMLInputElement>('.ask-input')
      if (input) input.focus()
      else closeRef.current?.focus()
    })
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeComposer()
        return
      }
      if (e.key !== 'Tab') return
      const root = drawerRef.current
      if (!root) return
      const focusables = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement as HTMLElement | null
      if (!active || !root.contains(active)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(focusTimer)
      document.removeEventListener('keydown', onKeyDown)
      const active = document.activeElement
      const restore = previousFocusRef.current as HTMLElement | null
      if (restore && typeof restore.focus === 'function' && (!active || active === document.body || drawerRef.current?.contains(active))) {
        restore.focus({ preventScroll: true })
      }
    }
  }, [open, closeComposer])

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      return
    }
    if (!wasOpenRef.current) return
    wasOpenRef.current = false
    const timer = window.requestAnimationFrame(() => {
      const active = document.activeElement
      if (!active || active === document.body) launcherRef.current?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(timer)
  }, [open])

  const launch = () => {
    room.openComposer()
  }

  const submit = () => {
    if (!room.prompt.trim() || room.isGenerating) return
    room.closeComposer()
    room.submitPrompt()
  }

  const chooseSuggestion = (question: string) => {
    if (room.isGenerating) return
    room.closeComposer()
    void room.runPrompt(question)
  }

  const chooseRecent = (entry: (typeof localizedRecent)[number]) => {
    if (room.isGenerating) return
    room.closeComposer()
    room.openRecentQuestion(entry)
  }

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        className="ask-launcher"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="ask-drawer"
        aria-label={copy.askOpenAria}
        title={copy.askOpenAria}
        onClick={launch}
      >
        {room.isGenerating ? <Loader2 size={17} className="spin" aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
        <span className="ask-launcher-label">{room.isGenerating ? copy.composing : copy.investigate}</span>
        {room.prompt.trim() && !room.isGenerating ? <span className="ask-launcher-dot" aria-hidden="true" /> : null}
      </button>

      {open ? (
        <div className="ask-drawer-root">
          <div className="ask-backdrop" onClick={room.closeComposer} aria-hidden="true" />
          <aside
            id="ask-drawer"
            ref={drawerRef}
            className="ask-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-drawer-title"
            aria-describedby="ask-drawer-subtitle"
          >
            <header className="drawer-head ask-drawer-head">
              <div>
                <strong id="ask-drawer-title">{copy.askPanelTitle}</strong>
                <small id="ask-drawer-subtitle">{copy.askPanelSubtitle}</small>
              </div>
              <button ref={closeRef} type="button" className="icon-btn" onClick={room.closeComposer} aria-label={copy.askPanelCloseAria}>
                <X size={17} />
              </button>
            </header>
            <AskBar
              variant="drawer"
              autoFocus
              locale={locale}
              prompt={room.prompt}
              onPromptChange={room.setPrompt}
              onSubmit={submit}
              isGenerating={room.isGenerating}
              suggestions={room.primarySuggestions}
              extraSuggestions={room.extraSuggestions}
              onSuggestion={chooseSuggestion}
              recentQuestions={localizedRecent}
              onOpenRecent={chooseRecent}
              notice={room.scopeNotice || room.generationError ? <ComposerNotice compact announce={false} /> : null}
            />
          </aside>
        </div>
      ) : null}
    </>
  )
}
