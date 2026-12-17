import { createParser } from '@openuidev/react-lang'
import { touchlineLibrary } from '../openui/library'
import { analyzeOpenUISource } from './contract'

const parser = createParser(touchlineLibrary.toJSONSchema(), 'TacticalWorkspace')

export interface SourceValidation {
  valid: boolean
  errors: string[]
  components: string[]
}

/** Backend validation of an OpenUI Lang program against the real TOUCHLINE library. */
export function validateOpenUILang(source: string): SourceValidation {
  const trimmed = source.trim()
  if (!trimmed) return { valid: false, errors: ['El programa OpenUI está vacío.'], components: [] }
  try {
    const result = parser.parse(trimmed) as {
      root?: unknown
      errors?: unknown[]
      meta?: { errors?: unknown[] }
    }
    const rawErrors = result.errors ?? result.meta?.errors ?? []
    const errors = rawErrors.map((e) => {
      if (typeof e === 'string') return e
      const obj = e as { message?: string; hint?: string }
      return [obj.message, obj.hint].filter(Boolean).join(' — ') || JSON.stringify(e)
    })
    const { components } = analyzeOpenUISource(trimmed)
    // Action expressions such as @ToAssistant("...") must be passed bare, never quoted as strings.
    if (/["']@(?:ToAssistant|Action|OpenUrl|Run|Set|Reset)\s*\(/.test(trimmed)) {
      errors.push('Las expresiones de acción (@ToAssistant, Action, ...) deben pasarse sin comillas.')
    }
    const valid = result.root != null && errors.length === 0
    if (result.root == null && errors.length === 0) errors.push('El programa no define un nodo root válido.')
    return { valid, errors, components }
  } catch (error) {
    return {
      valid: false,
      errors: [error instanceof Error ? error.message : 'Error desconocido al interpretar OpenUI Lang.'],
      components: analyzeOpenUISource(trimmed).components,
    }
  }
}

/** Removes markdown fences and leading/trailing noise that models sometimes add. */
export function cleanOpenUISource(raw: string): string {
  const text = raw.trim()
  const fenced = text.match(/```(?:openui(?:-lang)?|openui-lang)?\s*\n([\s\S]*?)```/i)
  const body = fenced ? fenced[1] : text
  return body.trim()
}

/** Incremental cleanup while streaming: strips a leading code fence without waiting for the closing fence. */
export function cleanStreamingOpenUISource(raw: string): string {
  let text = raw
  const leadingFence = text.match(/^\s*```[a-zA-Z0-9_-]*\s*\n?/)
  if (leadingFence) text = text.slice(leadingFence[0].length)
  text = text.replace(/\n?```\s*$/, '')
  return text.trimStart()
}

export function parserLibraryId() {
  return touchlineLibrary.id ?? 'touchline'
}
