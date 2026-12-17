import { matchData } from '../../data/match'
import type { MatchData } from '../../data/types'
import { selectPressingEvidenceMoments, selectSpaceEvidenceMoments } from '../analytics'
import { getTeamShots } from '../shots'
import { eventTimeSeconds } from '../match-state'
import { getRecordedBallActionsAnalytics, selectRecordedBallActionEvidence } from '../soccertrack'
import type { DataDependency, ResolvedContext, TacticalIntent } from './contract'
import { clampScope, type AnalysisScope } from '../temporal'
import type { PerspectiveId } from '../../data/types'

/* ------------------------------------------------------------------ */
/* Intent resolution: six verified investigations + honest fallback    */
/* ------------------------------------------------------------------ */

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const SPACE_STRONG = [
  'space behind', 'behind the right-back', 'behind our right-back', 'behind the right back',
  'behind our right back', 'behind sato', 'right-back channel', 'right back channel',
  'espacio a la espalda', 'a la espalda de sato', 'a la espalda del lateral', 'a la espalda de nuestro lateral',
  'lateral derecho', 'right-back', 'right back', 'carril derecho', 'finding space', 'encuentra espacio',
]
const SPACE_SUPPORT = ['space', 'espacio', 'behind', 'espalda', 'riverside', 'sato', 'park', 'exposed', 'expuesto', 'vulnerable']
const PRESSING_TERMS = [
  'pressing', 'press', 'pressure', 'pressures', 'presion', 'presiones', 'presionar', 'intensidad de presion',
  'pressing intensity', 'counter-press', 'counterpress',
]
const CHANCE_TERMS = [
  'dangerous chance', 'dangerous chances', 'chance creation', 'chances', 'creating chance', 'create chance',
  'shot map', 'shots', 'shot', 'shooting', 'expected goals', 'xg', 'final third', 'danger', 'dangerous',
  'ocasiones', 'ocasion', 'peligro', 'peligrosa', 'peligrosas', 'remates', 'remate', 'tiros', 'tiro',
  'finalizar', 'definir', 'crear ocasiones', 'generando', 'generamos',
]
const TURNOVER_TERMS = [
  'losing possession', 'lose possession', 'lost possession', 'losing the ball', 'lose the ball', 'turnover', 'turnovers',
  'perdiendo la posesion', 'perdemos la posesion', 'perdida de posesion', 'perdidas de posesion', 'perdemos el balon',
  'give the ball away', 'concede possession', 'transiciones defensivas', 'defensive transitions', 'transitions', 'transiciones',
]
const MOMENTUM_TERMS = [
  'momentum', 'territory', 'territorio', 'controlling the game', 'control the game', 'controlling territory', 'control territory',
  'controlar el territorio', 'controlando el territorio', 'quien controla', 'quien esta controlando', 'dominating', 'dominando',
  'dominio', 'strongest spells', 'best spells', 'mejores momentos', 'spells', 'field tilt', 'when are we strongest',
  'cuando somos mas fuertes', 'cuando somos mejores', 'impetu', 'momentos de dominio',
]
const PLAYER_IMPACT_TERMS = [
  'midfield', 'mediocampo', 'driving our', 'liderando', 'lidera nuestro', 'best player', 'mejor jugador',
  'player impact', 'impacto de', 'influential', 'influyente', 'rendimiento de', 'performance of', 'key player',
  'jugador clave', 'compare our players', 'compara a nuestros jugadores', 'who is driving', 'quien esta liderando',
]

function makeMatcher(question: string) {
  const norm = normalize(question)
  const flat = norm.replace(/-/g, ' ')
  return (terms: string[]) =>
    terms.some((term) => {
      const t = normalize(term)
      if (!t) return false
      return norm.includes(t) || flat.includes(t.replace(/-/g, ' '))
    })
}

function findMentionedPlayers(norm: string, data: MatchData): string[] {
  const ids: string[] = []
  for (const p of data.players) {
    const last = normalize(p.name.split(' ').slice(-1)[0])
    if (last.length >= 4 && new RegExp(`\\b${last}\\b`).test(norm) && !ids.includes(p.id)) ids.push(p.id)
  }
  return ids
}

function occurredEvents(data: MatchData, time: number, fromSeconds = 0) {
  const tolerance = time >= data.durationSeconds - 1 ? 2 : 0.5
  return data.events
    .filter((e) => eventTimeSeconds(e) <= time + tolerance && eventTimeSeconds(e) >= fromSeconds - 0.5)
    .sort((a, b) => eventTimeSeconds(a) - eventTimeSeconds(b))
}

interface ContextInit {
  question: string
  intent: Exclude<TacticalIntent, 'fallback'>
  perspective: PerspectiveId
  dataDependencies: DataDependency[]
  requiredCapabilities: string[]
  relevantPlayerIds?: string[]
  relevantEventIds?: string[]
  relevantEvidenceIds?: string[]
  analysisScope: AnalysisScope
  scopeModifiers?: string[]
  confidence: number
  reason: string
}

function makeContext(init: ContextInit): ResolvedContext {
  const evidence = [...new Set(init.relevantEvidenceIds ?? [])]
  return {
    question: init.question,
    primaryPerspective: init.perspective,
    secondaryPerspectives: [],
    intent: init.intent,
    resolution: 'compatible',
    dataDependencies: init.dataDependencies,
    requiredCapabilities: init.requiredCapabilities,
    relevantPlayerIds: [...new Set(init.relevantPlayerIds ?? [])],
    relevantEventIds: [...new Set(init.relevantEventIds ?? [])],
    relevantEvidenceIds: evidence,
    analysisScope: init.analysisScope,
    scopeModifiers: init.scopeModifiers ?? [],
    confidence: init.confidence,
    isFallback: false,
    reason: init.reason,
  }
}

function fallbackContext(question: string, scope: AnalysisScope): ResolvedContext {
  return {
    question,
    primaryPerspective: 'overview',
    secondaryPerspectives: [],
    intent: 'fallback',
    resolution: 'fallback',
    dataDependencies: [] as DataDependency[],
    requiredCapabilities: [],
    relevantPlayerIds: [],
    relevantEventIds: [],
    relevantEvidenceIds: [],
    analysisScope: scope,
    scopeModifiers: [],
    confidence: 0.1,
    isFallback: true,
    reason: 'Unsupported question for the current verified data scope.',
  }
}

const SPACE_PLAYERS = ['h2', 'a8', 'h3', 'h6']

function spaceContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const { moments, inWindow } = selectSpaceEvidenceMoments(data.evidenceMoments, scope.toSeconds, 600, 3, scope.fromSeconds)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'space-behind-right-back',
    perspective: 'out-of-possession',
    dataDependencies: ['tracking', 'evidence'],
    requiredCapabilities: ['summary', 'pitch', 'evidence'],
    relevantPlayerIds: SPACE_PLAYERS.filter((id) => data.players.some((p) => p.id === id)),
    relevantEvidenceIds: moments.map((m) => m.id),
    scopeModifiers: ['window:last-10-minutes', ...(inWindow ? [] : ['window:most-recent-evidence'])],
    confidence: inWindow ? 0.95 : 0.8,
    reason: 'Defensive space behind the right-back in the trailing 10-minute window.',
  })
}

function asksPressingComparison(question: string): boolean {
  const norm = normalize(question)
  const compareTerms = /\b(compare|comparison|comparing|comparar|compara|comparacion|comparativa|versus|vs)\b/.test(norm)
  const halfTerms = /\b(both halves|first and second half|first vs second half|by half|half by half|between halves|each half|halves|ambas partes|primera y segunda parte|por partes|entre partes|cada parte|entre las dos partes|mitades)\b/.test(norm)
  return compareTerms && halfTerms
}

function pressingContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const time = scope.toSeconds
  const comparisons = asksPressingComparison(question)
  const moments = selectPressingEvidenceMoments(data.evidenceMoments, time, 4, scope.fromSeconds)
  const eventIds = moments.map((m) => m.eventId).filter((id): id is string => Boolean(id) && data.events.some((e) => e.id === id))
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'pressing-comparison',
    perspective: 'out-of-possession',
    dataDependencies: comparisons ? ['tracking', 'pressing', 'metrics', 'evidence'] : ['tracking', 'pressing', 'events', 'evidence'],
    requiredCapabilities: comparisons
      ? ['summary', 'pressing-heatmap', 'pressing', 'metrics', 'comparison', 'evidence']
      : ['summary', 'pressing-heatmap', 'pressing', 'evidence'],
    relevantEventIds: eventIds,
    relevantEvidenceIds: moments.map((m) => m.id),
    scopeModifiers: [
      comparisons ? 'comparison:first-vs-second-half' : 'pressing:single-window',
      `clock:${Math.floor(time / 60)}`,
    ],
    confidence: 0.95,
    reason: comparisons
      ? 'Pressing intensity comparison between the first and second half.'
      : 'Pressing activity and recoveries inside the requested analysis window.',
  })
}

function chanceContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const shots = getTeamShots(data, 'home', scope.toSeconds, scope.fromSeconds)
  const takers = new Map<string, number>()
  for (const shot of shots) {
    const id = shot.event.playerId
    if (id) takers.set(id, (takers.get(id) ?? 0) + 1)
  }
  const playerIds = [...takers.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([id]) => id)
  const ids = shots.map((s) => s.event.id)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'chance-creation',
    perspective: 'in-possession',
    dataDependencies: ['tracking', 'events', 'evidence', 'stats'],
    requiredCapabilities: ['summary', 'shots', 'zones', 'xg', 'evidence'],
    relevantPlayerIds: playerIds,
    relevantEventIds: ids,
    relevantEvidenceIds: ids,
    scopeModifiers: ['team:home', 'shots:recorded-events-up-to-clock'],
    confidence: 0.92,
    reason: 'Chance creation from recorded shot events and their pitch zones.',
  })
}

function momentumContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const events = occurredEvents(data, scope.toSeconds, scope.fromSeconds)
  const goals = events.filter((e) => e.type === 'goal')
  const keyEvents = events.filter((e) => e.type === 'shot' || e.type === 'goal' || e.type === 'save')
  const evidenceIds = (goals.length > 0 ? goals : keyEvents.slice(-3)).map((e) => e.id)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'momentum',
    perspective: 'overview',
    dataDependencies: ['tracking', 'events', 'stats', 'evidence'],
    requiredCapabilities: ['summary', 'momentum', 'territory', 'evidence'],
    relevantEventIds: evidenceIds,
    relevantEvidenceIds: evidenceIds,
    scopeModifiers: ['bins:5-minutes', 'team:home'],
    confidence: 0.9,
    reason: 'Territory momentum by five-minute blocks from the tracking feed.',
  })
}

function turnoverContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const events = occurredEvents(data, scope.toSeconds, scope.fromSeconds)
  const relevant = events.filter((e) => {
    if (e.team === 'home' && (e.type === 'recovery' || e.type === 'transition' || e.type === 'tactical' || e.type === 'foul')) return true
    if (e.team === 'away' && e.type === 'transition') return true
    return false
  })
  const ids = relevant.slice(-5).map((e) => e.id)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'turnovers',
    perspective: 'transitions',
    dataDependencies: ['tracking', 'events', 'metrics', 'evidence'],
    requiredCapabilities: ['summary', 'turnover', 'evidence'],
    relevantPlayerIds: ['h6', 'h7'],
    relevantEventIds: ids,
    relevantEvidenceIds: ids,
    scopeModifiers: ['team:home', 'buckets:possession-flips'],
    confidence: 0.9,
    reason: 'Where Northbridge lose and regain possession, plus recorded transition events.',
  })
}

function playerImpactContext(question: string, scope: AnalysisScope, data: MatchData, mentioned: string[], norm: string): ResolvedContext {
  const validIds = new Set(data.players.map((p) => p.id))
  const defaults = /\b(two|dos|two central|central midfielders|mediocentros|interiores)\b/.test(norm) ? ['h7', 'h8'] : ['h6', 'h7', 'h8']
  let players: string[]
  if (mentioned.length >= 2) players = mentioned.slice(0, 3)
  else if (mentioned.length === 1) players = [mentioned[0], ...defaults.filter((id) => id !== mentioned[0])].slice(0, 3)
  else players = defaults
  players = players.filter((id) => validIds.has(id))
  const events = occurredEvents(data, scope.toSeconds, scope.fromSeconds)
  let evidence = events.filter((e) => e.playerId && players.includes(e.playerId)).map((e) => e.id)
  if (evidence.length === 0) {
    evidence = events
      .filter((e) => e.playerId && data.players.find((p) => p.id === e.playerId)?.team === 'home')
      .slice(-3)
      .map((e) => e.id)
  }
  if (evidence.length === 0) {
    evidence = events.filter((e) => e.type === 'shot' || e.type === 'goal').slice(-3).map((e) => e.id)
  }
  if (evidence.length > 5) evidence = evidence.slice(-5)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'player-impact',
    perspective: 'player-focus',
    dataDependencies: ['events', 'metrics', 'evidence'],
    requiredCapabilities: ['summary', 'passing', 'player-impact', 'evidence'],
    relevantPlayerIds: players,
    relevantEventIds: evidence,
    relevantEvidenceIds: evidence,
    scopeModifiers: [`players:${players.join('+')}`],
    confidence: 0.88,
    reason: 'Player impact ranking from live player metrics and recorded actions.',
  })
}

function spatialOccupationContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const moments = data.evidenceMoments
    .filter((m) => m.kind === 'spatial-occupation' && m.timeSeconds >= scope.fromSeconds - 1e-6 && m.timeSeconds <= scope.toSeconds + 1e-6)
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'spatial-occupation',
    perspective: 'overview',
    dataDependencies: ['tracking', 'evidence'],
    requiredCapabilities: ['summary', 'pitch', 'spatial-occupation', 'spatial-over-time', 'evidence'],
    relevantEvidenceIds: moments.map((m) => m.id),
    scopeModifiers: ['tracking:soccertrack-pitch-space', 'measure:player-position-sample-share-not-possession'],
    confidence: 0.98,
    reason: 'Spatial occupation from validated pitch-space tracking samples inside the exact scope. Zone values are shares of tracked player-position samples, not possession.',
  })
}

function recordedBallActionsContext(question: string, scope: AnalysisScope, data: MatchData): ResolvedContext {
  const analytics = getRecordedBallActionsAnalytics(data, scope.fromSeconds, scope.toSeconds)
  const evidence = selectRecordedBallActionEvidence(analytics.actions, 5)
  const topPlayerIds = analytics.players
    .map((p) => p.playerId)
    .filter((id): id is string => Boolean(id))
    .slice(0, 5)
  return makeContext({
    question,
    analysisScope: scope,
    intent: 'recorded-ball-actions',
    perspective: 'in-possession',
    dataDependencies: ['tracking', 'events', 'evidence'],
    requiredCapabilities: ['summary', 'action-timeline', 'player-action-summary', 'action-type-distribution', 'evidence'],
    relevantPlayerIds: topPlayerIds,
    relevantEventIds: evidence.map((a) => a.id),
    relevantEvidenceIds: evidence.map((a) => a.id),
    scopeModifiers: [
      'events:bas-recorded',
      `actions:${analytics.total}`,
      `linked-locations:${analytics.linkedLocations}`,
      'limitations:no-ball-positions-no-pass-recipients-no-pass-networks-no-xg-no-ppda',
    ],
    confidence: 0.98,
    reason: 'Recorded SoccerTrack v2 BAS ball actions with original timestamps; player rankings use recorded actor identifiers only. No xG, PPDA, pass recipients or ball positions are inferred.',
  })
}

/**
 * Resolves a coach question against the match data available at `timeSeconds`.
 * Dataset-backed matches support the two verified SoccerTrack v2 investigations: first-half spatial
 * occupation and recorded BAS ball actions. Everything else returns an explicit fallback so the
 * service explains the available scope instead of fabricating an answer.
 */
export function resolveTacticalContext(
  question: string,
  timeSeconds: number,
  data: MatchData = matchData,
  scopeOverride?: AnalysisScope,
): ResolvedContext {
  const raw = (question ?? '').trim()
  const time = Math.max(0, Math.min(data.durationSeconds, Number.isFinite(timeSeconds) ? timeSeconds : 0))
  const scope = scopeOverride
    ? clampScope(scopeOverride, data.durationSeconds)
    : { fromSeconds: 0, toSeconds: time, kind: 'match-to-cutoff' as const }
  if (!raw) return fallbackContext('', scope)

  const norm = normalize(raw)
  const has = makeMatcher(raw)
  const mentioned = findMentionedPlayers(norm, data)
  const wantsSpaceStrong = has(SPACE_STRONG)
  const wantsPressing = has(PRESSING_TERMS)
  const wantsSpaceSupport = has(SPACE_SUPPORT)

  const asksDefinition = /\b(what is|what are|que es|que son)\b/.test(norm) && !has(['our', 'we', 'nuestro', 'nuestra', 'nuestros', 'nuestras'])
  const wantsChance = has(CHANCE_TERMS) && !asksDefinition
  const wantsTurnovers = has(TURNOVER_TERMS)
  const wantsMomentum = has(MOMENTUM_TERMS)
  const wantsPlayerImpact = mentioned.length > 0 || has(PLAYER_IMPACT_TERMS) || /\bmidfielder/.test(norm)

  const wantsSpatialOccupation =
    has(['spatial occupation', 'occupy space', 'occupy the space', 'occupied space', 'ocupacion espacial', 'ocuparon el espacio', 'ocupan el espacio', 'espacio ocupado']) ||
    (has(['both teams', 'ambos equipos']) && has(['occupy', 'occupied', 'ocuparon', 'occupation', 'ocupacion']))
  const wantsRecordedBallActions =
    has(['recorded ball actions', 'ball actions', 'recorded bas', 'bas actions', 'acciones de balon registradas', 'acciones registradas de balon', 'acciones bas']) ||
    (has(['passes', 'pases']) && has(['drives', 'conducciones', 'crosses', 'centros', 'shots', 'tiros']) && has(['when', 'cuando'])) ||
    (has(['players', 'jugadores']) && has(['involved', 'implicados', 'participaron']) && has(['action', 'acciones', 'ball', 'balon']))

  if (data.replay) {
    // 0. Verified SoccerTrack v2 investigations (exact product queries).
    if (wantsSpatialOccupation) return spatialOccupationContext(raw, scope, data)
    if (wantsRecordedBallActions) return recordedBallActionsContext(raw, scope, data)
    // Metrics with no equivalent in the SoccerTrack v2 annotations stay honest fallbacks.
    if (wantsChance || wantsTurnovers) return fallbackContext(raw, scope)

    // 0a. Natural territory/central-area questions map to the real spatial-occupation workspace.
    const wantsTerritoryAreas =
      wantsMomentum ||
      has([
        'central area', 'central areas', 'zona central', 'zonas centrales', 'middle third', 'tercio medio',
        'territorial control', 'control territorial', 'territory control', 'control del territorio',
        'zone control', 'control de zonas', 'control of the pitch', 'dominating the pitch',
      ]) ||
      (has(['control', 'controlling', 'controla', 'controlar', 'dominate', 'dominating', 'domina', 'dominando']) &&
        has(['area', 'areas', 'zone', 'zones', 'central', 'centrales', 'middle', 'tercio', 'territory', 'territorio', 'pitch', 'campo', 'match', 'partido', 'game', 'juego']))
    if (wantsTerritoryAreas) return spatialOccupationContext(raw, scope, data)

    // 0b. Natural player/midfield/action questions map to recorded ball actions with honest limitations.
    const wantsPlayerActions =
      wantsPlayerImpact ||
      (has(['player', 'players', 'jugador', 'jugadores']) &&
        has(['pass', 'passes', 'pase', 'pases', 'drive', 'drives', 'conduccion', 'conducciones', 'action', 'actions', 'accion', 'acciones', 'involved', 'participacion', 'midfield', 'mediocampo', 'progression', 'progresion', 'connecting', 'conectar', 'conexion']))
    if (wantsPlayerActions) return recordedBallActionsContext(raw, scope, data)

    // Dataset-backed matches otherwise return an explicit fallback rather than inventing metrics.
    return fallbackContext(raw, scope)
  }

  const otherStrong = wantsChance || wantsTurnovers || wantsMomentum

  // 1. Pressing comparison between halves.
  if (wantsPressing && !wantsSpaceStrong && !otherStrong) {
    return pressingContext(raw, scope, data)
  }
  // 2. Space behind the right-back.
  if (wantsSpaceStrong) {
    return spaceContext(raw, scope, data)
  }
  if (wantsSpaceSupport && has(['why', 'por que', 'como', 'how']) && !otherStrong) {
    return spaceContext(raw, scope, data)
  }
  // 3. Chance creation.
  if (wantsChance) return chanceContext(raw, scope, data)
  // 4. Turnovers and transitions.
  if (wantsTurnovers) return turnoverContext(raw, scope, data)
  // 5. Territory momentum.
  if (wantsMomentum) {
    return momentumContext(raw, scope, data)
  }
  // 6. Player impact.
  if (wantsPlayerImpact) return playerImpactContext(raw, scope, data, mentioned, norm)
  // 7. Pressing mentioned alongside something unsupported still resolves to the pressing comparison.
  if (wantsPressing) return pressingContext(raw, scope, data)

  return fallbackContext(raw, scope)
}
