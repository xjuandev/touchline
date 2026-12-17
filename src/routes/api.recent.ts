import { createFileRoute } from '@tanstack/react-router'
import { configuredProviderIdSafe, getSavedWorkspace } from '../lib/workspaces/service'
import { deleteRecentQuestion, listRecentQuestions, saveRecentQuestion } from '../lib/workspaces/sqlite-store'
import type { Locale } from '../lib/i18n'

interface RecentBody {
  id?: unknown
  question?: unknown
  locale?: unknown
  askedAt?: unknown
  clockSeconds?: unknown
  workspaceId?: unknown
  information?: unknown
}

function activeProvider() {
  const provider = configuredProviderIdSafe()
  return provider === 'mock' || provider === 'openui' ? provider : null
}

export const Route = createFileRoute('/api/recent')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const provider = activeProvider()
        if (!provider) return Response.json({ error: 'Invalid WORKSPACE_PROVIDER.' }, { status: 500 })
        const locale = new URL(request.url).searchParams.get('locale') === 'es' ? 'es' : 'en'
        return Response.json({ recentQuestions: listRecentQuestions(provider, locale, 12) }, { headers: { 'Cache-Control': 'no-store' } })
      },
      POST: async ({ request }) => {
        const provider = activeProvider()
        if (!provider) return Response.json({ error: 'Invalid WORKSPACE_PROVIDER.' }, { status: 500 })
        try {
          const body = (await request.json()) as RecentBody
          const id = typeof body.id === 'string' ? body.id.trim().slice(0, 120) : ''
          const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : ''
          if (!id || !question) return Response.json({ error: 'Invalid recent question.' }, { status: 400 })
          const locale: Locale = body.locale === 'es' ? 'es' : 'en'
          const askedAt = typeof body.askedAt === 'string' && Number.isFinite(Date.parse(body.askedAt))
            ? new Date(body.askedAt).toISOString()
            : new Date().toISOString()
          const clockSeconds = typeof body.clockSeconds === 'number' && Number.isFinite(body.clockSeconds)
            ? Math.max(0, body.clockSeconds)
            : 0
          const requestedWorkspaceId = typeof body.workspaceId === 'string' && body.workspaceId.trim()
            ? body.workspaceId.trim().slice(0, 120)
            : undefined
          const linkedWorkspace = requestedWorkspaceId ? await getSavedWorkspace(requestedWorkspaceId) : null
          const workspaceId = linkedWorkspace && linkedWorkspace.provider === provider ? requestedWorkspaceId : undefined
          const information = body.information && typeof body.information === 'object' && !Array.isArray(body.information)
            ? body.information as Record<string, unknown>
            : {}
          const saved = saveRecentQuestion(provider, {
            id,
            question,
            locale,
            askedAt,
            clockSeconds,
            ...(workspaceId ? { workspaceId } : {}),
            information,
          })
          return Response.json({ recent: saved, recentQuestions: listRecentQuestions(provider, locale, 12) }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (error) {
          console.error('[touchline] recent question save failed:', error)
          return Response.json({ error: 'Could not save recent question.' }, { status: 500 })
        }
      },
      DELETE: async ({ request }) => {
        const provider = activeProvider()
        if (!provider) return Response.json({ error: 'Invalid WORKSPACE_PROVIDER.' }, { status: 500 })
        const id = new URL(request.url).searchParams.get('id') ?? ''
        if (!id) return Response.json({ error: 'Missing recent question id.' }, { status: 400 })
        const deleted = deleteRecentQuestion(provider, id)
        return Response.json({ deleted }, { headers: { 'Cache-Control': 'no-store' } })
      },
    },
  },
})
