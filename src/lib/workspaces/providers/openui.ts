import OpenAI from 'openai'
import { openuiConfig } from '../../openui-env'
import { systemPrompt } from '../../openui/server-prompt'
import {
  createWorkspaceDefinition,
  definitionSatisfiesContext,
  type WorkspaceGenerationInput,
  type WorkspaceGenerateHooks,
  type WorkspaceGenerationResult,
  type WorkspaceProvider,
} from '../contract'
import { WorkspaceProviderError } from '../errors'
import { citedEvidenceIds } from '../../evidence'
import { cleanOpenUISource, validateOpenUILang } from '../parser'

type ChatClient = InstanceType<typeof OpenAI>
type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam

export interface OpenUICompletion {
  text: string
  metadata?: Record<string, unknown>
}

export interface OpenUIProviderOptions {
  apiKey?: string
  baseURL?: string
  model?: string
  /** Deterministic completion hook used by tests; the default calls the configured gateway. */
  complete?: (input: WorkspaceGenerationInput, messages: ChatMessage[]) => Promise<OpenUICompletion>
}

function normalizeModel(model: string): string {
  const trimmed = model.trim()
  // OpenUI Gateway model ids use the `{provider}/{model}` form unless a `c1/...` versioned id is given.
  return trimmed.includes('/') ? trimmed : `openai/${trimmed}`
}

function describeError(error: unknown): string {
  const e = error as {
    status?: number
    message?: string
    code?: string | null
    type?: string | null
    param?: string | null
    error?: unknown
  } | null
  const parts: string[] = []
  if (typeof e?.status === 'number') parts.push(`HTTP ${e.status}`)
  parts.push(e?.message || 'Error de generación.')
  if (e?.code) parts.push(`code=${e.code}`)
  if (e?.param) parts.push(`param=${e.param}`)
  if (e?.type) parts.push(`type=${e.type}`)
  if (e?.error && typeof e.error === 'object') {
    const inner = e.error as { message?: string; type?: string; code?: string }
    const detail = [inner.message, inner.type, inner.code].filter(Boolean).join(' / ')
    if (detail) parts.push(detail)
  }
  return parts.join(' · ')
}

function intentInstructions(input: WorkspaceGenerationInput): string {
  const c = input.resolvedContext
  switch (c.intent) {
    case 'spatial-occupation':
      return [
        'This is a SPATIAL-OCCUPATION investigation for both teams (SoccerTrack v2 pitch-space tracking).',
        'Compose exactly these sections in this order: TacticalSummary, TacticalPitch("...", "general"), TeamSpatialOccupationMap("..."), SpatialOccupationOverTime("..."), EvidenceList(all selected ids in chronological order).',
        'Do NOT include PressingHeatmapComparison, MetricComparison, ShotMap, ShotZones, MomentumChart, TurnoverMap, PlayerImpact, MovementOverlay, PlayerFocus or PassNetwork.',
        'Use ONLY factSheet.dataset.spatialOccupation and selectedEvidence inside the ANALYSIS SCOPE. Cite sample counts, average pitch-length positions (0% = left goal, 100% = right goal), team spans, central-area shares (centralLaneShare, middleThirdShare, centralZoneShare) and five-minute block values only when present. Never describe zone shares as possession or territory control: they are the share of each team’s tracked player-position samples per zone. If a team has zero samples, state that honestly.',
        'When the user asks about territory, controlling central areas or how occupation changed, answer directly with the tracked player-position sample shares, average positions and block trends, and state that this measures recorded positional occupation of players—not ball possession, territorial control or passing.',
        'In TacticalSummary mention that spatial occupation is not possession and that values come from recorded tracking positions inside the analysis scope.',
      ].join(' ')
    case 'recorded-ball-actions':
      return [
        'This is a RECORDED-BALL-ACTIONS investigation using SoccerTrack v2 recorded ball actions.',
        'Compose exactly these sections in this order: TacticalSummary, then ActionTimeline("..."), PlayerActionSummary("..."), ActionTypeDistribution("..."), EvidenceList(all selected ids in chronological order). Include TacticalPitch("...", "recorded-actions") immediately after TacticalSummary when factSheet.dataset.linkedActionLocations > 0 (linked recorded player locations exist); omit TacticalPitch when it is 0.',
        'Do NOT include TeamSpatialOccupationMap, SpatialOccupationOverTime, PressingHeatmapComparison, MetricComparison, ShotMap, ShotZones, MomentumChart, TurnoverMap, PlayerImpact, MovementOverlay, PlayerFocus, XgDistribution, TerritoryHeatmap or PassNetwork.',
        'Use ONLY factSheet.dataset.recordedBallActions (total, keyActionCounts, actionCountsByLabel, topPlayers, linkedActionLocations) and selectedEvidence inside the ANALYSIS SCOPE. Identify players by team and shirt number (player names are unavailable); never invent names. State that counts cover all recorded action types and that ball positions, pass recipients, pass networks, xG and PPDA are not inferred. In every visible string avoid technical data jargon such as "BAS", "actor", "annotations", "events" or "scope"; write for football staff (for example "recorded actions", "players", "period").',
        'When the user asks about midfield progression, connecting play, pass destinations, completed passes, turnovers or transitions, state clearly that those details are not recorded in the dataset; answer only with the recorded passes, drives and other actions per player and their timings, and never infer a pass destination, recipient, connection, progressive distance or turnover outcome.',
        'Never fabricate ball positions or pass endpoints: action locations, when shown, are the recorded location of the player at the recorded action.',
      ].join(' ')
    case 'space-behind-right-back':
      return [
        'This is a SPACE-BEHIND-RIGHT-BACK investigation.',
        'Compose exactly these sections in this order: TacticalSummary, TacticalPitch("...", "space-behind-right-back"), MovementOverlay("...", ["a8", "h2", "h3", "h6"]), PlayerFocus(["h2", "a8"], "..."), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include PressingHeatmapComparison, MetricComparison, ShotMap, ShotZones, MomentumChart, TurnoverMap or PlayerImpact.',
        'Explain why Y. Park (a8) is finding space behind J. Sato (h2), with R. Voss (h3) covering across and T. Bianchi (h6) outside the lane, using only the tracking facts in SELECTED EVIDENCE DETAIL and the fact sheet.',
        'If the scope modifier "window:most-recent-evidence" is present, say honestly that no snapshot falls inside the strict 10-minute window at this minute and that the most recent earlier moments are shown.',
      ].join(' ')
    case 'pressing-comparison': {
      const comparisons = input.resolvedContext.scopeModifiers.includes('comparison:first-vs-second-half')
      if (!comparisons) {
        return [
          'This is a PRESSING-ANALYSIS investigation for one analysis window (no explicit half-vs-half comparison).',
          'Compose exactly these sections in this order: TacticalSummary, PressingHeatmapComparison("...", "home", "analysis"), EvidenceList(all selected ids, "...", "...").',
          'Do NOT include MetricComparison, TacticalPitch, MovementOverlay, PlayerFocus, ShotMap, ShotZones, MomentumChart, TurnoverMap or PlayerImpact.',
          'PressingHeatmapComparison with layout "analysis" is the single primary visualization container: its Overview, Pressure Actions and Recoveries modes replace the same pitch view. All values come from tracking/events inside the ANALYSIS SCOPE only; never use full-match data or invent values, and state clearly when the scope has no valid samples/actions/recoveries.',
        ].join(' ')
      }
      return [
        'This is a PRESSING-COMPARISON investigation (explicit first half vs second half comparison).',
        'Compose exactly these sections in this order: TacticalSummary, PressingHeatmapComparison("...", "home", "comparison"), MetricComparison(["pressureRate", "highPressShare", "ballDistance"], "home", "..."), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include TacticalPitch, MovementOverlay, PlayerFocus, ShotMap, ShotZones, MomentumChart, TurnoverMap or PlayerImpact.',
        'Interpret the first-half vs second-half pressing numbers from the fact sheet only (pressureRate, highPressShare, ballDistance are computed by the components from tracking; never invent values). If the second half has not started at this minute (factSheet.match.clock before 45:00), say so honestly.',
      ].join(' ')
    }
    case 'chance-creation':
      return [
        'This is a CHANCE-CREATION investigation.',
        'Compose exactly these sections in this order: TacticalSummary, ShotMap("...", "home"), ShotZones("...", "home"), PlayerFocus([top shot takers from relevantPlayerIds], "...", false), XgDistribution("...", "home"), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include PressingHeatmapComparison, MetricComparison, TacticalPitch, MovementOverlay, MomentumChart, TurnoverMap or PlayerImpact.',
        'Use only recorded shot events for Northbridge inside the ANALYSIS SCOPE from the selectedEvidence / fact sheet. Cite shot counts, on-target, goals and zones exactly as given; xG is computed by XgDistribution from recorded shots and is not the full-match xG total.',
      ].join(' ')
    case 'momentum':
      return [
        'This is a TERRITORY-MOMENTUM investigation.',
        'Compose exactly these sections in this order: TacticalSummary, TerritoryHeatmap("..."), MomentumChart("...", "home"), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include any other analysis section.',
        'Summarise the territory blocks, territorial control and strongest spells honestly from the fact sheet and selected events inside the ANALYSIS SCOPE; the components compute every number from the tracking feed.',
      ].join(' ')
    case 'turnovers':
      return [
        'This is a TURNOVERS / TRANSITIONS investigation.',
        'Compose exactly these sections in this order: TacticalSummary, TurnoverMap("...", "home"), PlayerFocus(["h6", "h7"], "...", true), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include TacticalPitch, MovementOverlay, ShotMap, ShotZones, MomentumChart, PressingHeatmapComparison, MetricComparison or PlayerImpact.',
        'Describe where Northbridge lose and regain possession using the share-by-third behaviour of the TurnoverMap and only the selected recovery/transition events; never invent raw turnover totals.',
      ].join(' ')
    case 'player-impact':
      return [
        'This is a PLAYER-IMPACT comparison.',
        'Compose exactly these sections in this order: TacticalSummary, PassNetwork("...", "home"), PlayerImpact([relevantPlayerIds], "<metric>", "..."), PlayerFocus([same ids], "...", true), EvidenceList(all selected ids, "...", "...").',
        'Do NOT include TacticalPitch, MovementOverlay, ShotMap, ShotZones, MomentumChart, TurnoverMap, PressingHeatmapComparison or MetricComparison.',
        'Pick the metric enum value that best matches the question (rating, passes, progressivePasses, duelsWon or distanceKm); for midfield questions prefer progressivePasses. Use only the player metrics in the fact sheet; never invent values.',
      ].join(' ')
    default:
      return 'This question is outside the verified scope; return a minimal workspace if asked.'
  }
}

export function buildWorkspaceMessages(input: WorkspaceGenerationInput): ChatMessage[] {
  const c = input.resolvedContext
  const language = input.locale === 'es' ? 'Spanish (español)' : 'English'
  const selectedEvidence = input.factSheet.selectedEvidence
  const scope = input.scope ?? c.analysisScope
  const scopeLine = `ANALYSIS SCOPE: ${input.factSheet.match.analysisScope.from}–${input.factSheet.match.analysisScope.to} (${scope.kind}). Use ONLY tracking, events and metrics inside this range; the playback cursor is independent.`
  const updateLine = input.previousWorkspace
    ? `UPDATE OF EXISTING ANALYSIS (version ${input.previousWorkspace.version + 1}): keep the question and update the diagnosis for the new cutoff. PRESERVE THE EXISTING COMPOSITION when compatible: [${input.previousWorkspace.components.join(', ')}].`
    : ''
  return [
    { role: 'system', content: systemPrompt() },
    {
      role: 'user',
      content: [
        `USER QUESTION: ${input.question}`,
        `INTENT: ${c.intent}`,
        `RESPONSE LANGUAGE: ${language}. Every visible string must be in ${language}.`,
        `SELECTED EVIDENCE IDS (cite ALL of these in EvidenceList, in chronological order, and no others): ${c.relevantEvidenceIds.join(', ')}`,
        `SELECTED EVIDENCE DETAIL (JSON): ${JSON.stringify(selectedEvidence)}`,
        `SCOPE MODIFIERS: ${c.scopeModifiers.join(', ') || 'none'}`,
        scopeLine,
        ...(updateLine ? [updateLine] : []),
        `ANALYSIS CUTOFF (processed data): ${input.factSheet.match.clock} (${input.factSheet.match.period})`,
        `MATCH FACT SHEET (JSON): ${JSON.stringify(input.factSheet)}`,
        `COMPOSITION RULES FOR THIS INTENT: ${intentInstructions(input)}`,
        'Return ONLY raw OpenUI Lang with no markdown fences and no surrounding prose.',
      ].join('\n'),
    },
  ]
}

type Attempt = { stream: true; temperature?: number } | { stream: false; temperature?: number }

async function requestFromGateway(
  client: ChatClient,
  model: string,
  messages: ChatMessage[],
  hooks?: WorkspaceGenerateHooks,
): Promise<{ text: string; attempts: string[]; streamed: boolean }> {
  const attempts: Attempt[] = [
    { stream: true, temperature: 0.2 },
    { stream: true },
    { stream: false, temperature: 0.2 },
    { stream: false },
  ]
  const failures: string[] = []
  const endpoint = `${client.baseURL}/chat/completions`

  for (const [attemptIndex, attempt] of attempts.entries()) {
    const base = {
      model,
      messages,
      ...(attempt.temperature !== undefined ? { temperature: attempt.temperature } : {}),
    }
    const requestPayload = {
      endpoint,
      model,
      stream: attempt.stream,
      ...(attempt.temperature !== undefined ? { temperature: attempt.temperature } : {}),
      messages,
    }
    const attemptStarted = Date.now()
    const attemptLabel = `${attemptIndex + 1}/${attempts.length}`
    console.info(`[touchline][openui -> request] attempt ${attemptLabel} | endpoint=${endpoint} | model=${model} | stream=${attempt.stream} | temperature=${attempt.temperature ?? 'default'} | key=configured`)
    console.info(JSON.stringify(requestPayload, null, 2))
    let emittedThisAttempt = false
    try {
      if (attempt.stream) {
        const stream = await client.chat.completions.create({ ...base, stream: true })
        let text = ''
        for await (const part of stream) {
          const delta = part.choices[0]?.delta?.content
          if (delta) {
            text += delta
            if (hooks?.onSourceDelta) {
              emittedThisAttempt = true
              hooks.onSourceDelta(delta)
            }
          }
        }
        console.info(`[touchline][openui <- response] attempt ${attemptLabel} | endpoint=${endpoint} | model=${model} | stream=true | ${Date.now() - attemptStarted}ms`)
        console.info(JSON.stringify({ endpoint, model, stream: true, text }, null, 2))
        if (text.trim()) return { text, attempts: failures, streamed: emittedThisAttempt }
        failures.push('El modelo devolvió una respuesta vacía en streaming.')
      } else {
        const completion = await client.chat.completions.create({ ...base, stream: false })
        const text = completion.choices[0]?.message?.content ?? ''
        console.info(`[touchline][openui <- response] attempt ${attemptLabel} | endpoint=${endpoint} | model=${model} | stream=false | ${Date.now() - attemptStarted}ms`)
        console.info(JSON.stringify({ endpoint, model, stream: false, text, response: completion }, null, 2))
        if (text.trim()) return { text, attempts: failures, streamed: false }
        failures.push('El modelo devolvió una respuesta vacía.')
      }
    } catch (error) {
      const detail = describeError(error)
      const failure = error as { status?: number; code?: string | null; type?: string | null } | null
      const status = failure?.status
      failures.push(detail)
      console.error(`[touchline] openui generation attempt failed (${attempt.stream ? 'stream' : 'text'}, temp=${attempt.temperature ?? 'none'}):`, detail)
      // Tokens already reached the client: cannot safely retry a different request.
      if (emittedThisAttempt) {
        throw new WorkspaceProviderError(detail, 502, { attempts: failures, model, endpoint, partial: true }, 'OPENUI_STREAM_FAILED')
      }
      // 4xx responses (bad key, no credits, unknown model) are not fixed by retrying the same request.
      const rejected = (typeof status === 'number' && status >= 400 && status < 500) ||
        failure?.code === 'insufficient_balance' || failure?.type === 'insufficient_balance'
      if (rejected) {
        throw new WorkspaceProviderError(detail, 503, { attempts: failures, model, endpoint, status }, 'OPENUI_GATEWAY_REJECTED')
      }
    }
  }

  return { text: '', attempts: failures, streamed: false }
}

export function createOpenUIProvider(options: OpenUIProviderOptions = {}): WorkspaceProvider {
  return {
    id: 'openui',
    async generate(input, hooks): Promise<WorkspaceGenerationResult> {
      const apiKey = options.apiKey ?? openuiConfig.apiKey
      const baseURL = options.baseURL ?? openuiConfig.baseURL
      const model = normalizeModel(options.model ?? openuiConfig.model)
      const messages = buildWorkspaceMessages(input)
      const started = Date.now()
      let raw = ''
      let extraMetadata: Record<string, unknown> = {}
      const endpoint = `${baseURL.replace(/\/+$/, '')}/chat/completions`

      if (options.complete) {
        const completion = await options.complete(input, messages)
        raw = completion.text
        extraMetadata = completion.metadata ?? {}
        if (hooks?.onSourceDelta && raw.trim()) hooks.onSourceDelta(raw)
      } else {
        if (!apiKey) {
          console.error(`[touchline] OpenUI gateway request skipped | endpoint=${endpoint} | model=${model} | key=missing`)
          throw new WorkspaceProviderError(
            'La pasarela OpenUI no está configurada. Añade la clave en .env o .env.local (OPEN_UI_KEY, THESYS_API_KEY, OPENUI_API_KEY, OPENAI_API_KEY o API_KEY) o usa WORKSPACE_PROVIDER=mock en desarrollo.',
            503,
            { provider: 'openui' },
            'OPENUI_NOT_CONFIGURED',
          )
        }
        console.info(`[touchline] OpenUI gateway request → ${endpoint} | model=${model} | key=configured`)
        const client = new OpenAI({ apiKey, baseURL })
        const result = await requestFromGateway(client, model, messages, hooks)
        if (!result.text.trim()) {
          const lastFailure = result.attempts[result.attempts.length - 1] ?? 'Error de generación.'
          throw new WorkspaceProviderError(lastFailure, 502, {
            attempts: result.attempts,
            model,
            endpoint,
          }, 'OPENUI_GATEWAY_ERROR')
        }
        console.info(`[touchline] OpenUI gateway response received | endpoint=${endpoint} | model=${model} | ${Date.now() - started}ms`)
        raw = result.text
        extraMetadata = { model, endpoint, attempts: result.attempts }
        if (hooks?.onSourceDelta && !result.streamed) hooks.onSourceDelta(raw)
      }

      const source = cleanOpenUISource(raw)
      const validation = validateOpenUILang(source)
      if (!validation.valid) {
        throw new WorkspaceProviderError(
          'La composición generada no es OpenUI Lang válido para la librería de TOUCHLINE.',
          502,
          { errors: validation.errors, raw: source, model, provider: 'openui' },
          'OPENUI_INVALID_SOURCE',
        )
      }

      const definition = createWorkspaceDefinition(source, input.resolvedContext)
      const coverage = definitionSatisfiesContext(definition, input.resolvedContext)
      if (definition.components.filter((c) => c !== 'TacticalWorkspace').length === 0) {
        throw new WorkspaceProviderError(
          'La composición generada no contiene componentes de análisis válidos de TOUCHLINE.',
          502,
          { raw: source, model, provider: 'openui', missingCapabilities: coverage.missing },
          'OPENUI_EMPTY_WORKSPACE',
        )
      }

      // Evidence integrity: the model must cite exactly the backend-selected moments (no invented or dropped ids).
      const allowed = new Set(input.resolvedContext.relevantEvidenceIds)
      const cited = citedEvidenceIds(source)
      const invalid = cited.filter((id) => !allowed.has(id))
      const missing = input.resolvedContext.relevantEvidenceIds.filter((id) => !cited.includes(id))
      if (invalid.length > 0 || missing.length > 0) {
        throw new WorkspaceProviderError(
          'La composición generada no cita exactamente los momentos de evidencia seleccionados por el backend.',
          502,
          { invalidEvidenceIds: invalid, missingEvidenceIds: missing, allowedEvidenceIds: [...allowed], model, provider: 'openui' },
          'OPENUI_INVALID_EVIDENCE',
        )
      }

      return {
        definition,
        provider: 'openui',
        metadata: {
          provider: 'openui',
          latencyMs: Date.now() - started,
          ...extraMetadata,
          ...(coverage.ok ? {} : { coverageWarnings: coverage.missing }),
        },
      }
    },
  }
}

export const openUIProvider: WorkspaceProvider = createOpenUIProvider()
