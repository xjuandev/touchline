import { createContext, useContext } from 'react'
import type { MatchData } from '../../data/types'
import type { MatchDataProvider } from '../match/provider'
import type { Locale } from '../i18n'
import type { AnalysisScope } from '../temporal'
import type { InspectMomentRequest } from '../inspection'

export interface WorkspaceContextValue {
  /** Raw match dataset (team names, players, static metadata). */
  data: MatchData
  /** Match Data Provider: the only source of positions, events and metrics. */
  match: MatchDataProvider
  locale: Locale
  time: number
  /** Generation-time clock for snapshot comparisons; null for live-bound pitches. */
  referenceTime: number | null
  /** Analysis scope (from/to) persisted with the workspace; null while streaming without a scope. */
  scope: AnalysisScope | null
  selectedPlayerId: string | null
  setSelectedPlayer: (id: string) => void
  /** Focused evidence inspection (never changes the analysis scope). */
  inspectedMoment: InspectMomentRequest | null
  inspectMoment: (request: InspectMomentRequest) => void
  /** Chart marks open a focused inspection at that recorded event/time. */
  seekEvent: (id: string) => void
  seekTime: (seconds: number) => void
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('OpenUI components must be rendered inside WorkspaceContext')
  return ctx
}
