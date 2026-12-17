import { generateSystemPrompt } from '@openuidev/react-lang'
import { buildFactSheet } from '../analytics'
import { matchData } from '../../data/match'
import { touchlineLibrary, touchlinePromptOptions } from '../openui/library'

let cached: string | null = null

export function systemPrompt() {
  if (!cached) {
    cached = generateSystemPrompt({
      library: touchlineLibrary.toSpec(),
      promptOptions: touchlinePromptOptions,
    })
  }
  return cached
}

export function factSheet(time: number) {
  return buildFactSheet(matchData, time)
}

export const OPENUI_EVENT_IDS = matchData.events.map(e => e.id)
export const OPENUI_PLAYER_IDS = matchData.players.map(p => p.id)
