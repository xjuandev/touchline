import { createFileRoute } from '@tanstack/react-router'
import OpenAI from 'openai'
import { matchData } from '../data/match'
import type { InspectionInsight, InspectMomentRequest } from '../lib/inspection'
import type { Locale } from '../lib/i18n'
import { openuiConfig } from '../lib/openui-env'
import { buildInspectionInsightContext, buildInsightModelMessages, buildMockInspectionInsights } from '../lib/inspection-insights'
import { configuredProviderIdSafe } from '../lib/workspaces/service'

interface InsightRequestBody {
  timeSeconds?: unknown
  evidenceId?: unknown
  eventId?: unknown
  playerIds?: unknown
  selectedPlayerId?: unknown
  locale?: unknown
}

function parseInspection(body: InsightRequestBody): InspectMomentRequest | null {
  const timeSeconds = typeof body.timeSeconds === 'number' && Number.isFinite(body.timeSeconds)
    ? Math.max(0, Math.min(matchData.durationSeconds, body.timeSeconds))
    : null
  if (timeSeconds == null) return null
  const evidenceId = typeof body.evidenceId === 'string' && body.evidenceId.trim() ? body.evidenceId.trim() : undefined
  const eventId = typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : undefined
  const playerIds = Array.isArray(body.playerIds)
    ? body.playerIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).slice(0, 8)
    : undefined
  return {
    timeSeconds,
    ...(evidenceId ? { evidenceId } : {}),
    ...(eventId ? { eventId } : {}),
    ...(playerIds && playerIds.length > 0 ? { playerIds } : {}),
  }
}

function parseInsights(raw: string): InspectionInsight[] {
  let cleaned = raw.trim()
  if (cleaned.startsWith('```')) cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const objectStart = cleaned.indexOf('{')
  const objectEnd = cleaned.lastIndexOf('}')
  if (objectStart >= 0 && objectEnd > objectStart) cleaned = cleaned.slice(objectStart, objectEnd + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    throw new Error('The model did not return valid JSON for the insights.')
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { insights?: unknown }).insights)
      ? (parsed as { insights: unknown[] }).insights
      : null
  if (!list) throw new Error('The model response did not contain insights.')
  const insights = list.slice(0, 3).map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid insight item.')
    const obj = item as { title?: unknown; detail?: unknown }
    const title = typeof obj.title === 'string' ? obj.title.trim() : ''
    const detail = typeof obj.detail === 'string' ? obj.detail.trim() : ''
    if (!title || !detail) throw new Error('Insight title/detail missing.')
    return { id: `ai-${index + 1}`, title: title.slice(0, 140), detail: detail.slice(0, 600) }
  })
  if (insights.length === 0) throw new Error('The model returned no insights.')
  return insights
}

export const Route = createFileRoute('/api/insight')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: InsightRequestBody
        try {
          body = (await request.json()) as InsightRequestBody
        } catch {
          return Response.json({ error: 'Invalid request body.' }, { status: 400 })
        }
        const inspection = parseInspection(body)
        if (!inspection) {
          return Response.json({ error: 'A valid inspected moment is required.' }, { status: 400 })
        }
        const locale: Locale = body.locale === 'es' ? 'es' : 'en'
        const selectedPlayerId = typeof body.selectedPlayerId === 'string' && body.selectedPlayerId.trim()
          ? body.selectedPlayerId.trim()
          : null
        const provider = configuredProviderIdSafe()
        if (provider === 'mock') {
          const insights = buildMockInspectionInsights(matchData, inspection, locale, selectedPlayerId)
          return Response.json({ provider: 'mock', insights }, { headers: { 'Cache-Control': 'no-store' } })
        }
        if (provider !== 'openui') {
          return Response.json({ error: 'Invalid WORKSPACE_PROVIDER.' }, { status: 500 })
        }

        const apiKey = openuiConfig.apiKey
        const model = openuiConfig.model.includes('/') ? openuiConfig.model : `openai/${openuiConfig.model}`
        const chatEndpoint = `${openuiConfig.baseURL.replace(/\/+$/, '')}/chat/completions`
        if (!apiKey) {
          console.error(`[touchline] insight gateway request skipped | endpoint=${chatEndpoint} | model=${model} | key=missing`)
          return Response.json({
            code: 'INSIGHT_NOT_CONFIGURED',
            error: locale === 'es'
              ? 'La pasarela de IA no está configurada para generar la lectura del momento.'
              : 'The AI gateway is not configured to generate moment insights.',
          }, { status: 503 })
        }
        const messages = buildInsightModelMessages(buildInspectionInsightContext(matchData, inspection, locale, selectedPlayerId))
        const requestPayload = {
          endpoint: chatEndpoint,
          model,
          stream: false,
          temperature: 0.2,
          messages,
        }
        console.info(`[touchline][openui-insight -> request] endpoint=${chatEndpoint} | model=${model} | stream=false | temperature=0.2 | key=configured`)
        console.info(JSON.stringify(requestPayload, null, 2))
        const started = Date.now()
        try {
          const client = new OpenAI({ apiKey, baseURL: openuiConfig.baseURL })
          const completion = await client.chat.completions.create({
            model,
            messages,
            temperature: 0.2,
            stream: false,
          })
          const content = completion.choices[0]?.message?.content ?? ''
          console.info(`[touchline][openui-insight <- response] endpoint=${chatEndpoint} | model=${model} | stream=false | ${Date.now() - started}ms`)
          console.info(JSON.stringify({ endpoint: chatEndpoint, model, stream: false, content, response: completion }, null, 2))
          const insights = parseInsights(content)
          return Response.json({ provider: 'openui', insights }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (error) {
          const detail = error instanceof Error ? error.message : 'Insight generation failed.'
          console.error('[touchline] inspection insight generation failed:', detail)
          return Response.json({
            code: 'INSIGHT_PROVIDER_ERROR',
            error: locale === 'es'
              ? 'No se pudieron generar las ideas de este momento. Inténtalo de nuevo.'
              : 'Could not generate insights for this moment. Please try again.',
          }, { status: 502 })
        }
      },
    },
  },
})
