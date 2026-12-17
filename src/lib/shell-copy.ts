import type { Locale } from './i18n'

export interface ShellCopy {
  brandTagline: string
  matchRoom: string
  language: string
  firstHalf: string
  secondHalf: string
  scoreAria: (home: string, homeGoals: number, away: string, awayGoals: number, clock: string, halfLabel: string) => string

  /* Match room */
  liveKicker: string
  roomTitle: string
  roomDescription: string
  matchPitch: string
  attackHint: string
  clickPlayerHint: string
  playerAria: (name: string, number: number, role: string, team: string) => string

  /* Composer & saved drawer */
  tryLabel: string
  suggestionsTitle: string
  askOpenAria: string
  askPanelTitle: string
  askPanelSubtitle: string
  askPanelCloseAria: string
  more: string
  moreAria: string
  saved: string
  compose: string
  composing: string
  investigate: string
  inputPlaceholder: string
  inputAria: string
  savedTitle: string
  savedSubtitle: string
  savedEmptyTitle: string
  savedEmptyBody: string
  savedFoot: (count: number) => string
  savedUnit: string
  refresh: string
  reopenTitle: (question: string) => string
  removeAria: (question: string) => string
  minute: (clock: string) => string
  keyMoment: string
  bothHalves: string
  perspective: (id: string) => string
  justNow: string
  minutesAgo: (minutes: number) => string
  hoursAgo: (hours: number) => string
  moreTitle: string
  moreSubtitle: string
  moreCloseAria: string
  recent: string
  recentAria: string
  recentTitle: string
  recentSubtitle: string
  recentEmptyTitle: string
  recentEmptyBody: string
  bookmarkAria: string
  savedCloseAria: string

  /* Investigation view */
  tacticalInvestigation: string
  composingQuestion: string
  loadingNote: string
  renderIssueTitle: string
  workspaceFoot: string
  scope: string
  scopeNow: string
  scopeLastMinutes: (minutes: number) => string
  newDataAvailable: string
  updateToLive: string
  updatingToLive: string
  saveAnalysis: string
  savingAnalysis: string
  savedAnalysis: string
  saveAnalysisError: string
  inspectMoment: string
  inspectingMoment: string
  returnToInvestigation: string
  evidenceInspection: string
  inspectingNote: (clock: string) => string
  inspectionTrackedTitle: string
  inspectionTrackedDetail: (clock: string) => string
  inspectionMovement: (metres: number) => string
  inspectionPlayers: string
  insightsTitle: string
  insightsBadge: string
  insightsLoading: string
  insightsError: string
  insightsRetry: string
  insightsNote: string
  insightsShowOnPitch: string
  insightsShownOnPitch: string
  analysisPeriodLabel: string

  /* Live feed */
  liveBadge: string
  recordedBadge: string
  reviewBadge: string
  pausedBadge: string
  halfTimeBadge: string
  fullTimeBadge: string
  finalizedBadge: string
  halfTimeLabel: string
  replayButton: string
  returnToLive: string
  liveIndicator: string
  latestProcessedData: string
  reviewingTimestamp: (clock: string) => string
  recordedMatchRange: (from: string, to: string) => string
  processedThrough: (clock: string) => string
  processingDelay: (seconds: number) => string
  latestEvent: string
  fullTime: string
  liveFeedAria: string

  /* Room notices */
  dismissNotice: string
  outsideTitle: string
  errorTitle: string
  retry: string

  /* Route states */
  routeKicker: string
  missingComposing: string
  missingUnavailable: string
  missingDescription: string
  backToRoom: string
  openingTitle: string
  openingDescription: string

  /* Transport errors */
  requestFailed: (status: number) => string
  emptyStream: string
  streamEndedEarly: string
  generationFailed: string
  scopeFallback: string
  errorFallbackShort: string
}

const EN: ShellCopy = {
  brandTagline: 'Generative tactical match room',
  matchRoom: 'Match room',
  language: 'Language',
  firstHalf: '1st half',
  secondHalf: '2nd half',
  scoreAria: (home, homeGoals, away, awayGoals, clock, halfLabel) => `Score: ${home} ${homeGoals}, ${away} ${awayGoals}. Clock ${clock}, ${halfLabel}.`,

  liveKicker: 'Live match room',
  roomTitle: 'Ask about a moment. Get a tactical workspace.',
  roomDescription: 'A recorded SoccerTrack v2 match replays progressively from its tracking and recorded ball-action data. Ask a question and OpenUI composes an investigation tied to the data processed at that moment, while the live feed continues independently.',
  matchPitch: 'Match pitch',
  attackHint: 'Home team attack →',
  clickPlayerHint: 'Click a player to inspect the live moment',
  playerAria: (name, number, role, team) => `${name}, number ${number}, ${role}, ${team}`,

  tryLabel: 'Try',
  suggestionsTitle: 'Suggested investigations',
  askOpenAria: 'Open investigation composer',
  askPanelTitle: 'Investigate the match',
  askPanelSubtitle: 'Ask about a moment or pick a suggested investigation. Playback keeps running.',
  askPanelCloseAria: 'Close investigation composer',
  more: 'More',
  moreAria: 'More questions for this match',
  saved: 'Saved',
  compose: 'Compose',
  composing: 'Composing…',
  investigate: 'Investigate',
  inputPlaceholder: 'Ask about a specific moment in this match…',
  inputAria: 'Ask about a specific moment in this match',
  savedTitle: 'Saved investigations',
  savedSubtitle: 'Reopen or remove generated workspaces from this match.',
  savedEmptyTitle: 'No saved investigations yet.',
  savedEmptyBody: 'Every workspace generated in this match room is saved here automatically, ready to reopen.',
  savedFoot: (count) => `${count} saved`,
  savedUnit: 'saved',
  refresh: 'Refresh',
  reopenTitle: (question) => `Reopen: ${question}`,
  removeAria: (question) => `Remove saved investigation: ${question}`,
  minute: (clock) => `Minute ${clock}`,
  keyMoment: 'Key moment',
  bothHalves: 'Both halves',
  perspective: (id) => {
    switch (id) {
      case 'out-of-possession': return 'Out of possession'
      case 'in-possession': return 'In possession'
      case 'transitions': return 'Transitions'
      case 'player-focus': return 'Player focus'
      default: return 'Match context'
    }
  },
  justNow: 'just now',
  minutesAgo: (minutes) => `${minutes} min ago`,
  hoursAgo: (hours) => `${hours} h ago`,
  moreTitle: 'More questions for this match',
  moreSubtitle: 'Each one generates a different workspace from the same verified data.',
  moreCloseAria: 'Close more questions',
  recent: 'Recent',
  recentAria: 'Recent questions',
  recentTitle: 'Recent questions',
  recentSubtitle: 'Your latest questions in this match room — no need to save them.',
  recentEmptyTitle: 'No recent questions yet.',
  recentEmptyBody: 'Ask a question from the composer, a suggestion or More, and it will appear here.',
  bookmarkAria: 'Saved investigations',
  savedCloseAria: 'Close saved investigations',

  tacticalInvestigation: 'Tactical investigation',
  composingQuestion: 'Composing your tactical investigation…',
  loadingNote: 'Reading the match data and composing your workspace…',
  renderIssueTitle: 'The workspace reported a rendering issue.',
  workspaceFoot: 'Stable analysis snapshot of this SoccerTrack v2 match’s recorded tracking and ball actions for the analysis period above. Use Inspect moment on any evidence item to view the historical pitch at that timestamp without changing the period.',

  dismissNotice: 'Close notice',
  outsideTitle: 'That question is outside this match room’s verified data',
  errorTitle: 'We couldn’t compose the workspace',
  retry: 'Try again',

  routeKicker: 'Tactical investigation',
  missingComposing: 'No investigation is being composed right now.',
  missingUnavailable: 'This investigation isn’t available anymore.',
  missingDescription: 'Every generated workspace is kept in Saved investigations, ready to reopen with its own link.',
  backToRoom: 'Back to match room',
  openingTitle: 'Opening investigation…',
  openingDescription: 'Loading the saved workspace and restoring its original time scope.',

  scope: 'Analysis period',
  scopeNow: 'now',
  scopeLastMinutes: (minutes) => `last ${minutes} min`,
  newDataAvailable: 'New data available',
  updateToLive: 'Update analysis',
  updatingToLive: 'Updating analysis…',
  saveAnalysis: 'Save analysis',
  savingAnalysis: 'Saving…',
  savedAnalysis: 'Saved',
  saveAnalysisError: 'Could not save',
  inspectMoment: 'Inspect moment',
  inspectingMoment: 'Inspecting',
  returnToInvestigation: 'Return to investigation',
  evidenceInspection: 'Evidence inspection',
  inspectingNote: (clock) => `Viewing the historical pitch at ${clock}. The analysis period stays unchanged.`,
  inspectionTrackedTitle: 'Tracked match moment',
  inspectionTrackedDetail: (clock) => `Player and ball positions from the 5 Hz tracking feed at ${clock}.`,
  inspectionMovement: (metres) => `${metres.toFixed(1)} m in the last 6 s`,
  inspectionPlayers: 'Players involved',
  insightsTitle: 'Insights for this moment',
  insightsBadge: 'AI',
  insightsLoading: 'Reading this moment…',
  insightsError: 'Could not generate insights for this moment.',
  insightsRetry: 'Try again',
  insightsShowOnPitch: 'Show on pitch',
  insightsShownOnPitch: 'Highlighted on pitch',
  insightsNote: 'Generated from the recorded positions and actions at this moment; it does not change the analysis period.',
  analysisPeriodLabel: 'Analysis period',

  liveBadge: 'Live',
  recordedBadge: 'Recorded match',
  reviewBadge: 'Review',
  pausedBadge: 'Paused',
  halfTimeBadge: 'HT',
  fullTimeBadge: 'FT',
  finalizedBadge: 'Finalized',
  halfTimeLabel: 'Half-time',
  replayButton: 'Replay',
  returnToLive: 'Return to live',
  liveIndicator: 'Following live match data',
  latestProcessedData: 'Latest processed data',
  reviewingTimestamp: (clock) => `Reviewing: ${clock}`,
  recordedMatchRange: (from, to) => `Recorded match: ${from}–${to}`,
  processedThrough: (clock) => `Live data processed through ${clock}`,
  processingDelay: (seconds) => `${seconds}s processing delay`,
  latestEvent: 'Latest processed event',
  fullTime: 'Full time',
  liveFeedAria: 'Live match feed status',

  requestFailed: (status) => `The request failed (HTTP ${status}).`,
  emptyStream: 'The generation stream was empty.',
  streamEndedEarly: 'The generation stream ended before the workspace was ready.',
  generationFailed: 'Generation failed.',
  scopeFallback: 'There is not enough verified data for that question at this minute.',
  errorFallbackShort: 'We couldn’t compose the tactical workspace.',
}

const ES: ShellCopy = {
  brandTagline: 'Sala táctica generativa',
  matchRoom: 'Sala de partido',
  language: 'Idioma',
  firstHalf: '1ª parte',
  secondHalf: '2ª parte',
  scoreAria: (home, homeGoals, away, awayGoals, clock, halfLabel) => `Marcador: ${home} ${homeGoals}, ${away} ${awayGoals}. Reloj ${clock}, ${halfLabel}.`,

  liveKicker: 'Sala de partido en directo',
  roomTitle: 'Pregunta por un momento. Recibe un espacio táctico.',
  roomDescription: 'Un partido grabado de SoccerTrack v2 se reproduce de forma progresiva con sus datos de tracking y acciones de balón registradas. Pregunta y OpenUI compone una investigación ligada a los datos procesados en ese momento, mientras el directo continúa de forma independiente.',
  matchPitch: 'Campo del partido',
  attackHint: 'Local ataca →',
  clickPlayerHint: 'Haz clic en un jugador para inspeccionar el momento',
  playerAria: (name, number, role, team) => `${name}, dorsal ${number}, ${role}, ${team}`,

  tryLabel: 'Prueba',
  suggestionsTitle: 'Investigaciones sugeridas',
  askOpenAria: 'Abrir el compositor de investigaciones',
  askPanelTitle: 'Investiga el partido',
  askPanelSubtitle: 'Pregunta por un momento o elige una investigación sugerida. La reproducción sigue en marcha.',
  askPanelCloseAria: 'Cerrar el compositor de investigaciones',
  more: 'Más',
  moreAria: 'Más preguntas para este partido',
  saved: 'Guardados',
  compose: 'Componer',
  composing: 'Componiendo…',
  investigate: 'Investigar',
  inputPlaceholder: 'Pregunta por un momento concreto de este partido…',
  inputAria: 'Pregunta por un momento concreto de este partido',
  savedTitle: 'Investigaciones guardadas',
  savedSubtitle: 'Reabre o elimina espacios generados de este partido.',
  savedEmptyTitle: 'Aún no hay investigaciones guardadas.',
  savedEmptyBody: 'Cada espacio generado en esta sala se guarda aquí automáticamente, listo para reabrir.',
  savedFoot: (count) => `${count} ${count === 1 ? 'guardado' : 'guardados'}`,
  savedUnit: 'guardados',
  refresh: 'Actualizar',
  reopenTitle: (question) => `Reabrir: ${question}`,
  removeAria: (question) => `Eliminar investigación guardada: ${question}`,
  minute: (clock) => `Minuto ${clock}`,
  keyMoment: 'Momento clave',
  bothHalves: 'Ambas partes',
  perspective: (id) => {
    switch (id) {
      case 'out-of-possession': return 'Sin posesión'
      case 'in-possession': return 'En posesión'
      case 'transitions': return 'Transiciones'
      case 'player-focus': return 'Foco en jugador'
      default: return 'Contexto del partido'
    }
  },
  justNow: 'ahora mismo',
  minutesAgo: (minutes) => `hace ${minutes} min`,
  hoursAgo: (hours) => `hace ${hours} h`,
  moreTitle: 'Más preguntas para este partido',
  moreSubtitle: 'Cada una genera un espacio distinto con los mismos datos verificados.',
  moreCloseAria: 'Cerrar más preguntas',
  recent: 'Recientes',
  recentAria: 'Preguntas recientes',
  recentTitle: 'Preguntas recientes',
  recentSubtitle: 'Tus últimas preguntas en esta sala, sin necesidad de guardarlas.',
  recentEmptyTitle: 'Aún no hay preguntas recientes.',
  recentEmptyBody: 'Haz una pregunta desde el buscador, una sugerencia o Más y aparecerá aquí.',
  bookmarkAria: 'Investigaciones guardadas',
  savedCloseAria: 'Cerrar investigaciones guardadas',

  tacticalInvestigation: 'Investigación táctica',
  composingQuestion: 'Componiendo tu investigación táctica…',
  loadingNote: 'Leyendo los datos del partido y componiendo tu espacio…',
  renderIssueTitle: 'El espacio informó de un problema de renderizado.',
  workspaceFoot: 'Instantánea estable del tracking registrado y las acciones de balón de este partido de SoccerTrack v2 para el periodo de análisis indicado. Usa Inspeccionar momento en cualquier evidencia para ver el campo histórico en ese instante sin cambiar el periodo.',

  dismissNotice: 'Cerrar aviso',
  outsideTitle: 'Esa pregunta queda fuera de los datos verificados de esta sala',
  errorTitle: 'No pudimos componer el espacio',
  retry: 'Reintentar',

  routeKicker: 'Investigación táctica',
  missingComposing: 'Ahora mismo no se está componiendo ninguna investigación.',
  missingUnavailable: 'Esta investigación ya no está disponible.',
  missingDescription: 'Cada espacio generado se conserva en Investigaciones guardadas, listo para reabrir con su propio enlace.',
  backToRoom: 'Volver a la sala de partido',
  openingTitle: 'Abriendo investigación…',
  openingDescription: 'Cargando el espacio guardado y restaurando su ámbito temporal original.',

  scope: 'Periodo de análisis',
  scopeNow: 'ahora',
  scopeLastMinutes: (minutes) => `últimos ${minutes} min`,
  newDataAvailable: 'Hay nuevos datos disponibles',
  updateToLive: 'Actualizar análisis',
  updatingToLive: 'Actualizando análisis…',
  saveAnalysis: 'Guardar análisis',
  savingAnalysis: 'Guardando…',
  savedAnalysis: 'Guardado',
  saveAnalysisError: 'No se pudo guardar',
  inspectMoment: 'Inspeccionar momento',
  inspectingMoment: 'Inspeccionando',
  returnToInvestigation: 'Volver a la investigación',
  evidenceInspection: 'Inspección de evidencia',
  inspectingNote: (clock) => `Viendo el campo histórico en ${clock}. El periodo de análisis no cambia.`,
  inspectionTrackedTitle: 'Momento registrado del partido',
  inspectionTrackedDetail: (clock) => `Posiciones de jugadores y balón del tracking a 5 Hz en ${clock}.`,
  inspectionMovement: (metres) => `${metres.toFixed(1)} m en los últimos 6 s`,
  inspectionPlayers: 'Jugadores implicados',
  insightsTitle: 'Insights de este momento',
  insightsBadge: 'IA',
  insightsLoading: 'Leyendo este momento…',
  insightsError: 'No se pudieron generar las ideas de este momento.',
  insightsRetry: 'Reintentar',
  insightsShowOnPitch: 'Ver en el campo',
  insightsShownOnPitch: 'Resaltado en el campo',
  insightsNote: 'Generadas a partir de las posiciones y acciones registradas en este instante; no cambian el periodo de análisis.',
  analysisPeriodLabel: 'Periodo de análisis',

  liveBadge: 'En directo',
  recordedBadge: 'Partido grabado',
  reviewBadge: 'Repetición',
  pausedBadge: 'En pausa',
  halfTimeBadge: 'HT',
  fullTimeBadge: 'FT',
  finalizedBadge: 'Finalizado',
  halfTimeLabel: 'Descanso',
  replayButton: 'Repetir',
  returnToLive: 'Volver al directo',
  liveIndicator: 'Siguiendo los datos en directo',
  latestProcessedData: 'Último dato procesado',
  reviewingTimestamp: (clock) => `Revisando: ${clock}`,
  recordedMatchRange: (from, to) => `Partido registrado: ${from}–${to}`,
  processedThrough: (clock) => `Datos en directo procesados hasta ${clock}`,
  processingDelay: (seconds) => `${seconds}s de retraso de procesamiento`,
  latestEvent: 'Último evento procesado',
  fullTime: 'Final del partido',
  liveFeedAria: 'Estado del feed del partido en directo',

  requestFailed: (status) => `La petición falló (HTTP ${status}).`,
  emptyStream: 'El flujo de generación estaba vacío.',
  streamEndedEarly: 'El flujo de generación terminó antes de que el espacio estuviera listo.',
  generationFailed: 'La generación falló.',
  scopeFallback: 'No hay datos verificados suficientes para esa pregunta en este minuto.',
  errorFallbackShort: 'No pudimos componer el espacio táctico.',
}

export const SHELL_COPY: Record<Locale, ShellCopy> = { en: EN, es: ES }

export function savedAgo(iso: string, locale: Locale): string {
  const copy = SHELL_COPY[locale]
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const diff = Math.max(0, Date.now() - then)
  const min = Math.floor(diff / 60_000)
  if (min < 1) return copy.justNow
  if (min < 60) return copy.minutesAgo(min)
  const hours = Math.floor(min / 60)
  if (hours < 24) return copy.hoursAgo(hours)
  return new Date(then).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short' })
}
