import { closeSqliteConnections, seedProviderOptions, type SeedOptionInput } from '../src/lib/workspaces/sqlite-store'
import type { Locale } from '../src/lib/i18n'
import type { WorkspaceProviderId } from '../src/lib/workspaces/contract'

const SPATIAL = {
  en: 'How did both teams occupy space across the pitch during the first half?',
  es: '¿Cómo ocuparon ambos equipos el espacio del campo durante la primera parte?',
}
const BALL_ACTIONS = {
  en: 'Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?',
  es: '¿Qué jugadores participaron en más acciones de balón registradas y cuándo se produjeron pases, conducciones, centros y tiros?',
}
const BALL_ACTIONS_FIRST_HALF = {
  en: 'Which players were involved in the most recorded ball actions during the first half, and when did passes, drives, crosses and shots occur?',
  es: '¿Qué jugadores participaron en más acciones de balón registradas durante la primera parte y cuándo se produjeron pases, conducciones, centros y tiros?',
}

function option(
  provider: WorkspaceProviderId,
  kind: 'suggestion' | 'support',
  id: string,
  locale: Locale,
  question: string,
  label: string,
  tag: string,
  information: Record<string, unknown>,
): SeedOptionInput {
  return {
    id: `${provider}:${kind}:${id}:${locale}`,
    locale,
    question,
    label,
    tag,
    information: { provider, kind, seedVersion: 1, ...information },
  }
}

function buildSeed(provider: WorkspaceProviderId): { suggestions: SeedOptionInput[]; supportQuestions: SeedOptionInput[] } {
  const spatialInformation = {
    intent: 'spatial-occupation',
    description: 'First-half spatial occupation from recorded pitch-space player positions; not possession.',
    scope: 'first-half',
    analysisScope: { fromSeconds: 0, toSeconds: 2700, kind: 'range' },
  }
  const ballInformation = {
    intent: 'recorded-ball-actions',
    description: 'Recorded players, action types and timings for passes, drives, crosses, shots and the other recorded actions.',
    scope: 'match-to-cutoff',
  }
  const ballFirstHalfInformation = {
    ...ballInformation,
    scope: 'first-half',
    analysisScope: { fromSeconds: 0, toSeconds: 2700, kind: 'range' },
  }

  const supportQuestions: SeedOptionInput[] = [
    option(provider, 'support', 'spatial-occupation', 'en', SPATIAL.en, 'First-half spatial occupation', 'SPATIAL OCCUPATION', spatialInformation),
    option(provider, 'support', 'spatial-occupation', 'es', SPATIAL.es, 'Ocupación espacial de la primera parte', 'OCUPACIÓN ESPACIAL', spatialInformation),
    option(provider, 'support', 'recorded-ball-actions', 'en', BALL_ACTIONS.en, 'Recorded ball actions', 'RECORDED BALL ACTIONS', ballInformation),
    option(provider, 'support', 'recorded-ball-actions', 'es', BALL_ACTIONS.es, 'Acciones de balón registradas', 'ACCIONES DE BALÓN', ballInformation),
  ]

  if (provider === 'mock') {
    const suggestions: SeedOptionInput[] = [
      option(provider, 'suggestion', 'spatial-occupation', 'en', SPATIAL.en, 'First-half spatial occupation', 'SPATIAL OCCUPATION', spatialInformation),
      option(provider, 'suggestion', 'spatial-occupation', 'es', SPATIAL.es, 'Ocupación espacial de la primera parte', 'OCUPACIÓN ESPACIAL', spatialInformation),
      option(provider, 'suggestion', 'recorded-ball-actions', 'en', BALL_ACTIONS.en, 'Recorded ball actions', 'RECORDED BALL ACTIONS', ballInformation),
      option(provider, 'suggestion', 'recorded-ball-actions', 'es', BALL_ACTIONS.es, 'Acciones de balón registradas', 'ACCIONES DE BALÓN', ballInformation),
    ]
    return { suggestions, supportQuestions }
  }

  const suggestions: SeedOptionInput[] = [
    option(provider, 'suggestion', 'spatial-occupation', 'en', SPATIAL.en, 'First-half spatial occupation', 'SPATIAL OCCUPATION', spatialInformation),
    option(provider, 'suggestion', 'spatial-occupation', 'es', SPATIAL.es, 'Ocupación espacial de la primera parte', 'OCUPACIÓN ESPACIAL', spatialInformation),
    option(provider, 'suggestion', 'recorded-ball-actions', 'en', BALL_ACTIONS.en, 'Recorded ball actions', 'BALL ACTIONS', ballInformation),
    option(provider, 'suggestion', 'recorded-ball-actions', 'es', BALL_ACTIONS.es, 'Acciones de balón registradas', 'ACCIONES DE BALÓN', ballInformation),
    option(provider, 'suggestion', 'first-half-ball-actions', 'en', BALL_ACTIONS_FIRST_HALF.en, 'First-half recorded ball actions', 'FIRST-HALF ACTIONS', ballFirstHalfInformation),
    option(provider, 'suggestion', 'first-half-ball-actions', 'es', BALL_ACTIONS_FIRST_HALF.es, 'Acciones de balón de la primera parte', 'ACCIONES 1ª PARTE', ballFirstHalfInformation),
  ]
  return { suggestions, supportQuestions }
}

function main() {
  const requested = process.argv.find((arg) => arg.startsWith('--provider='))?.split('=')[1]
  const providers: WorkspaceProviderId[] = requested === 'mock' || requested === 'openui'
    ? [requested]
    : ['mock', 'openui']
  for (const provider of providers) {
    const result = seedProviderOptions(provider, buildSeed(provider))
    console.log(`[seed] ${provider}: ${result.suggestions} suggestion rows (en/es), ${result.supportQuestions} support rows -> ${result.path}`)
  }
  closeSqliteConnections()
}

main()
