import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, Check, Loader2, Sparkles } from 'lucide-react'
import type { MatchData } from '../data/types'
import type { Locale } from '../lib/i18n'
import type { WorkspaceRecord } from '../lib/workspaces/contract'
import type { AnalysisScope } from '../lib/temporal'
import type { InspectMomentRequest } from '../lib/inspection'
import { formatClock } from '../lib/match-state'
import { WorkspaceRenderer } from './WorkspaceRenderer'
import { EvidenceInspector } from './EvidenceInspector'
import { SHELL_COPY } from '../lib/shell-copy'

interface InvestigationViewProps {
  question: string
  activeWorkspace: WorkspaceRecord | null
  streamingSource: string
  isGenerating: boolean
  parseError: string
  data: MatchData
  locale: Locale
  /** Analysis cutoff used by every section of the snapshot (same as scope.toSeconds). */
  referenceTime: number | null
  scope?: AnalysisScope | null
  inspectedMoment?: InspectMomentRequest | null
  newDataAvailable?: boolean
  onUpdateToLive?: () => void
  isUpdating?: boolean
  selectedPlayerId: string | null
  onSelectPlayer: (id: string) => void
  onClearPlayer: (id: string | null) => void
  onInspectMoment: (moment: InspectMomentRequest) => void
  onAskFollowUp: (question: string) => void
  onSaveAnalysis?: (record?: WorkspaceRecord) => Promise<boolean>
  onWorkspaceError: (errors: unknown[]) => void
}

const SECTION_PATTERN = /(?:^|\n)\s*\w+\s*=\s*(?:TacticalSummary|TacticalPitch|MovementOverlay|EvidenceList|PressingHeatmapComparison|MetricComparison|PlayerFocus|ShotMap|ShotZones|MomentumChart|TurnoverMap|PlayerImpact|XgDistribution|TerritoryHeatmap|PassNetwork|TeamSpatialOccupationMap|SpatialOccupationOverTime|ActionTimeline|PlayerActionSummary|ActionTypeDistribution)\s*\(/

function stripLeadingFence(raw: string): string {
  return raw.replace(/^\s*```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```\s*$/, '')
}

export function InvestigationView({
  question,
  activeWorkspace,
  streamingSource,
  isGenerating,
  parseError,
  data,
  locale,
  referenceTime,
  scope = null,
  inspectedMoment = null,
  newDataAvailable = false,
  onUpdateToLive,
  isUpdating = false,
  selectedPlayerId,
  onSelectPlayer,
  onClearPlayer,
  onInspectMoment,
  onAskFollowUp,
  onSaveAnalysis,
  onWorkspaceError,
}: InvestigationViewProps) {
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [inspectorDismissed, setInspectorDismissed] = useState(false)
  useEffect(() => {
    if (inspectedMoment) setInspectorDismissed(false)
  }, [inspectedMoment])
  const showInspector = Boolean(inspectedMoment) && !inspectorDismissed
  const closeInspector = () => setInspectorDismissed(true)
  useEffect(() => {
    setSaveState('idle')
  }, [activeWorkspace?.id])
  const handleSave = async () => {
    if (!onSaveAnalysis || saveState === 'saving') return
    setSaveState('saving')
    const ok = await onSaveAnalysis(activeWorkspace ?? undefined)
    setSaveState(ok ? 'saved' : 'error')
  }
  const copy = SHELL_COPY[locale]
  const liveSource = stripLeadingFence(streamingSource)
  const hasLiveSections = SECTION_PATTERN.test(liveSource)
  const showCompleted = activeWorkspace !== null && !isGenerating
  // Every generated section (including TacticalPitch, MovementOverlay, PlayerFocus and EvidenceList)
  // receives the same analysis cutoff; there is no movable playback cursor in this view.
  const snapshotTime = scope?.toSeconds ?? referenceTime ?? 0
  const scopeQualifier = scope?.kind === 'last-minutes' && scope.windowMinutes
    ? copy.scopeLastMinutes(scope.windowMinutes)
    : scope?.kind === 'moment'
      ? copy.scopeNow
      : null

  return (
    <div className="view-scroll">
      <div className="investigation-view">
        <header className="investigation-head">
          <div className="investigation-head-top">
            <div className="investigation-kicker">
              <Sparkles size={13} />
              <span>{copy.tacticalInvestigation}</span>
            </div>
            <div className="investigation-head-actions">
              {scope ? (
                <span className="scope-chip" title={copy.scope}>
                  <span className="scope-chip-key">{copy.scope}</span>
                  <strong>{formatClock(scope.fromSeconds)}–{formatClock(scope.toSeconds)}</strong>
                  {scopeQualifier ? <small>{scopeQualifier}</small> : null}
                </span>
              ) : null}
              {showCompleted && activeWorkspace && onSaveAnalysis ? (
                <button
                  type="button"
                  className={`save-analysis-btn ${saveState === 'saved' ? 'is-saved' : ''} ${saveState === 'error' ? 'is-error' : ''}`}
                  onClick={() => { void handleSave() }}
                  disabled={saveState === 'saving'}
                  aria-live="polite"
                  title={locale === 'es' ? 'Guardar este análisis en Investigaciones guardadas' : 'Save this analysis to Saved investigations'}
                >
                  {saveState === 'saved' ? <Check size={13} aria-hidden="true" /> : <Bookmark size={13} aria-hidden="true" />}
                  <span>{saveState === 'saving' ? copy.savingAnalysis : saveState === 'saved' ? copy.savedAnalysis : saveState === 'error' ? copy.saveAnalysisError : copy.saveAnalysis}</span>
                </button>
              ) : null}
            </div>
          </div>
          <h1 className="investigation-question">{question ? `“${question}”` : copy.composingQuestion}</h1>
          {showCompleted && newDataAvailable && onUpdateToLive ? (
            <div className="new-data-bar" role="status">
              <span className="new-data-dot" aria-hidden="true" />
              <span className="new-data-text">{copy.newDataAvailable}</span>
              <button
                type="button"
                className="new-data-btn"
                onClick={onUpdateToLive}
                disabled={isUpdating}
              >
                {isUpdating ? copy.updatingToLive : copy.updateToLive}
              </button>
            </div>
          ) : null}
        </header>

        {showInspector && inspectedMoment && typeof document !== 'undefined'
          ? createPortal(
              <div className="evidence-inspector-layer">
                <div className="evidence-inspector-backdrop" onClick={closeInspector} aria-hidden="true" />
                <div className="evidence-inspector-dialog" role="dialog" aria-modal="true" aria-label={copy.evidenceInspection}>
                  <EvidenceInspector
                    inspection={inspectedMoment}
                    data={data}
                    locale={locale}
                    selectedPlayerId={selectedPlayerId}
                    onSelectPlayer={onSelectPlayer}
                    onClearPlayer={() => onClearPlayer(null)}
                    onClose={closeInspector}
                  />
                </div>
              </div>,
              document.body,
            )
          : null}

        <div className="workspace-canvas" aria-live="polite" aria-busy={isGenerating}>
          {isGenerating && !hasLiveSections ? (
            <div className="workspace-loading">
              <div className="workspace-loading-note">
                <Loader2 size={16} className="spin" />
                <span>{copy.loadingNote}</span>
              </div>
              <div className="ws-skeleton" aria-hidden="true">
                <div className="ws-sk-line w-40" />
                <div className="ws-sk-line w-75 tall" />
                <div className="ws-sk-line w-60" />
                <div className="ws-sk-block wide" />
                <div className="ws-sk-row">
                  <div className="ws-sk-block" />
                  <div className="ws-sk-block" />
                </div>
              </div>
            </div>
          ) : null}

          {isGenerating && hasLiveSections ? (
            <WorkspaceRenderer
              workspace={null}
              source={liveSource}
              data={data}
              locale={locale}
              isStreaming
              time={snapshotTime}
              referenceTime={snapshotTime}
              scope={scope}
              selectedPlayerId={selectedPlayerId}
              inspectedMoment={inspectedMoment}
              onSelectPlayer={onSelectPlayer}
              onInspectMoment={onInspectMoment}
              onAskFollowUp={onAskFollowUp}
              onError={onWorkspaceError}
            />
          ) : null}

          {showCompleted && activeWorkspace ? (
            <WorkspaceRenderer
              workspace={activeWorkspace}
              data={data}
              locale={locale}
              isStreaming={false}
              time={snapshotTime}
              referenceTime={snapshotTime}
              scope={scope}
              selectedPlayerId={selectedPlayerId}
              inspectedMoment={inspectedMoment}
              onSelectPlayer={onSelectPlayer}
              onInspectMoment={onInspectMoment}
              onAskFollowUp={onAskFollowUp}
              onError={onWorkspaceError}
            />
          ) : null}

          {parseError && !isGenerating ? (
            <div className="inline-alert" role="alert">
              <strong>{copy.renderIssueTitle}</strong>
              <span>{parseError}</span>
            </div>
          ) : null}
        </div>

        {showCompleted ? (
          <p className="workspace-foot">
            <span className="foot-dot" aria-hidden="true" />
            {copy.workspaceFoot}
          </p>
        ) : null}
      </div>
    </div>
  )
}
