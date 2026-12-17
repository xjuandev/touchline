import { useEffect, useRef } from 'react'
import { RefreshCw, Trash2, X } from 'lucide-react'
import { formatClock } from '../lib/match-state'
import { SHELL_COPY, savedAgo } from '../lib/shell-copy'
import type { Locale } from '../lib/i18n'
import type { WorkspaceRecord } from '../lib/workspaces/contract'
import { matchData } from '../data/match'
import { recordScope } from '../lib/temporal'
import { useMatchStore } from '../lib/store/match-store'
import { useMatchRoom } from './MatchRoomApp'

function extractWorkspaceTitle(record: WorkspaceRecord): string | null {
  const match = record.definition.source.match(/root\s*=\s*TacticalWorkspace\(\s*("(?:[^"\\]|\\.)*")/)
  if (match) {
    try {
      const value = JSON.parse(match[1]) as unknown
      if (typeof value === 'string' && value.trim()) return value.trim()
    } catch {
      // ignore malformed title literal; fall back to metadata below
    }
  }
  return record.metadata.title?.trim() || null
}

function savedTemporalLabel(record: WorkspaceRecord, copy: (typeof SHELL_COPY)[Locale]): string {
  const scope = recordScope(record)
  const range = `${formatClock(scope.fromSeconds)}–${formatClock(scope.toSeconds)}`
  const kind = scope.kind === 'last-minutes' && scope.windowMinutes
    ? ` · ${copy.scopeLastMinutes(scope.windowMinutes)}`
    : scope.kind === 'moment'
      ? ` · ${copy.scopeNow}`
      : ''
  return `${copy.scope} ${range}${kind}${record.version > 1 ? ` · v${record.version}` : ''}`
}

/** Compact side drawer with backend-persisted Saved investigations (separate from Recent questions). */
export function SavedDrawer() {
  const room = useMatchRoom()
  const { state } = useMatchStore()
  const locale = state.locale
  const copy = SHELL_COPY[locale]
  const open = room.savedOpen
  const closeSaved = room.closeSaved
  const closeRef = useRef<HTMLButtonElement>(null)

  const savedWorkspaces = room.savedWorkspaces.filter((record) => (record.locale ?? 'en') === locale)

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSaved()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, closeSaved])

  if (!open) return null

  return (
    <div className="saved-drawer-root">
      <div className="saved-backdrop" onClick={closeSaved} aria-hidden="true" />
      <aside className="saved-drawer" role="dialog" aria-modal="true" aria-label={copy.savedTitle}>
        <header className="drawer-head">
          <div>
            <strong>{copy.savedTitle}</strong>
            <small>{copy.savedSubtitle}</small>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={closeSaved} aria-label={copy.savedCloseAria}>
            <X size={17} />
          </button>
        </header>

        <div className="drawer-body">
          {savedWorkspaces.length === 0 ? (
            <div className="saved-empty">
              <p>{copy.savedEmptyTitle}</p>
              <span>{copy.savedEmptyBody}</span>
            </div>
          ) : (
            <ul className="drawer-list">
              {savedWorkspaces.map((record) => {
                const title = extractWorkspaceTitle(record) ?? copy.perspective(record.primaryPerspective)
                const timestamp = `${savedTemporalLabel(record, copy)} · ${matchData.home.short} vs ${matchData.away.short} · ${savedAgo(record.updatedAt, locale)}`
                return (
                  <li key={record.id} className="drawer-item">
                    <button type="button" className="drawer-main" onClick={() => room.openSavedWorkspace(record)} title={copy.reopenTitle(record.question)}>
                      <strong className="drawer-title">{title}</strong>
                      <span className="drawer-question">“{record.question}”</span>
                      <span className="drawer-meta">{timestamp}</span>
                    </button>
                    <button
                      type="button"
                      className="drawer-remove"
                      aria-label={copy.removeAria(record.question)}
                      title={locale === 'es' ? 'Eliminar investigación' : 'Delete investigation'}
                      onClick={() => { void room.removeSavedWorkspace(record.id) }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <footer className="drawer-foot">
          <span>{copy.savedFoot(savedWorkspaces.length)}</span>
          <button type="button" className="text-btn drawer-refresh" onClick={() => { void room.refreshSavedWorkspaces() }}>
            <RefreshCw size={13} aria-hidden="true" />
            {copy.refresh}
          </button>
        </footer>
      </aside>
    </div>
  )
}
