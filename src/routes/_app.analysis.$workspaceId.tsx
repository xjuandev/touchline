import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { InvestigationView } from '../components/InvestigationView'
import { useMatchRoom } from '../components/MatchRoomApp'
import { matchData } from '../data/match'
import type { WorkspaceRecord } from '../lib/workspaces/contract'
import { useMatchStore } from '../lib/store/match-store'
import { SHELL_COPY } from '../lib/shell-copy'
import { recordScope } from '../lib/temporal'

export const Route = createFileRoute('/_app/analysis/$workspaceId')({
  component: AnalysisRoute,
})

function WorkspaceMissing({ message, locale }: { message: string; locale: 'en' | 'es' }) {
  const copy = SHELL_COPY[locale]
  return (
    <div className="view-scroll">
      <div className="route-state">
        <span className="route-state-kicker">{copy.routeKicker}</span>
        <h1>{message}</h1>
        <p>{copy.missingDescription}</p>
        <Link to="/" className="ghost-btn route-state-link">{copy.backToRoom}</Link>
      </div>
    </div>
  )
}

function AnalysisRoute() {
  const { workspaceId } = Route.useParams()
  const room = useMatchRoom()
  const { adoptWorkspace, mergeSavedWorkspace, savedWorkspaces, savedLoaded, activeWorkspace, isGenerating, removedWorkspaceId } = room
  const { state } = useMatchStore()
  const copy = SHELL_COPY[state.locale]
  const data = matchData
  const isLive = workspaceId === 'live'

  const active = activeWorkspace
  const record: WorkspaceRecord | null = active?.id === workspaceId
    ? active
    : savedWorkspaces.find((r) => r.id === workspaceId) ?? null
  const [lookup, setLookup] = useState<'idle' | 'loading' | 'missing'>('idle')

  useEffect(() => {
    if (isLive) return
    // A new question is being generated from this route: never re-adopt (and abort) it.
    if (isGenerating) return
    if (active?.id === workspaceId) return
    if (removedWorkspaceId === workspaceId) {
      setLookup('missing')
      return
    }
    const saved = savedWorkspaces.find((r) => r.id === workspaceId)
    if (saved) {
      adoptWorkspace(saved)
      return
    }
    if (!savedLoaded) return
    let cancelled = false
    setLookup('loading')
    fetch(`/api/workspace?id=${encodeURIComponent(workspaceId)}`, { cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) return null
        const payload = (await res.json()) as { workspace?: WorkspaceRecord | null }
        return payload.workspace ?? null
      })
      .then((found) => {
        if (cancelled) return
        if (found) {
          mergeSavedWorkspace(found)
          adoptWorkspace(found)
        } else {
          setLookup('missing')
        }
      })
      .catch(() => {
        if (!cancelled) setLookup('missing')
      })
    return () => {
      cancelled = true
    }
  }, [isLive, isGenerating, workspaceId, active?.id, savedWorkspaces, savedLoaded, removedWorkspaceId, adoptWorkspace, mergeSavedWorkspace])

  const sharedProps = {
    data,
    locale: state.locale,
    selectedPlayerId: state.selectedPlayerId,
    onSelectPlayer: room.handleSelectPlayer,
    onClearPlayer: room.handleClearPlayer,
    onInspectMoment: room.inspectMoment,
    onAskFollowUp: room.handleAskFollowUp,
    onSaveAnalysis: room.saveActiveWorkspace,
    onWorkspaceError: room.handleWorkspaceError,
  } as const

  if (isLive) {
    if (!room.isGenerating) {
      return <WorkspaceMissing message={copy.missingComposing} locale={state.locale} />
    }
    const liveScope = room.analysisScope
    return (
      <div className="view-enter">
        <InvestigationView
          {...sharedProps}
          question={room.activeQuestion || copy.composingQuestion}
          activeWorkspace={null}
          streamingSource={room.streamingSource}
          isGenerating
          parseError={room.parseError}
          referenceTime={liveScope?.toSeconds ?? null}
          scope={liveScope}
          inspectedMoment={room.inspectedMoment}
        />
      </div>
    )
  }

  if (!record) {
    if (lookup === 'missing') {
      return <WorkspaceMissing message={copy.missingUnavailable} locale={state.locale} />
    }
    return (
      <div className="view-scroll">
        <div className="route-state" role="status">
          <Loader2 size={20} className="spin" />
          <h1>{copy.openingTitle}</h1>
          <p>{copy.openingDescription}</p>
        </div>
      </div>
    )
  }

  const recordAnalysisScope = recordScope(record)
  const scope = room.analysisScope && room.analysisScope.toSeconds === recordAnalysisScope.toSeconds && room.analysisScope.fromSeconds === recordAnalysisScope.fromSeconds
    ? room.analysisScope
    : recordAnalysisScope

  return (
    <div className="view-enter" key={record.id}>
      <InvestigationView
        {...sharedProps}
        question={record.question}
        activeWorkspace={record}
        streamingSource=""
        isGenerating={false}
        parseError=""
        referenceTime={recordAnalysisScope.toSeconds}
        scope={scope}
        inspectedMoment={room.inspectedMoment}
        newDataAvailable={room.hasNewData}
        onUpdateToLive={room.updateAnalysisToLive}
        isUpdating={room.isGenerating}
      />
    </div>
  )
}
