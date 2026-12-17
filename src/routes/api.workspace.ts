import { createFileRoute } from '@tanstack/react-router'
import { matchData } from '../data/match'
import { COMPONENT_LIBRARY_VERSION, WORKSPACE_SCHEMA_VERSION, compatibilityIssues } from '../lib/workspaces/contract'
import { WorkspaceProviderError } from '../lib/workspaces/errors'
import { configuredProviderIdSafe, deleteSavedWorkspace, getSavedWorkspace, listSavedWorkspaces, resolveAndGenerateWorkspace, saveWorkspaceRecord } from '../lib/workspaces/service'
import type { WorkspaceRecord } from '../lib/workspaces/contract'
import { clampScope, isValidScope, type AnalysisScope } from '../lib/temporal'
import { getProviderOptions, listRecentQuestions } from '../lib/workspaces/sqlite-store'

interface WorkspaceRequest {
  question?: unknown
  time?: unknown
  matchId?: unknown
  locale?: unknown
  stream?: unknown
  scope?: unknown
  processedThroughSeconds?: unknown
  updateFromWorkspaceId?: unknown
}

function parseScope(value: unknown): AnalysisScope | null {
  if (!isValidScope(value)) return null
  return clampScope(
    {
      fromSeconds: value.fromSeconds,
      toSeconds: value.toSeconds,
      kind: value.kind,
      ...(typeof value.windowMinutes === 'number' && value.windowMinutes > 0 ? { windowMinutes: value.windowMinutes } : {}),
    },
    matchData.durationSeconds,
  )
}

export const Route = createFileRoute('/api/workspace')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const provider = configuredProviderIdSafe()
          if (provider !== 'mock' && provider !== 'openui') {
            return Response.json({ error: 'Invalid WORKSPACE_PROVIDER.' }, { status: 500 })
          }
          const id = new URL(request.url).searchParams.get('id')
          if (id) {
            const record = await getSavedWorkspace(id)
            if (!record || record.provider !== provider || record.matchId !== matchData.id || compatibilityIssues(record).length > 0) {
              return Response.json({ error: 'Investigation not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
            }
            return Response.json({ workspace: record }, { headers: { 'Cache-Control': 'no-store' } })
          }
          const locale = new URL(request.url).searchParams.get('locale') === 'es' ? 'es' : 'en'
          const allWorkspaces = await listSavedWorkspaces({ matchId: matchData.id })
          // Saved workspaces are always scoped to the active provider (mock or openui).
          const workspaces = allWorkspaces.filter((workspace) => workspace.provider === provider)
          const providerOptions = getProviderOptions(provider, locale)
          const recentQuestions = listRecentQuestions(provider, locale, 12)
          return Response.json(
            {
              matchId: matchData.id,
              provider,
              schemaVersion: WORKSPACE_SCHEMA_VERSION,
              libraryVersion: COMPONENT_LIBRARY_VERSION,
              workspaces,
              suggestions: providerOptions.suggestions,
              supportQuestions: providerOptions.supportQuestions,
              recentQuestions,
            },
            { headers: { 'Cache-Control': 'no-store' } },
          )
        } catch (error) {
          console.error('[touchline] workspace list failed:', error)
          return Response.json({ error: 'Could not load saved investigations.' }, { status: 500 })
        }
      },
      DELETE: async ({ request }) => {
        try {
          const id = new URL(request.url).searchParams.get('id') ?? ''
          if (!id) return Response.json({ error: 'Missing investigation id.' }, { status: 400 })
          const provider = configuredProviderIdSafe()
          const existing = await getSavedWorkspace(id)
          if (!existing || existing.provider !== provider) {
            return Response.json({ deleted: false })
          }
          const deleted = await deleteSavedWorkspace(id)
          return Response.json({ deleted })
        } catch (error) {
          console.error('[touchline] workspace delete failed:', error)
          return Response.json({ error: 'Could not remove the saved investigation.' }, { status: 500 })
        }
      },
      PUT: async ({ request }) => {
        try {
          const body = (await request.json()) as { workspace?: unknown }
          const candidate = body?.workspace as Partial<WorkspaceRecord> | undefined
          if (!candidate || typeof candidate !== 'object' || typeof candidate.id !== 'string' || candidate.matchId !== matchData.id) {
            return Response.json({ error: 'Invalid workspace snapshot.' }, { status: 400 })
          }
          const record = candidate as WorkspaceRecord
          const provider = configuredProviderIdSafe()
          if (record.provider !== provider) {
            return Response.json({ error: 'Workspace provider mismatch.' }, { status: 409 })
          }
          const issues = compatibilityIssues(record)
          if (issues.length > 0) {
            return Response.json({ error: 'Incompatible workspace snapshot.', issues }, { status: 409 })
          }
          const workspace = await saveWorkspaceRecord(record)
          return Response.json({ workspace }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (error) {
          console.error('[touchline] manual workspace save failed:', error)
          return Response.json({ error: 'Could not save the analysis.' }, { status: 500 })
        }
      },
      POST: async ({ request }) => {
        let body: WorkspaceRequest
        try {
          body = (await request.json()) as WorkspaceRequest
        } catch {
          return Response.json({ error: 'Invalid request body.' }, { status: 400 })
        }

        const question = typeof body.question === 'string' ? body.question.slice(0, 1000) : ''
        const time = typeof body.time === 'number' && Number.isFinite(body.time) ? body.time : 0
        const matchId = typeof body.matchId === 'string' ? body.matchId : undefined
        const locale = body.locale === 'es' ? 'es' : 'en'
        const wantsStream = body.stream === true || (request.headers.get('accept') ?? '').includes('text/event-stream')
        const scope = parseScope(body.scope)
        const processedThroughSeconds = typeof body.processedThroughSeconds === 'number' && Number.isFinite(body.processedThroughSeconds)
          ? Math.max(0, Math.min(matchData.durationSeconds, body.processedThroughSeconds))
          : undefined
        const updateFromWorkspaceId = typeof body.updateFromWorkspaceId === 'string' && body.updateFromWorkspaceId.trim()
          ? body.updateFromWorkspaceId.trim().slice(0, 120)
          : undefined
        const serviceInput = { question, time, matchId, locale, scope, processedThroughSeconds, updateFromWorkspaceId }
        console.info(`[touchline] workspace question | configuredProvider=${configuredProviderIdSafe()}`)

        if (!wantsStream) {
          try {
            const result = await resolveAndGenerateWorkspace(serviceInput)
            return Response.json(result)
          } catch (error) {
            if (error instanceof WorkspaceProviderError) {
              if (error.code !== 'UNSUPPORTED_QUESTION' && error.code !== 'INSUFFICIENT_EVIDENCE') {
                console.error(`[touchline] workspace request failed (${error.code ?? 'error'}):`, error.message)
              }
              return Response.json({ error: error.message, code: error.code, details: error.details }, { status: error.status })
            }
            console.error('[touchline] unexpected workspace error:', error)
            return Response.json({ error: 'Internal error while generating the tactical workspace.' }, { status: 500 })
          }
        }

        // SSE stream: resolved context -> live OpenUI Lang deltas -> persisted workspace record (or clear error).
        const encoder = new TextEncoder()
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            let closed = false
            const send = (event: Record<string, unknown>) => {
              if (closed) return
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
              } catch {
                closed = true
              }
            }
            try {
              const result = await resolveAndGenerateWorkspace(
                serviceInput,
                {
                  hooks: {
                    onResolved: (info) => {
                      send({
                        type: 'resolved',
                        resolvedContext: info.resolvedContext,
                        providerConfigured: info.providerConfigured,
                        reused: info.reused,
                      })
                    },
                    onGenerating: (info) => send({ type: 'generating', providerConfigured: info.providerConfigured }),
                    onSourceDelta: (delta) => send({ type: 'delta', text: delta }),
                  },
                },
              )
              send({ type: 'done', ...result })
            } catch (error) {
              if (error instanceof WorkspaceProviderError) {
                if (error.code !== 'UNSUPPORTED_QUESTION' && error.code !== 'INSUFFICIENT_EVIDENCE') {
                  console.error(`[touchline] workspace stream failed (${error.code ?? 'error'}):`, error.message)
                }
                send({ type: 'error', error: error.message, code: error.code, status: error.status, details: error.details })
              } else {
                console.error('[touchline] unexpected workspace stream error:', error)
                send({ type: 'error', error: 'Internal error while generating the tactical workspace.', status: 500 })
              }
            } finally {
              closed = true
              try {
                controller.close()
              } catch {
                // already closed
              }
            }
          },
        })

        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'X-Accel-Buffering': 'no',
          },
        })
      },
    },
  },
})
