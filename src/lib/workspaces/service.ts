import { matchData } from '../../data/match'
import type { MatchData } from '../../data/types'
import { getMatchDataProvider } from '../match/provider'
import { eventTimeSeconds } from '../match-state'
import { evidenceTimeSeconds, selectedEvidenceFacts } from '../evidence'
import {
  COMPONENT_LIBRARY_VERSION,
  WORKSPACE_SCHEMA_VERSION,
  compatibilityIssues,
  createWorkspaceDefinition,
  definitionSatisfiesContext,
  type ResolvedContext,
  type WorkspaceGenerationInput,
  type WorkspaceProvider,
  type WorkspaceProviderId,
  type WorkspaceRecord,
} from './contract'
import { WorkspaceProviderError } from './errors'
import { validateOpenUILang } from './parser'
import { getConfiguredProviderId, getWorkspaceProvider, normalizeProviderId } from './providers'
import { getWorkspaceRepository, type WorkspaceRepository } from './repository'
import { getProviderSupportQuestions } from './sqlite-store'
import { resolveTacticalContext } from './context'
import type { Locale } from '../i18n'
import {
  clampScope,
  isValidScope,
  resolveAnalysisScope,
  type AnalysisScope,
} from '../temporal'

export interface WorkspaceServiceInput {
  question: string
  /** Analysis cutoff in seconds (defaults to scope.toSeconds). */
  time?: number
  locale?: string
  matchId?: string
  /** Inherited or caller-resolved scope; explicit temporal phrases still override unless updating an existing analysis. */
  scope?: AnalysisScope | null
  /** Latest fully processed provider timestamp at submission time. */
  processedThroughSeconds?: number
  /** When set, generates a new version of this analysis (preserving composition) without overwriting it. */
  updateFromWorkspaceId?: string
}

export interface WorkspaceServiceResolvedInfo {
  resolvedContext: ResolvedContext
  providerConfigured: WorkspaceProviderId
  reused: boolean
  workspace: WorkspaceRecord | null
}

export interface WorkspaceServiceHooks {
  onResolved?: (info: WorkspaceServiceResolvedInfo) => void
  onGenerating?: (info: { providerConfigured: WorkspaceProviderId }) => void
  onSourceDelta?: (delta: string) => void
}

export interface WorkspaceServiceOptions {
  provider?: WorkspaceProvider
  providerId?: WorkspaceProviderId
  repository?: WorkspaceRepository
  data?: MatchData
  hooks?: WorkspaceServiceHooks
}

export interface WorkspaceServiceResponse {
  workspace: WorkspaceRecord
  reused: boolean
  resolvedContext: ResolvedContext
  providerConfigured: WorkspaceProviderId
  providerUsed: WorkspaceProviderId
  schemaVersion: number
  libraryVersion: string
}

function scopeMessage(locale: Locale, question = ''): string {
  const asksPpda = /\bppda\b/i.test(question)
  const asksXg = /\bxg\b|expected goals|goles esperados/i.test(question)
  if (locale === 'es') {
    const base = 'No puedo responder eso con los datos verificados de esta demo. Este partido de SoccerTrack v2 admite dos investigaciones: ocupación espacial de ambos equipos durante la primera parte (a partir de posiciones registradas de jugadores; no es posesión) y acciones de balón registradas (pases, conducciones, centros, tiros y resto de acciones con sus tiempos originales). No se fabrican posiciones de balón, receptores de pase, redes de pase, xG ni PPDA, y solo se usan anotaciones del partido seleccionado.'
    const extra = asksPpda ? ' El PPDA no se calcula porque no hay pases con marca temporal por posesión en estas anotaciones.' : asksXg ? ' El xG no está anotado en estas anotaciones y no se estima.' : ''
    return `${base}${extra}`
  }
  const base = 'I can’t answer that from the verified data in this demo. This SoccerTrack v2 match supports two investigations: both teams’ spatial occupation during the first half (from recorded player positions; not possession) and recorded ball actions (passes, drives, crosses, shots and the other recorded actions with original timestamps). Ball positions, pass recipients, pass networks, xG and PPDA are not fabricated, and only annotations from the selected match are used.'
  const extra = asksPpda ? ' PPDA is not calculated because these annotations do not timestamp passes by possession.' : asksXg ? ' xG is not annotated in this dataset and is not estimated.' : ''
  return `${base}${extra}`
}

function insufficientEvidenceMessage(locale: Locale): string {
  return locale === 'es'
    ? 'No hay evidencia registrada suficiente para esa investigación dentro de este ámbito temporal. Prueba con un periodo más amplio o actualiza el análisis.'
    : 'There is not enough recorded evidence for that investigation inside this time scope yet. Try a wider period or update the analysis.'
}

/**
 * Generate → Persist → Bind → Render → Refresh → Reuse.
 *
 * 1. Resolve the question against the two supported verified investigations (honest fallback otherwise).
 * 2. Reuse a compatible persisted workspace before spending provider credits.
 * 3. Otherwise call the configured provider (never silently falling back to the dev provider).
 * 4. Re-validate the returned OpenUI Lang with the real TOUCHLINE library and persist the record.
 */
export async function resolveAndGenerateWorkspace(
  input: WorkspaceServiceInput,
  options: WorkspaceServiceOptions = {},
): Promise<WorkspaceServiceResponse> {
  const locale: Locale = input.locale === 'es' ? 'es' : 'en'
  const question = (input.question ?? '').trim()
  if (!question) {
    throw new WorkspaceProviderError(
      locale === 'en' ? 'Write a question to generate a tactical investigation.' : 'Escribe una pregunta para generar una investigación táctica.',
      400,
      {},
      'EMPTY_QUESTION',
    )
  }

  const data = options.data ?? matchData
  const providerId = options.providerId ?? getConfiguredProviderId()
  const provider = options.provider ?? getWorkspaceProvider(providerId)
  const repository = options.repository ?? getWorkspaceRepository()
  const matchId = input.matchId ?? data.id
  const duration = data.durationSeconds
  const fallbackTime = Number.isFinite(input.time) ? Math.max(0, Math.min(duration, Number(input.time))) : 0
  const inherited = isValidScope(input.scope) ? clampScope(input.scope, duration) : null
  const processedLimit = typeof input.processedThroughSeconds === 'number' && Number.isFinite(input.processedThroughSeconds)
    ? Math.max(0, Math.min(duration, input.processedThroughSeconds))
    : (inherited ? duration : fallbackTime)

  // Updating an existing analysis uses the caller's resolved scope; new/follow-up questions
  // inherit the session scope unless the question itself requests an explicit period.
  const scope: AnalysisScope = input.updateFromWorkspaceId && inherited
    ? inherited
    : resolveAnalysisScope({
        question,
        inheritedScope: inherited,
        processedThroughSeconds: processedLimit,
        durationSeconds: duration,
      }).scope
  const time = scope.toSeconds

  const previous = input.updateFromWorkspaceId ? await repository.getById(input.updateFromWorkspaceId) : null
  const updatePrevious = previous && previous.matchId === matchId ? previous : null

  const rawContext = resolveTacticalContext(question, time, data, scope)
  const context: ResolvedContext = { ...rawContext, locale, analysisScope: scope }

  if (context.isFallback || context.intent === 'fallback') {
    throw new WorkspaceProviderError(scopeMessage(locale, question), 422, {
      supportedQuestions: getProviderSupportQuestions(providerId, locale),
      availableData: locale === 'es'
        ? ['tracking 5 Hz de SoccerTrack v2 (posiciones de jugadores y balón registrado)', 'acciones de balón registradas (2252 acciones del partido 117093)']
        : ['SoccerTrack v2 5 Hz tracking (recorded player positions and ball)', 'recorded ball actions (2,252 actions for match 117093)'],
    }, 'UNSUPPORTED_QUESTION')
  }

  const occurred = new Set(
    data.events
      .filter((e) => {
        const t = eventTimeSeconds(e)
        return t <= time + (time >= data.durationSeconds - 1 ? 2 : 0.5) && t >= scope.fromSeconds - 0.5
      })
      .map((e) => e.id),
  )
  context.relevantEventIds = context.relevantEventIds.filter((id) => occurred.has(id))
  context.relevantEvidenceIds = context.relevantEvidenceIds.filter((id) => {
    const momentTime = evidenceTimeSeconds(data, id)
    return momentTime != null && momentTime >= scope.fromSeconds - 0.5 && momentTime <= time + 0.5
  })

  if (context.relevantEvidenceIds.length === 0) {
    throw new WorkspaceProviderError(insufficientEvidenceMessage(locale), 422, {
      intent: context.intent,
      clockSeconds: time,
      supportedQuestions: getProviderSupportQuestions(providerId, locale),
    }, 'INSUFFICIENT_EVIDENCE')
  }

  // Reuse an existing compatible workspace before spending provider credits.
  const existing = await repository.findReusable({ matchId, context, provider: providerId })
  if (existing) {
    console.info(`[touchline] reusing saved workspace ${existing.id} | provider=${providerId} | provider call skipped`)
    options.hooks?.onResolved?.({ resolvedContext: context, providerConfigured: providerId, reused: true, workspace: existing })
    options.hooks?.onSourceDelta?.(existing.definition.source)
    return {
      workspace: existing,
      reused: true,
      resolvedContext: context,
      providerConfigured: providerId,
      providerUsed: existing.provider,
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      libraryVersion: COMPONENT_LIBRARY_VERSION,
    }
  }

  const matchProvider = getMatchDataProvider(data)
  const factSheet = {
    ...matchProvider.getFactSheet(time, scope),
    selectedEvidence: selectedEvidenceFacts(data, context.relevantEvidenceIds, locale),
  }
  const generationInput: WorkspaceGenerationInput = {
    question,
    locale,
    matchId,
    time,
    scope,
    factSheet,
    resolvedContext: context,
    playerIds: matchProvider.getPlayerIds(),
    eventIds: matchProvider.getEventIds(),
    ...(updatePrevious
      ? {
          previousWorkspace: {
            id: updatePrevious.id,
            lineageId: updatePrevious.lineageId ?? updatePrevious.id,
            version: updatePrevious.version,
            intent: updatePrevious.intent,
            components: updatePrevious.definition.components,
          },
        }
      : {}),
  }

  options.hooks?.onResolved?.({ resolvedContext: context, providerConfigured: providerId, reused: false, workspace: null })
  options.hooks?.onGenerating?.({ providerConfigured: providerId })

  let deltaSent = false
  const providerHooks = options.hooks?.onSourceDelta
    ? {
        onSourceDelta: (delta: string) => {
          if (!delta) return
          deltaSent = true
          options.hooks?.onSourceDelta?.(delta)
        },
      }
    : undefined

  let result
  try {
    result = await provider.generate(generationInput, providerHooks)
  } catch (error) {
    if (error instanceof WorkspaceProviderError) throw error
    throw new WorkspaceProviderError(
      error instanceof Error ? error.message : 'Error del proveedor de workspaces.',
      502,
      { provider: providerId },
      'WORKSPACE_PROVIDER_FAILED',
    )
  }

  if (result.provider !== providerId) {
    throw new WorkspaceProviderError(
      `El proveedor configurado es "${providerId}" pero devolvió un resultado de "${result.provider}".`,
      502,
      { providerConfigured: providerId, providerUsed: result.provider },
      'WORKSPACE_PROVIDER_MISMATCH',
    )
  }

  // Backend is the source of truth: re-validate the OpenUI Lang program and derive capabilities from the real source.
  const sourceValidation = validateOpenUILang(result.definition.source)
  if (!sourceValidation.valid) {
    throw new WorkspaceProviderError(
      'El workspace devuelto por el proveedor no supera la validación OpenUI del backend.',
      502,
      { errors: sourceValidation.errors, provider: providerId },
      'BACKEND_INVALID_WORKSPACE',
    )
  }
  const definition = createWorkspaceDefinition(result.definition.source, context)
  if (definition.schemaVersion !== WORKSPACE_SCHEMA_VERSION || definition.libraryVersion !== COMPONENT_LIBRARY_VERSION) {
    throw new WorkspaceProviderError('La definición del workspace no es compatible con el esquema o la librería actual.', 502, {
      schemaVersion: definition.schemaVersion,
      libraryVersion: definition.libraryVersion,
      expectedSchemaVersion: WORKSPACE_SCHEMA_VERSION,
      expectedLibraryVersion: COMPONENT_LIBRARY_VERSION,
    }, 'INCOMPATIBLE_WORKSPACE_DEFINITION')
  }
  const coverage = definitionSatisfiesContext(definition, context)
  if (!coverage.ok && providerId !== 'openui') {
    throw new WorkspaceProviderError(
      `El workspace no cubre las capacidades requeridas por la pregunta: ${coverage.missing.join(', ')}.`,
      502,
      { missingCapabilities: coverage.missing, provider: providerId },
      'MISSING_WORKSPACE_CAPABILITIES',
    )
  }
  if (!coverage.ok) {
    console.warn(`[touchline] openui workspace omits advisory capabilities: ${coverage.missing.join(', ')}`)
  }

  if (options.hooks?.onSourceDelta && !deltaSent) {
    options.hooks.onSourceDelta(definition.source)
  }

  const lineageId = updatePrevious ? (updatePrevious.lineageId ?? updatePrevious.id) : undefined
  const parentId = updatePrevious?.id
  const version = updatePrevious ? updatePrevious.version + 1 : undefined
  const record = await repository.save({
    matchId,
    question,
    context,
    definition,
    provider: result.provider,
    analysisScope: scope,
    lineageId,
    parentId,
    version,
    generationMetadata: {
      ...result.metadata,
      provider: result.provider,
      referenceTimeSeconds: time,
      scopeFromSeconds: scope.fromSeconds,
      scopeToSeconds: scope.toSeconds,
      scopeKind: scope.kind,
      ...(scope.windowMinutes ? { scopeWindowMinutes: scope.windowMinutes } : {}),
      ...(lineageId ? { lineageId } : {}),
      ...(parentId ? { parentId } : {}),
      ...(version ? { version } : {}),
      ...(result.provider === 'mock' || result.provider === 'openui' ? {} : {}),
      ...(coverage.ok ? {} : { coverageWarnings: coverage.missing }),
    },
    metadata: {
      ...(updatePrevious ? { title: updatePrevious.metadata.title } : {}),
    },
  })

  return {
    workspace: record,
    reused: false,
    resolvedContext: context,
    providerConfigured: providerId,
    providerUsed: record.provider,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    libraryVersion: COMPONENT_LIBRARY_VERSION,
  }
}

/** Lists persisted workspaces for the Saved investigations drawer. */
export async function listSavedWorkspaces(options: { matchId?: string; includeArchived?: boolean; repository?: WorkspaceRepository } = {}) {
  const repository = options.repository ?? getWorkspaceRepository()
  return repository.list({ matchId: options.matchId ?? matchData.id, includeArchived: options.includeArchived })
}

/** Deletes a persisted workspace by id. */
export async function deleteSavedWorkspace(id: string, repository?: WorkspaceRepository) {
  return (repository ?? getWorkspaceRepository()).delete(id)
}

/** Loads a persisted workspace by id. */
export async function getSavedWorkspace(id: string, repository?: WorkspaceRepository) {
  return (repository ?? getWorkspaceRepository()).getById(id)
}

/** Idempotently saves an existing compatible workspace snapshot (explicit manual save from analysis). */
export async function saveWorkspaceRecord(record: WorkspaceRecord, repository?: WorkspaceRepository) {
  const issues = compatibilityIssues(record)
  if (issues.length > 0) {
    throw new WorkspaceProviderError('El análisis no es compatible con la versión actual del espacio de trabajo.', 409, { issues }, 'INCOMPATIBLE_WORKSPACE_DEFINITION')
  }
  return (repository ?? getWorkspaceRepository()).upsert(record)
}

export function configuredProviderIdSafe(): WorkspaceProviderId | 'invalid' {
  try {
    return getConfiguredProviderId()
  } catch {
    return 'invalid'
  }
}

export function parseProviderOverride(value: unknown): WorkspaceProviderId | null {
  return typeof value === 'string' ? normalizeProviderId(value) : null
}
