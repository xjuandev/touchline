import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  COMPONENT_LIBRARY_VERSION,
  WORKSPACE_SCHEMA_VERSION,
  compatibilityIssues,
  contextSignature,
  type ResolvedContext,
  type WorkspaceDefinition,
  type WorkspaceGenerationMetadata,
  type WorkspaceMetadata,
  type WorkspaceProviderId,
  type WorkspaceRecord,
} from './contract'
import { recordScope, type AnalysisScope } from '../temporal'

export interface SaveWorkspaceInput {
  id?: string
  matchId: string
  question: string
  context: ResolvedContext
  definition: WorkspaceDefinition
  provider: WorkspaceProviderId
  generationMetadata: WorkspaceGenerationMetadata
  metadata?: WorkspaceMetadata
  /** Explicit analysis scope; defaults to context.analysisScope. */
  analysisScope?: AnalysisScope
  /** Root workspace id of the analysis lineage (defaults to this record's id). */
  lineageId?: string
  /** Previous version id when created by "Update analysis to live". */
  parentId?: string
  /** Version number for new lineage records (defaults to 1; overwriting an existing id increments). */
  version?: number
}

export interface MetadataPatch {
  title?: string
  notes?: string
  tags?: string[]
  archived?: boolean
}

export interface ReuseQuery {
  matchId: string
  context: ResolvedContext
  provider?: WorkspaceProviderId
}

export interface WorkspaceRepository {
  save(input: SaveWorkspaceInput): Promise<WorkspaceRecord>
  getById(id: string): Promise<WorkspaceRecord | null>
  list(options?: { matchId?: string; includeArchived?: boolean }): Promise<WorkspaceRecord[]>
  updateMetadata(id: string, patch: MetadataPatch): Promise<WorkspaceRecord | null>
  checkCompatibility(record: WorkspaceRecord): { compatible: boolean; reasons: string[] }
  findReusable(query: ReuseQuery): Promise<WorkspaceRecord | null>
  delete(id: string): Promise<boolean>
  /** Persist an existing snapshot idempotently (manual save); never creates duplicate entries. */
  upsert(record: WorkspaceRecord): Promise<WorkspaceRecord>
}

function hashString(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Normalised question identity used to keep Saved investigations free of repeated questions. */
export function questionKey(question: string): string {
  return String(question ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function createWorkspaceId(
  matchId: string,
  context: ResolvedContext,
  provider: WorkspaceProviderId,
  schemaVersion = WORKSPACE_SCHEMA_VERSION,
  libraryVersion = COMPONENT_LIBRARY_VERSION,
): string {
  const sig = contextSignature(context)
  return `ws_${hashString([matchId, sig, provider, schemaVersion, libraryVersion].join('|'))}`
}

function samePerspectiveSet(a: string[], b: string[]): boolean {
  const sa = [...new Set(a)].sort()
  const sb = [...new Set(b)].sort()
  return sa.length === sb.length && sa.every((v, i) => v === sb[i])
}

export function checkWorkspaceCompatibility(record: WorkspaceRecord): { compatible: boolean; reasons: string[] } {
  const reasons = compatibilityIssues(record)
  return { compatible: reasons.length === 0, reasons }
}

/** In-memory base implementation shared by memory and file repositories. */
export class BaseWorkspaceRepository implements WorkspaceRepository {
  private cache: Map<string, WorkspaceRecord> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private readonly now: () => Date

  constructor(now: () => Date = () => new Date()) {
    this.now = now
  }

  protected async loadRecords(): Promise<WorkspaceRecord[]> {
    return []
  }

  protected async persistRecords(_records: WorkspaceRecord[]): Promise<void> {
    // no-op for memory repositories
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  private async ensureLoaded(): Promise<Map<string, WorkspaceRecord>> {
    if (this.cache) return this.cache
    const records = await this.loadRecords()
    // Records created before `locale` was stored can be recovered from the context signature tail.
    const normalized = records.map((r) => {
      const scope = recordScope(r)
      const base = { ...r, analysisScope: scope, lineageId: r.lineageId ?? r.id }
      if (base.locale === 'es' || base.locale === 'en') return base
      const tail = base.contextSignature?.split('|').pop()
      return { ...base, locale: tail === 'en' ? ('en' as const) : ('es' as const) }
    })
    this.cache = new Map(normalized.map((r) => [r.id, r]))
    return this.cache
  }

  save(input: SaveWorkspaceInput): Promise<WorkspaceRecord> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const now = this.now().toISOString()
      const signature = contextSignature(input.context)
      let id = input.id ?? createWorkspaceId(input.matchId, input.context, input.provider)
      const inputLocale = input.context.locale ?? 'en'
      if (!input.id) {
        // Same question asked again: update the existing saved analysis instead of adding a duplicate.
        // Explicit "Update analysis" versions (parentId) keep their own lineage/version record.
        const sameQuestion = !input.parentId
          ? [...map.values()].find((r) =>
              r.matchId === input.matchId &&
              r.provider === input.provider &&
              (r.locale ?? 'en') === inputLocale &&
              questionKey(r.question) === questionKey(input.question))
          : undefined
        if (sameQuestion) {
          id = sameQuestion.id
        } else {
          const existing = map.get(id)
          // Never overwrite a record from another context/schema silently.
          if (existing && (existing.matchId !== input.matchId || existing.contextSignature !== signature || existing.schemaVersion !== WORKSPACE_SCHEMA_VERSION)) {
            id = `${id}_${hashString([input.question, String(map.size), now].join('|'))}`
          }
        }
      }
      const existing = map.get(id)
      const scope = input.analysisScope ?? input.context.analysisScope
      const record: WorkspaceRecord = {
        id,
        matchId: input.matchId,
        question: input.question,
        analysisScope: scope,
        lineageId: input.lineageId ?? existing?.lineageId ?? id,
        ...(input.parentId ? { parentId: input.parentId } : {}),
        primaryPerspective: input.context.primaryPerspective,
        secondaryPerspectives: [...input.context.secondaryPerspectives],
        intent: input.context.intent,
        resolution: input.context.resolution,
        contextSignature: signature,
        definition: input.definition,
        libraryVersion: input.definition.libraryVersion,
        schemaVersion: input.definition.schemaVersion,
        provider: input.provider,
        locale: input.context.locale ?? existing?.locale ?? 'es',
        generationMetadata: input.generationMetadata,
        metadata: { ...(existing?.metadata ?? {}), ...(input.metadata ?? {}) },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        version: existing ? existing.version + 1 : Math.max(1, input.version ?? 1),
      }
      map.set(id, record)
      await this.persistRecords([...map.values()])
      return record
    })
  }

  getById(id: string): Promise<WorkspaceRecord | null> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      return map.get(id) ?? null
    })
  }

  list(options?: { matchId?: string; includeArchived?: boolean }): Promise<WorkspaceRecord[]> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const sorted = [...map.values()]
        .filter((r) => (options?.matchId ? r.matchId === options.matchId : true))
        .filter((r) => (options?.includeArchived ? true : !r.metadata.archived))
        .filter((r) => checkWorkspaceCompatibility(r).compatible)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.version - a.version))
      // One Saved item per match + provider + locale + question: repeated queries update the same entry.
      const seen = new Set<string>()
      return sorted.filter((r) => {
        const key = `${r.matchId}|${r.provider}|${r.locale ?? 'es'}|${questionKey(r.question)}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    })
  }

  updateMetadata(id: string, patch: MetadataPatch): Promise<WorkspaceRecord | null> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const existing = map.get(id)
      if (!existing) return null
      const updated: WorkspaceRecord = {
        ...existing,
        metadata: { ...existing.metadata, ...patch },
        updatedAt: this.now().toISOString(),
        version: existing.version + 1,
      }
      map.set(id, updated)
      await this.persistRecords([...map.values()])
      return updated
    })
  }

  checkCompatibility(record: WorkspaceRecord): { compatible: boolean; reasons: string[] } {
    return checkWorkspaceCompatibility(record)
  }

  findReusable(query: ReuseQuery): Promise<WorkspaceRecord | null> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const candidates = [...map.values()]
        .filter((r) => r.matchId === query.matchId)
        .filter((r) => (query.provider ? r.provider === query.provider : true))
        .filter((r) => !r.metadata.archived)
        .filter((r) => checkWorkspaceCompatibility(r).compatible)
        .filter((r) => r.intent === query.context.intent)
        .filter((r) => r.primaryPerspective === query.context.primaryPerspective)
        .filter((r) => samePerspectiveSet(r.secondaryPerspectives, query.context.secondaryPerspectives))
        .filter((r) => query.context.requiredCapabilities.every((cap) => r.definition.capabilities.includes(cap)))
        .filter((r) => r.contextSignature === contextSignature(query.context))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.version - a.version))
      return candidates[0] ?? null
    })
  }

  delete(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const removed = map.delete(id)
      if (removed) await this.persistRecords([...map.values()])
      return removed
    })
  }

  upsert(record: WorkspaceRecord): Promise<WorkspaceRecord> {
    return this.enqueue(async () => {
      const map = await this.ensureLoaded()
      const now = this.now().toISOString()
      const existing = map.get(record.id)
      const next: WorkspaceRecord = {
        ...record,
        createdAt: existing?.createdAt ?? record.createdAt,
        updatedAt: now,
        version: existing?.version ?? record.version,
      }
      map.set(record.id, next)
      await this.persistRecords([...map.values()])
      return next
    })
  }
}

export class MemoryWorkspaceRepository extends BaseWorkspaceRepository {
  constructor(now?: () => Date) {
    super(now)
  }
}

interface StoreFile {
  version: number
  records: WorkspaceRecord[]
}

export class FileWorkspaceRepository extends BaseWorkspaceRepository {
  private readonly filePath: string

  constructor(filePath: string, now?: () => Date) {
    super(now)
    this.filePath = filePath
  }

  protected override async loadRecords(): Promise<WorkspaceRecord[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as StoreFile
      return Array.isArray(parsed.records) ? parsed.records : []
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') return []
      throw error
    }
  }

  protected override async persistRecords(records: WorkspaceRecord[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const payload: StoreFile = { version: 1, records }
    await writeFile(this.filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  }
}

let singleton: WorkspaceRepository | null = null

/** Server-side persistent repository (`.data/workspaces.json`). */
export function getWorkspaceRepository(): WorkspaceRepository {
  if (!singleton) {
    singleton = new FileWorkspaceRepository(join(process.cwd(), '.data', 'workspaces.json'))
  }
  return singleton
}

/** Test helper that resets the module-level singleton. */
export function resetWorkspaceRepositoryForTests(repository?: WorkspaceRepository): void {
  singleton = repository ?? null
}
