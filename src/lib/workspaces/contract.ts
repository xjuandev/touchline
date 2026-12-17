import type { PerspectiveId } from '../../data/types'
import type { MatchFactSheet } from '../analytics'
import type { Locale } from '../i18n'
import type { AnalysisScope } from '../temporal'

export type { AnalysisScope }

export const WORKSPACE_FORMAT = 'openui-lang' as const
export const WORKSPACE_SCHEMA_VERSION = 1
/** Bumped whenever the OpenUI component library changes shape. Older records are ignored, never rendered. */
export const COMPONENT_LIBRARY_VERSION = '2.2.0'

export type WorkspaceProviderId = 'mock' | 'openui'

/** Supported demo investigations (Query A & Query B) plus legacy intents kept for saved-record compatibility. */
export type TacticalIntent =
  | 'spatial-occupation'
  | 'recorded-ball-actions'
  | 'space-behind-right-back'
  | 'pressing-comparison'
  | 'chance-creation'
  | 'momentum'
  | 'turnovers'
  | 'player-impact'
  | 'fallback'

export type DataDependency = 'tracking' | 'pressing' | 'events' | 'evidence' | 'metrics' | 'stats'

export type ContextResolution = 'compatible' | 'fallback'

export interface ResolvedContext {
  question: string
  locale?: Locale
  primaryPerspective: PerspectiveId
  secondaryPerspectives: PerspectiveId[]
  intent: TacticalIntent
  resolution: ContextResolution
  dataDependencies: DataDependency[]
  requiredCapabilities: string[]
  relevantPlayerIds: string[]
  relevantEventIds: string[]
  /** Evidence moments selected for this question and this analysis scope (the only ids the workspace may cite). */
  relevantEvidenceIds: string[]
  /** Time range used to answer the question (independent from the playback cursor). */
  analysisScope: AnalysisScope
  scopeModifiers: string[]
  confidence: number
  isFallback: boolean
  reason: string
}

export interface WorkspaceDefinition {
  format: typeof WORKSPACE_FORMAT
  /** Real OpenUI Lang program (same format for the dev fixture provider and the real OpenUI provider). */
  source: string
  components: string[]
  capabilities: string[]
  requiredCapabilities: string[]
  missingCapabilities: string[]
  dataDependencies: DataDependency[]
  schemaVersion: number
  libraryVersion: string
}

export interface WorkspaceGenerationInput {
  question: string
  locale?: Locale
  matchId: string
  /** Analysis cutoff in seconds (equal to scope.toSeconds). */
  time: number
  /** Analysis scope used to answer the question. */
  scope: AnalysisScope
  factSheet: MatchFactSheet
  resolvedContext: ResolvedContext
  playerIds: string[]
  eventIds: string[]
  /** Present when updating an existing analysis to live: preserve its composition when compatible. */
  previousWorkspace?: {
    id: string
    lineageId: string
    version: number
    intent: TacticalIntent
    components: string[]
  }
}

export interface WorkspaceGenerationMetadata {
  provider: WorkspaceProviderId
  fixtureId?: string
  model?: string
  endpoint?: string
  attempts?: string[]
  latencyMs?: number
  [key: string]: unknown
}

export interface WorkspaceGenerationResult {
  definition: WorkspaceDefinition
  provider: WorkspaceProviderId
  metadata: WorkspaceGenerationMetadata
}

export interface WorkspaceGenerateHooks {
  /** Optional live stream of OpenUI Lang source as the provider composes it. */
  onSourceDelta?: (delta: string) => void
}

export interface WorkspaceProvider {
  readonly id: WorkspaceProviderId
  generate(input: WorkspaceGenerationInput, hooks?: WorkspaceGenerateHooks): Promise<WorkspaceGenerationResult>
}

export interface WorkspaceMetadata {
  title?: string
  notes?: string
  tags?: string[]
  archived?: boolean
}

export interface WorkspaceRecord {
  id: string
  matchId: string
  question: string
  /** Time range this investigation answers (independent from the playback cursor). */
  analysisScope: AnalysisScope
  /** Root workspace id of an analysis lineage; bumps create new records instead of overwriting. */
  lineageId: string
  /** Previous version id when this record was created by "Update analysis to live". */
  parentId?: string
  primaryPerspective: PerspectiveId
  secondaryPerspectives: PerspectiveId[]
  intent: TacticalIntent
  resolution: ContextResolution
  contextSignature: string
  definition: WorkspaceDefinition
  libraryVersion: string
  schemaVersion: number
  provider: WorkspaceProviderId
  /** UI language used to generate the workspace. */
  locale?: Locale
  generationMetadata: WorkspaceGenerationMetadata
  metadata: WorkspaceMetadata
  createdAt: string
  updatedAt: string
  version: number
}

/* ------------------------------------------------------------------ */
/* Capability mapping (small, focused component library)               */
/* ------------------------------------------------------------------ */

export const COMPONENT_CAPABILITIES: Record<string, string[]> = {
  TacticalWorkspace: [],
  TacticalSummary: ['summary'],
  TacticalPitch: ['pitch', 'tracking'],
  MovementOverlay: ['movement', 'tracking'],
  EvidenceList: ['evidence'],
  PressingHeatmapComparison: ['pressing-heatmap', 'pressing', 'comparison'],
  MetricComparison: ['metrics', 'pressing', 'comparison'],
  PlayerFocus: ['player-focus'],
  ShotMap: ['shots', 'pitch', 'chance'],
  ShotZones: ['shots', 'zones', 'chance'],
  MomentumChart: ['momentum', 'timeline', 'territory'],
  TurnoverMap: ['turnover', 'tracking', 'pitch'],
  PlayerImpact: ['player-impact', 'player-comparison', 'metrics'],
  XgDistribution: ['xg', 'shots', 'chance'],
  TerritoryHeatmap: ['territory', 'territory-control', 'tracking'],
  PassNetwork: ['passing', 'player-network', 'midfield'],
  TeamSpatialOccupationMap: ['spatial-occupation', 'pitch', 'tracking'],
  SpatialOccupationOverTime: ['spatial-occupation', 'spatial-over-time', 'tracking'],
  ActionTimeline: ['action-timeline', 'recorded-actions'],
  PlayerActionSummary: ['player-action-summary', 'recorded-actions'],
  ActionTypeDistribution: ['action-type-distribution', 'recorded-actions'],
}

const COMPONENT_NAMES = Object.keys(COMPONENT_CAPABILITIES)

export function analyzeOpenUISource(source: string): { components: string[]; capabilities: string[] } {
  const components = COMPONENT_NAMES.filter((name) => new RegExp(`\\b${name}\\s*\\(`).test(source))
  const caps = new Set<string>()
  for (const name of components) {
    for (const cap of COMPONENT_CAPABILITIES[name] ?? []) caps.add(cap)
  }
  // A space-focused pitch carries the spatial diagnosis even if the model only emits TacticalPitch.
  if (/TacticalPitch\s*\([^)]*space-behind-right-back/.test(source)) caps.add('pitch')
  return { components, capabilities: [...caps].sort() }
}

export function createWorkspaceDefinition(source: string, context: ResolvedContext): WorkspaceDefinition {
  const { components, capabilities } = analyzeOpenUISource(source)
  const missingCapabilities = context.requiredCapabilities.filter((cap) => !capabilities.includes(cap))
  return {
    format: WORKSPACE_FORMAT,
    source,
    components,
    capabilities,
    requiredCapabilities: [...context.requiredCapabilities],
    missingCapabilities,
    dataDependencies: [...context.dataDependencies],
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    libraryVersion: COMPONENT_LIBRARY_VERSION,
  }
}

export function definitionSatisfiesContext(definition: WorkspaceDefinition, context: ResolvedContext): { ok: boolean; missing: string[] } {
  const missing = context.requiredCapabilities.filter((cap) => !definition.capabilities.includes(cap))
  return { ok: missing.length === 0, missing }
}

export function compatibilityIssues(record: Pick<WorkspaceRecord, 'schemaVersion' | 'libraryVersion' | 'definition'>): string[] {
  const issues: string[] = []
  if (record.schemaVersion !== WORKSPACE_SCHEMA_VERSION) {
    issues.push(`schemaVersion ${record.schemaVersion} no compatible con ${WORKSPACE_SCHEMA_VERSION}`)
  }
  if (record.libraryVersion !== COMPONENT_LIBRARY_VERSION) {
    issues.push(`libraryVersion ${record.libraryVersion} no compatible con ${COMPONENT_LIBRARY_VERSION}`)
  }
  if (record.definition.schemaVersion !== record.schemaVersion) {
    issues.push('la definición y el registro tienen schemaVersion distinto')
  }
  if (record.definition.libraryVersion !== record.libraryVersion) {
    issues.push('la definición y el registro tienen libraryVersion distinta')
  }
  if (record.definition.format !== WORKSPACE_FORMAT) {
    issues.push(`formato de definición no soportado: ${String(record.definition.format)}`)
  }
  return issues
}

/** Stable signature of the analytical context (never includes the raw question). */
export function contextSignature(context: ResolvedContext): string {
  const caps = [...context.requiredCapabilities].sort().join(',')
  const deps = [...context.dataDependencies].sort().join(',')
  const mods = [...context.scopeModifiers].sort().join(',')
  const players = [...context.relevantPlayerIds].sort().join(',')
  const evidence = [...context.relevantEvidenceIds].sort().join(',')
  const scope = context.analysisScope
  const scopeKey = `${scope.fromSeconds}-${scope.toSeconds}-${scope.kind}`
  return [context.intent, context.primaryPerspective, caps, deps, mods, players, evidence, scopeKey, context.locale ?? 'en'].join('|')
}
