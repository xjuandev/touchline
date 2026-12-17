import { useEffect, useRef } from 'react'
import { Database, X } from 'lucide-react'
import { SOCCERTRACK_ATTRIBUTION, SOCCERTRACK_DATASET_URL, SOCCERTRACK_GITHUB_URL } from '../data/match'
import manifestJson from '../data/soccertrack/manifest.json'
import type { Locale } from '../lib/i18n'

interface ManifestHalf {
  available: boolean
  sizeBytes: number
}

interface ManifestMatch {
  matchId: string
  teamLeft: string
  teamRight: string
  gsr: { available: boolean; firstHalf: ManifestHalf; secondHalf: ManifestHalf }
  bas: { available: boolean; sizeBytes: number }
  ball: { firstHalf: ManifestHalf; secondHalf: ManifestHalf }
  prepared: boolean
  downloadStatus: string
  validationStatus: string
  preparedFile?: string
  preparedAt?: string
  verified?: {
    players: number
    trackingFramesFirstHalf: number
    trackingFramesSecondHalf: number
    sampledFramesFirstHalf: number
    sampledFramesSecondHalf: number
    basEvents: number
    linkedPlayerLocations: number
  }
}

interface ManifestShape {
  schemaVersion: number
  dataset: string
  datasetUrl: string
  githubUrl: string
  manifestSource: string
  manifestUpdated: string
  license: string
  licenseUrl: string
  selectedMatchId: string
  matches: ManifestMatch[]
}

const manifest = manifestJson as unknown as ManifestShape

function yesNo(value: boolean, locale: Locale): string {
  return value ? (locale === 'es' ? 'Sí' : 'Yes') : (locale === 'es' ? 'No' : 'No')
}

function mb(bytes: number): string {
  return bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(2)} GB` : `${(bytes / 1_000_000).toFixed(1)} MB`
}

/**
 * Dataset credit (verbatim attribution) and developer-only match library in a side panel opened
 * from the header. It stays out of the live pitch / analysis layout. Only match 117093 is
 * prepared locally; the other manifest entries remain manifest-verified and are not downloaded.
 */
export function DatasetLibrary({ locale, open, onClose }: { locale: Locale; open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<Element | null>(null)
  const showLibrary = Boolean(import.meta.env.DEV)
  const selected = manifest.matches.find((m) => m.matchId === manifest.selectedMatchId) ?? manifest.matches[0]
  const prepared = manifest.matches.filter((m) => m.prepared)

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement
    closeRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const previous = previousFocusRef.current as HTMLElement | null
      if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true })
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="dataset-modal-root">
      <div className="dataset-modal-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="dataset-modal" role="dialog" aria-modal="true" aria-label={locale === 'es' ? 'Dataset y biblioteca de partidos' : 'Dataset and match library'}>
        <header className="drawer-head dataset-modal-head">
          <div>
            <strong>{locale === 'es' ? 'Dataset y biblioteca de partidos' : 'Dataset and match library'}</strong>
            <small>{locale === 'es' ? 'Fuente de datos, atribución y estado del partido seleccionado' : 'Data source, attribution and selected match status'}</small>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label={locale === 'es' ? 'Cerrar dataset y biblioteca' : 'Close dataset and match library'}>
            <X size={17} />
          </button>
        </header>
        <div className="dataset-modal-body">
          <div className="dataset-credit">
            <span className="dataset-credit-tag">
              <Database size={12} aria-hidden="true" />
              SoccerTrack v2 · Match {manifest.selectedMatchId} · {manifest.license}
            </span>
            <p className="dataset-attribution">{SOCCERTRACK_ATTRIBUTION}</p>
          </div>
          {showLibrary ? (
            <details className="dataset-details" open>
              <summary>
                <span>{locale === 'es' ? 'Biblioteca de partidos (solo desarrollo)' : 'Dataset match library (developer only)'}</span>
                <small>
                  {manifest.matches.length} {locale === 'es' ? 'partidos en el manifiesto' : 'manifest matches'} · {prepared.length} {locale === 'es' ? 'preparado' : 'prepared'} ({prepared.map((m) => m.matchId).join(', ') || (locale === 'es' ? 'ninguno' : 'none')})
                </small>
              </summary>
              <div className="dataset-library-body">
                <p className="dataset-source-line">
                  <span>{locale === 'es' ? 'Fuente del manifiesto' : 'Manifest source'}: {manifest.manifestSource} ({manifest.manifestUpdated})</span>
                  <a href={SOCCERTRACK_DATASET_URL} target="_blank" rel="noreferrer">{SOCCERTRACK_DATASET_URL}</a>
                  <a href={SOCCERTRACK_GITHUB_URL} target="_blank" rel="noreferrer">{SOCCERTRACK_GITHUB_URL}</a>
                </p>
                <div className="dataset-table-wrap">
                  <table className="dataset-table">
                    <thead>
                      <tr>
                        <th>{locale === 'es' ? 'Partido' : 'Match'}</th>
                        <th>{locale === 'es' ? 'Equipos (manifiesto)' : 'Teams (manifest)'}</th>
                        <th>GSR 1H</th>
                        <th>GSR 2H</th>
                        <th>BAS</th>
                        <th>{locale === 'es' ? 'Balón 1H/2H' : 'Ball 1H/2H'}</th>
                        <th>{locale === 'es' ? 'Descarga' : 'Download'}</th>
                        <th>{locale === 'es' ? 'Validación' : 'Validation'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {manifest.matches.map((match) => (
                        <tr key={match.matchId} className={match.matchId === manifest.selectedMatchId ? 'is-selected' : ''}>
                          <td>
                            <strong>{match.matchId}</strong>
                            {match.matchId === manifest.selectedMatchId ? <small>{locale === 'es' ? 'seleccionado' : 'selected'}</small> : null}
                          </td>
                          <td>{match.teamLeft} vs {match.teamRight}</td>
                          <td title={match.gsr.firstHalf.available ? mb(match.gsr.firstHalf.sizeBytes) : undefined}>{match.gsr.available ? yesNo(match.gsr.firstHalf.available, locale) : (locale === 'es' ? 'No' : 'No')}</td>
                          <td title={match.gsr.secondHalf.available ? mb(match.gsr.secondHalf.sizeBytes) : undefined}>{match.gsr.available ? yesNo(match.gsr.secondHalf.available, locale) : (locale === 'es' ? 'No' : 'No')}</td>
                          <td title={match.bas.available ? mb(match.bas.sizeBytes) : undefined}>{yesNo(match.bas.available, locale)}</td>
                          <td>{yesNo(match.ball.firstHalf.available, locale)} / {yesNo(match.ball.secondHalf.available, locale)}</td>
                          <td><span className={`dataset-status is-${match.prepared ? 'prepared' : 'pending'}`}>{match.downloadStatus}</span></td>
                          <td><span className="dataset-validation">{match.validationStatus}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selected ? (
                  <p className="dataset-selected-note">
                    {locale === 'es' ? 'Partido preparado localmente' : 'Locally prepared match'} <strong>{selected.matchId}</strong>: {selected.preparedFile ?? '—'}
                    {selected.verified
                      ? ` · ${selected.verified.players} ${locale === 'es' ? 'jugadores' : 'players'} · ${selected.verified.trackingFramesFirstHalf.toLocaleString()} / ${selected.verified.trackingFramesSecondHalf.toLocaleString()} ${locale === 'es' ? 'frames de tracking (1ª/2ª parte)' : 'tracking frames (1H/2H)'} · ${selected.verified.basEvents.toLocaleString()} BAS · ${selected.verified.linkedPlayerLocations.toLocaleString()} ${locale === 'es' ? 'ubicaciones vinculadas' : 'linked locations'}`
                      : ''}
                  </p>
                ) : null}
                <p className="dataset-library-note">
                  {locale === 'es'
                    ? 'Solo se descarga y prepara el partido seleccionado; el resto de entradas del manifiesto no se descargan. Los archivos GSR de varios GB se procesan en streaming y nunca se cargan completos en memoria.'
                    : 'Only the selected match is downloaded and prepared; the remaining manifest entries are not downloaded. Multi-GB GSR files are streamed and never loaded entirely into memory.'}
                </p>
              </div>
            </details>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
