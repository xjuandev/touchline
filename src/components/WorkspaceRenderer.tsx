import { Renderer } from '@openuidev/react-lang'
import { memo, useCallback, useMemo } from 'react'
import { touchlineLibrary } from '../lib/openui/library'
import { WorkspaceContext, type WorkspaceContextValue } from '../lib/openui/context'
import type { MatchData } from '../data/types'
import type { WorkspaceRecord } from '../lib/workspaces/contract'
import { getMatchDataProvider } from '../lib/match/provider'
import type { Locale } from '../lib/i18n'
import type { AnalysisScope } from '../lib/temporal'
import type { InspectMomentRequest } from '../lib/inspection'
import { eventTimeSeconds } from '../lib/match-state'

type GeneratedAction = {
  type?: string
  humanFriendlyMessage?: string
  params?: Record<string, unknown>
}

export interface WorkspaceRendererProps {
  /** Saved workspace definition (from the dev provider or the real OpenUI provider; same contract). */
  workspace: WorkspaceRecord | null
  /** Live OpenUI Lang source while the workspace is still streaming. */
  source?: string | null
  data: MatchData
  locale: Locale
  isStreaming?: boolean
  time: number
  referenceTime?: number | null
  scope?: AnalysisScope | null
  selectedPlayerId: string | null
  inspectedMoment?: InspectMomentRequest | null
  onSelectPlayer: (id: string) => void
  onInspectMoment: (moment: InspectMomentRequest) => void
  onAskFollowUp?: (question: string) => void
  onError?: (errors: unknown[]) => void
}

/**
 * Provider-agnostic OpenUI renderer. It always renders `workspace.definition.source`
 * (OpenUI Lang) through the real library and binds components to live match data via
 * the workspace context and Match Data Provider. Moving the replay clock, seeking
 * evidence or selecting a player only re-renders this tree; it never re-calls the model.
 */
export const WorkspaceRenderer = memo(function WorkspaceRenderer(props: WorkspaceRendererProps) {
  const { workspace } = props
  const source = props.source ?? workspace?.definition.source ?? ''
  const match = useMemo(() => getMatchDataProvider(props.data), [props.data])

  const value = useMemo<WorkspaceContextValue>(() => ({
    data: props.data,
    match,
    locale: props.locale,
    time: props.time,
    referenceTime: props.referenceTime ?? null,
    scope: props.scope ?? null,
    selectedPlayerId: props.selectedPlayerId,
    setSelectedPlayer: props.onSelectPlayer,
    inspectedMoment: props.inspectedMoment ?? null,
    inspectMoment: props.onInspectMoment,
    seekEvent: (id: string) => {
      const event = props.data.events.find((e) => e.id === id)
      if (!event) return
      props.onInspectMoment({
        timeSeconds: eventTimeSeconds(event),
        eventId: event.id,
        evidenceId: event.id,
        playerIds: event.playerId ? [event.playerId] : [],
      })
    },
    seekTime: (seconds: number) => props.onInspectMoment({ timeSeconds: seconds }),
  }), [props.data, match, props.locale, props.time, props.referenceTime, props.scope, props.selectedPlayerId, props.inspectedMoment, props.onSelectPlayer, props.onInspectMoment])

  const onAction = useCallback((event: GeneratedAction) => {
    const message = (event.humanFriendlyMessage || (typeof event.params?.question === 'string' ? event.params.question : '')).trim()
    if ((event.type === 'continue_conversation' || event.type === 'ToAssistant') && message) props.onAskFollowUp?.(message)
  }, [props.onAskFollowUp])

  return (
    <WorkspaceContext.Provider value={value}>
      <Renderer
        key={workspace?.id ?? 'openui-stream'}
        library={touchlineLibrary}
        response={source}
        isStreaming={props.isStreaming ?? false}
        onAction={onAction}
        onError={props.onError}
      />
    </WorkspaceContext.Provider>
  )
})
