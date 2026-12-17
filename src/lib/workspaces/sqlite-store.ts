import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Locale } from '../i18n'
import type { WorkspaceProviderId } from './contract'

export type ProviderOptionKind = 'suggestion' | 'support'

export interface ProviderOptionRecord {
  id: string
  question: string
  label: string
  tag?: string
  kind: ProviderOptionKind
  position: number
  information: Record<string, unknown>
}

export interface ProviderRecentRecord {
  id: string
  question: string
  locale: Locale
  askedAt: string
  clockSeconds: number
  workspaceId?: string
  information?: Record<string, unknown>
}

export interface SeedOptionInput {
  id?: string
  locale: Locale
  question: string
  label: string
  tag?: string
  information?: Record<string, unknown>
}

export interface SeedProviderInput {
  suggestions: SeedOptionInput[]
  supportQuestions: SeedOptionInput[]
}

const DB_FILES: Record<WorkspaceProviderId, string> = {
  mock: 'mock.sqlite',
  openui: 'openui.sqlite',
}

const connections = new Map<string, DatabaseSync>()

export function sqliteDataDir(override?: string): string {
  return override || process.env.TOUCHLINE_SQLITE_DIR || join(process.cwd(), '.data', 'sqlite')
}

export function providerDbPath(provider: WorkspaceProviderId, dataDir = sqliteDataDir()): string {
  return join(dataDir, DB_FILES[provider])
}

function createSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS suggestions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      locale TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('suggestion', 'support')),
      position INTEGER NOT NULL DEFAULT 0,
      question TEXT NOT NULL,
      label TEXT NOT NULL,
      tag TEXT,
      information TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (provider, locale, kind, question)
    );
    CREATE INDEX IF NOT EXISTS idx_suggestions_provider_locale_kind
      ON suggestions (provider, locale, kind, position);

    CREATE TABLE IF NOT EXISTS recent_questions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      locale TEXT NOT NULL,
      question TEXT NOT NULL,
      asked_at TEXT NOT NULL,
      clock_seconds REAL NOT NULL DEFAULT 0,
      workspace_id TEXT,
      information TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_recent_provider_locale
      ON recent_questions (provider, locale, asked_at DESC);
  `)
}

/** Opens (and lazily creates the schema for) the SQLite database belonging to one provider. */
export function getProviderDb(provider: WorkspaceProviderId, dataDir?: string): DatabaseSync {
  const path = providerDbPath(provider, sqliteDataDir(dataDir))
  const cached = connections.get(path)
  if (cached) return cached
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 3000;')
  createSchema(db)
  connections.set(path, db)
  return db
}

/** Test helper: closes cached connections so the next call reopens the files. */
export function closeSqliteConnections(): void {
  for (const db of connections.values()) {
    try { db.close() } catch { /* ignore */ }
  }
  connections.clear()
}

function parseJson(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || !value.trim()) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function mapOptionRow(row: Record<string, unknown>): ProviderOptionRecord {
  return {
    id: String(row.id),
    question: String(row.question),
    label: String(row.label),
    ...(typeof row.tag === 'string' && row.tag ? { tag: row.tag } : {}),
    kind: row.kind === 'support' ? 'support' : 'suggestion',
    position: Number(row.position ?? 0),
    information: parseJson(row.information),
  }
}

function mapRecentRow(row: Record<string, unknown>): ProviderRecentRecord {
  return {
    id: String(row.id),
    question: String(row.question),
    locale: row.locale === 'es' ? 'es' : 'en',
    askedAt: String(row.asked_at),
    clockSeconds: Number(row.clock_seconds ?? 0),
    ...(typeof row.workspace_id === 'string' && row.workspace_id ? { workspaceId: row.workspace_id } : {}),
    information: parseJson(row.information),
  }
}

function normalizeQuestion(question: string): string {
  return String(question ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Provider-scoped options (suggestions max 3 + support questions) read from its SQLite DB. */
export function getProviderOptions(provider: WorkspaceProviderId, locale: Locale, dataDir?: string): {
  suggestions: ProviderOptionRecord[]
  supportQuestions: ProviderOptionRecord[]
} {
  const db = getProviderDb(provider, dataDir)
  const rows = db.prepare(
    `SELECT id, question, label, tag, kind, position, information
       FROM suggestions
      WHERE provider = ? AND locale = ?
      ORDER BY position ASC, id ASC`,
  ).all(provider, locale) as unknown as Record<string, unknown>[]
  const options = rows.map(mapOptionRow)
  return {
    suggestions: options.filter((option) => option.kind === 'suggestion').slice(0, 3),
    supportQuestions: options.filter((option) => option.kind === 'support').slice(0, 2),
  }
}

export function getProviderSupportQuestions(provider: WorkspaceProviderId, locale: Locale): string[] {
  return getProviderOptions(provider, locale).supportQuestions.map((option) => option.question)
}

/** Idempotently replaces the option rows for one provider database (used by `pnpm run seed`). */
export function seedProviderOptions(provider: WorkspaceProviderId, input: SeedProviderInput, dataDir?: string): {
  path: string
  suggestions: number
  supportQuestions: number
} {
  const path = providerDbPath(provider, sqliteDataDir(dataDir))
  const db = getProviderDb(provider, dataDir)
  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM suggestions WHERE provider = ?').run(provider)
    const insert = db.prepare(
      `INSERT INTO suggestions
        (id, provider, locale, kind, position, question, label, tag, information, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertGroup = (kind: ProviderOptionKind, rows: SeedOptionInput[]) => {
      rows.forEach((row, index) => {
        const id = row.id ?? `${kind}:${row.locale}:${index + 1}:${normalizeQuestion(row.question).slice(0, 48)}`
        insert.run(
          id,
          provider,
          row.locale,
          kind,
          index,
          row.question.trim(),
          row.label.trim(),
          row.tag ?? null,
          JSON.stringify(row.information ?? {}),
          now,
          now,
        )
      })
    }
    insertGroup('suggestion', input.suggestions)
    insertGroup('support', input.supportQuestions)
    db.exec('COMMIT')
    return {
      path,
      suggestions: input.suggestions.length,
      supportQuestions: input.supportQuestions.length,
    }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function listRecentQuestions(provider: WorkspaceProviderId, locale: Locale, limit = 12, dataDir?: string): ProviderRecentRecord[] {
  const db = getProviderDb(provider, dataDir)
  const rows = db.prepare(
    `SELECT id, question, locale, asked_at, clock_seconds, workspace_id, information
       FROM recent_questions
      WHERE provider = ? AND locale = ?
      ORDER BY asked_at DESC, rowid DESC
      LIMIT ?`,
  ).all(provider, locale, Math.max(1, Math.min(50, limit))) as unknown as Record<string, unknown>[]
  return rows.map(mapRecentRow)
}

export interface SaveRecentInput {
  id: string
  question: string
  locale: Locale
  askedAt: string
  clockSeconds: number
  workspaceId?: string
  information?: Record<string, unknown>
}

/** Upserts a recent question and keeps one row per normalised question inside the provider DB. */
export function saveRecentQuestion(provider: WorkspaceProviderId, input: SaveRecentInput, dataDir?: string): ProviderRecentRecord {
  const db = getProviderDb(provider, dataDir)
  const now = new Date().toISOString()
  const information: Record<string, unknown> = { ...(input.information ?? {}) }
  if (input.workspaceId) information.workspaceId = input.workspaceId
  db.exec('BEGIN')
  try {
    const existingRows = db.prepare(
      'SELECT id, question FROM recent_questions WHERE provider = ? AND locale = ?',
    ).all(provider, input.locale) as unknown as Record<string, unknown>[]
    const key = normalizeQuestion(input.question)
    const deleteStmt = db.prepare('DELETE FROM recent_questions WHERE id = ?')
    for (const row of existingRows) {
      if (String(row.id) !== input.id && normalizeQuestion(String(row.question)) === key) {
        deleteStmt.run(String(row.id))
      }
    }
    db.prepare(
      `INSERT INTO recent_questions
        (id, provider, locale, question, asked_at, clock_seconds, workspace_id, information, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         question = excluded.question,
         asked_at = excluded.asked_at,
         clock_seconds = excluded.clock_seconds,
         workspace_id = COALESCE(excluded.workspace_id, recent_questions.workspace_id),
         information = excluded.information,
         updated_at = excluded.updated_at`,
    ).run(
      input.id,
      provider,
      input.locale,
      input.question.trim(),
      input.askedAt,
      input.clockSeconds,
      input.workspaceId ?? null,
      JSON.stringify(information),
      now,
      now,
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  const row = db.prepare('SELECT id, question, locale, asked_at, clock_seconds, workspace_id, information FROM recent_questions WHERE id = ?').get(input.id) as unknown as Record<string, unknown> | undefined
  if (!row) throw new Error('Recent question could not be saved.')
  return mapRecentRow(row)
}

export function deleteRecentQuestion(provider: WorkspaceProviderId, id: string, dataDir?: string): boolean {
  const db = getProviderDb(provider, dataDir)
  const result = db.prepare('DELETE FROM recent_questions WHERE provider = ? AND id = ?').run(provider, id)
  return Number(result.changes) > 0
}
