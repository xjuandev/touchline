import { AlertTriangle, Info, X } from 'lucide-react'
import { useMatchRoom } from './MatchRoomApp'
import { useMatchStore } from '../lib/store/match-store'
import { SHELL_COPY } from '../lib/shell-copy'

/**
 * Room notices (outside-scope explanation or generation error). In the composer drawer the
 * same content is shown with announce={false} to avoid duplicate screen-reader announcements.
 */
export function ComposerNotice({ compact = false, announce = true }: { compact?: boolean; announce?: boolean }) {
  const { state } = useMatchStore()
  const room = useMatchRoom()
  const copy = SHELL_COPY[state.locale]
  const roleStatus = announce ? 'status' : undefined
  const roleAlert = announce ? 'alert' : undefined

  if (room.scopeNotice) {
    return (
      <div className={`room-notice ${compact ? 'is-compact' : ''}`} role={roleStatus}>
        <div className="room-notice-icon" aria-hidden="true"><Info size={18} /></div>
        <div className="room-notice-body">
          <strong>{copy.outsideTitle}</strong>
          <p>{room.scopeNotice.message}</p>
          {room.scopeNotice.supportedQuestions.length > 0 ? (
            <div className="room-notice-actions">
              {room.scopeNotice.supportedQuestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  className="notice-btn"
                  disabled={room.isGenerating}
                  onClick={() => { void room.runPrompt(question) }}
                >
                  {question}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button type="button" className="room-notice-close" onClick={room.dismissNotice} aria-label={copy.dismissNotice} title={copy.dismissNotice}>
          <X size={14} aria-hidden="true" />
          <span>{state.locale === 'es' ? 'Cerrar' : 'Close'}</span>
        </button>
      </div>
    )
  }

  if (room.generationError) {
    return (
      <div className={`room-notice is-error ${compact ? 'is-compact' : ''}`} role={roleAlert}>
        <div className="room-notice-icon" aria-hidden="true"><AlertTriangle size={18} /></div>
        <div className="room-notice-body">
          <strong>{copy.errorTitle}</strong>
          <p>{room.generationError}</p>
          {room.failedPrompt ? (
            <div className="room-notice-actions">
              <button
                type="button"
                className="notice-btn"
                disabled={room.isGenerating}
                onClick={() => { if (room.failedPrompt) void room.runPrompt(room.failedPrompt) }}
              >
                {copy.retry}
              </button>
            </div>
          ) : null}
        </div>
        <button type="button" className="room-notice-close" onClick={room.dismissNotice} aria-label={copy.dismissNotice} title={copy.dismissNotice}>
          <X size={14} aria-hidden="true" />
          <span>{state.locale === 'es' ? 'Cerrar' : 'Close'}</span>
        </button>
      </div>
    )
  }

  return null
}
