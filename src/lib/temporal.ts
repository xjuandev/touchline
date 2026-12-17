/**
 * Temporal context for tactical investigations.
 *
 * Two concepts are deliberately kept independent:
 * - AnalysisScope: the [fromSeconds, toSeconds] range used to answer a question.
 *   `toSeconds` is always a provider processed timestamp, never a browser clock.
 * - Playback cursor: the historical moment currently inspected on the timeline
 *   (stored in the match shell store). Moving it never mutates an analysis scope.
 */

export type AnalysisScopeKind = 'match-to-cutoff' | 'moment' | 'last-minutes' | 'range'

export interface AnalysisScope {
  /** Start of the analysed range (seconds from kick-off). */
  fromSeconds: number
  /** End of the analysed range = latest fully processed data used as the analysis cutoff. */
  toSeconds: number
  kind: AnalysisScopeKind
  /** Present for `last-minutes` scopes (e.g. 10 for "last 10 minutes"). */
  windowMinutes?: number
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fortyfive: 45,
  fifty: 50, sixty: 60, seventyfive: 75, eighty: 80, ninety: 90,
  uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50,
  sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
}

function parseNumberToken(token: string): number | null {
  const clean = token.trim().toLowerCase()
  if (/^\d{1,3}$/.test(clean)) return Number(clean)
  const joined = clean.replace(/[\s-]+/g, '')
  if (WORD_NUMBERS[joined] !== undefined) return WORD_NUMBERS[joined]
  // Simple compounds such as "twenty five" / "twenty-five" / "veinti cinco".
  const parts = clean.split(/[\s-]+/).filter(Boolean)
  if (parts.length === 2 && WORD_NUMBERS[parts[0]] !== undefined && WORD_NUMBERS[parts[1]] !== undefined) {
    return WORD_NUMBERS[parts[0]] + WORD_NUMBERS[parts[1]]
  }
  return null
}

const NUM = '(\\d{1,3}|[a-z]+(?:[ -][a-z]+)?)'

export interface ParsedTemporalRequest {
  fromSeconds: number
  toSeconds: number
  kind: AnalysisScopeKind
  windowMinutes?: number
}

/**
 * Detects explicit temporal requests in a question and resolves them against the latest
 * fully processed provider timestamp (`processedThroughSeconds`), never the browser clock.
 *
 * Supported (EN + ES):
 * - "Compare minutes 20 to 30" / "Compara los minutos 20 al 30" -> 20:00–30:00
 * - "What happened in the last 10 minutes?" / "¿Qué pasó en los últimos 10 minutos?" -> latest 10-min window
 * - "What is happening right now?" / "¿Qué está pasando ahora mismo?" -> match up to the current processed cutoff
 */
export function parseTemporalRequest(
  question: string,
  processedThroughSeconds: number,
  durationSeconds: number,
): ParsedTemporalRequest | null {
  const text = normalizeText(question ?? '')
  if (!text) return null
  const duration = Math.max(0, durationSeconds)
  const cutoff = clamp(Number.isFinite(processedThroughSeconds) ? processedThroughSeconds : 0, 0, duration)

  // 1. Clock ranges such as "20:00 to 30:00" or "20:00–30:00".
  const clockRange = text.match(/(\d{1,3}):(\d{2})\s*(?:-|–|—|to|a|al|hasta|and|y)\s*(\d{1,3}):(\d{2})/)
  if (clockRange) {
    const a = Number(clockRange[1]) * 60 + Number(clockRange[2])
    const b = Number(clockRange[3]) * 60 + Number(clockRange[4])
    const from = clamp(Math.min(a, b), 0, duration)
    const to = clamp(Math.min(Math.max(a, b), cutoff), 0, duration)
    return { fromSeconds: Math.min(from, to), toSeconds: to, kind: 'range' }
  }

  // 2. Minute ranges: "minutes 20 to 30", "between minutes 20 and 30",
  //    "minutes between 20 and 30", "del minuto 20 al 30".
  const rangeSeparator = '(?:through|until|hasta|to|and|y|al|a|-|–|—)'
  const minuteRange = new RegExp(
    `(?:minutes?|minutos?)\\s+(?:(?:between|entre|from|desde|del?)\\s+)?${NUM}\\s*${rangeSeparator}\\s*(?:minutes?\\s+|minutos?\\s+)?${NUM}\\b`,
  ).exec(text)
  if (minuteRange) {
    const a = parseNumberToken(minuteRange[1])
    const b = parseNumberToken(minuteRange[2])
    if (a != null && b != null) {
      const from = clamp(Math.min(a, b) * 60, 0, duration)
      const to = clamp(Math.min(Math.max(a, b) * 60, cutoff), 0, duration)
      return { fromSeconds: Math.min(from, to), toSeconds: to, kind: 'range' }
    }
  }

  // 2a. Whole halves: "during the first half" / "primera parte" -> 00:00–45:00,
  // second half -> 45:00–cutoff (regular half length from the match clock model).
  const firstHalf = /\b(?:during\s+|in\s+|over\s+|for\s+|the\s+)?first\s+half\b|\b(?:durante\s+|en\s+|la\s+)?primera?\s+parte\b|\bprimer\s+tiempo\b/.test(text)
  const secondHalf = /\b(?:during\s+|in\s+|over\s+|for\s+|the\s+)?second\s+half\b|\b(?:durante\s+|en\s+|la\s+)?segunda?\s+parte\b|\bsegundo\s+tiempo\b/.test(text)
  if (firstHalf && !secondHalf) {
    const regular = Math.min(45 * 60, duration)
    return { fromSeconds: 0, toSeconds: clamp(Math.min(regular, cutoff), 0, duration), kind: 'range' }
  }
  if (secondHalf && !firstHalf) {
    const regular = Math.min(45 * 60, duration)
    const from = clamp(regular, 0, duration)
    return { fromSeconds: Math.min(from, cutoff), toSeconds: cutoff, kind: 'range' }
  }

  // 2b. "during the first N minutes" / "primeros N minutos" -> 00:00–N:00.
  const firstN = new RegExp(
    `(?:during\\s+|in\\s+|for\\s+|over\\s+|during\\s+the\\s+|over\\s+the\\s+|the\\s+)?first\\s+${NUM}\\s*(?:minutes?|mins?)\\b|(?:durante\\s+)?(?:los\\s+)?primeros?\\s+${NUM}\\s*(?:minutos?|mins?)\\b`,
  ).exec(text)
  if (firstN) {
    const minutes = parseNumberToken(firstN[1] ?? firstN[2] ?? '')
    if (minutes != null && minutes > 0) {
      const to = clamp(Math.min(minutes * 60, cutoff), 0, duration)
      return { fromSeconds: 0, toSeconds: to, kind: 'range' }
    }
  }

  // 3. "last N minutes" / "últimos N minutos" -> latest available N-minute window.
  const lastN = new RegExp(`(?:last|past|previous|final|ultimos?|ultimas?|pasados?|pasadas?|previos?|previas?)\\s+${NUM}\\s*(?:minutes?|mins?|minutos?)\\b`).exec(text)
  if (lastN) {
    const minutes = parseNumberToken(lastN[1])
    if (minutes != null && minutes > 0) {
      const span = Math.min(minutes * 60, duration)
      return {
        fromSeconds: Math.max(0, cutoff - span),
        toSeconds: cutoff,
        kind: 'last-minutes',
        windowMinutes: minutes,
      }
    }
  }

  // 4. Single cutoff minute: "up to minute 25", "at minute 25", "hasta el minuto 25".
  const upToMinute = new RegExp(`(?:up to|until|by|before|hasta|antes de)\\s+(?:the\\s+)?(?:minute\\s+|minuto\\s+)?(\\d{1,3})\\b`).exec(text)
  const atMinute = new RegExp(`\\b(?:at|in|en|al)\\s+(?:the\\s+)?(?:minute|minuto)\\s+(\\d{1,3})\\b`).exec(text)
  const single = upToMinute ?? atMinute
  if (single) {
    const minute = Number(single[1])
    if (Number.isFinite(minute) && minute >= 0) {
      const to = clamp(Math.min(minute * 60, cutoff), 0, duration)
      return { fromSeconds: 0, toSeconds: to, kind: 'range' }
    }
  }

  // 5. Current match moment ("right now", "ahora mismo", ...).
  if (
    /\b(?:right now|what is happening now|what's happening now|happening now|currently|at the moment|at present|as of now|current match moment|live moment)\b/.test(text) ||
    /\b(?:ahora mismo|que esta pasando ahora|que pasa ahora|actualmente|en este momento|en este instante|momento actual)\b/.test(text) ||
    /\bnow\b/.test(text)
  ) {
    return { fromSeconds: 0, toSeconds: cutoff, kind: 'moment' }
  }

  return null
}

/** Clamp an existing scope to the match duration without changing its cutoff semantics. */
export function clampScope(scope: AnalysisScope, durationSeconds: number): AnalysisScope {
  const duration = Math.max(0, durationSeconds)
  const from = clamp(Number.isFinite(scope.fromSeconds) ? scope.fromSeconds : 0, 0, duration)
  const to = clamp(Math.max(from, Number.isFinite(scope.toSeconds) ? scope.toSeconds : from), 0, duration)
  const out: AnalysisScope = { fromSeconds: from, toSeconds: to, kind: scope.kind }
  if (scope.kind === 'last-minutes' && typeof scope.windowMinutes === 'number' && scope.windowMinutes > 0) {
    out.windowMinutes = scope.windowMinutes
  }
  return out
}

export interface ResolveScopeOptions {
  question: string
  /** Scope inherited from the open investigation session (follow-ups), or null at the live room. */
  inheritedScope: AnalysisScope | null
  /** Latest fully processed provider timestamp at submission time. */
  processedThroughSeconds: number
  durationSeconds: number
}

/**
 * New questions use the latest processed cutoff (00:00–cutoff at the live room).
 * Follow-ups inherit the open investigation scope by default; explicit temporal
 * requests in the question override the inherited scope.
 */
export function resolveAnalysisScope(options: ResolveScopeOptions): { scope: AnalysisScope; explicit: boolean } {
  const duration = Math.max(0, options.durationSeconds)
  const processed = clamp(Number.isFinite(options.processedThroughSeconds) ? options.processedThroughSeconds : 0, 0, duration)
  const parsed = parseTemporalRequest(options.question, processed, duration)
  if (parsed) {
    return { scope: clampScope(parsed, duration), explicit: true }
  }
  if (options.inheritedScope) {
    return { scope: clampScope(options.inheritedScope, duration), explicit: false }
  }
  return {
    scope: { fromSeconds: 0, toSeconds: processed, kind: 'match-to-cutoff' },
    explicit: false,
  }
}

/** Scope used when the user explicitly requests "Update analysis to live". */
export function scopeForLiveUpdate(scope: AnalysisScope, processedThroughSeconds: number, durationSeconds: number): AnalysisScope {
  const duration = Math.max(0, durationSeconds)
  const cutoff = clamp(Number.isFinite(processedThroughSeconds) ? processedThroughSeconds : 0, 0, duration)
  if (scope.kind === 'last-minutes' && typeof scope.windowMinutes === 'number' && scope.windowMinutes > 0) {
    const span = Math.min(scope.windowMinutes * 60, duration)
    return {
      fromSeconds: Math.max(0, cutoff - span),
      toSeconds: cutoff,
      kind: 'last-minutes',
      windowMinutes: scope.windowMinutes,
    }
  }
  if (scope.kind === 'range' && scope.fromSeconds > 0) {
    const from = clamp(scope.fromSeconds, 0, cutoff)
    return { fromSeconds: from, toSeconds: cutoff, kind: 'range' }
  }
  if (scope.kind === 'moment') {
    return { fromSeconds: 0, toSeconds: cutoff, kind: 'moment' }
  }
  if (scope.kind === 'range') {
    return { fromSeconds: 0, toSeconds: cutoff, kind: 'range' }
  }
  return { fromSeconds: 0, toSeconds: cutoff, kind: 'match-to-cutoff' }
}

export function scopesEqual(a: AnalysisScope | null | undefined, b: AnalysisScope | null | undefined): boolean {
  if (!a || !b) return a === b
  return a.fromSeconds === b.fromSeconds && a.toSeconds === b.toSeconds && a.kind === b.kind && (a.windowMinutes ?? null) === (b.windowMinutes ?? null)
}

export function isValidScope(value: unknown): value is AnalysisScope {
  if (!value || typeof value !== 'object') return false
  const s = value as Partial<AnalysisScope>
  return (
    typeof s.fromSeconds === 'number' && Number.isFinite(s.fromSeconds) &&
    typeof s.toSeconds === 'number' && Number.isFinite(s.toSeconds) &&
    s.fromSeconds >= 0 && s.toSeconds >= s.fromSeconds &&
    (s.kind === 'match-to-cutoff' || s.kind === 'moment' || s.kind === 'last-minutes' || s.kind === 'range')
  )
}

/** Recover the persisted analysis scope of a workspace record (legacy records fall back to referenceTimeSeconds). */
export function recordScope(record: {
  analysisScope?: AnalysisScope | null
  generationMetadata?: Record<string, unknown> | null
}): AnalysisScope {
  if (isValidScope(record.analysisScope)) return record.analysisScope
  const reference = record.generationMetadata?.referenceTimeSeconds
  const to = typeof reference === 'number' && Number.isFinite(reference) ? Math.max(0, reference) : 0
  return { fromSeconds: 0, toSeconds: to, kind: 'match-to-cutoff' }
}
