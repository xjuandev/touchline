import type { MatchData, MatchEvent, TeamId } from '../data/types'
import { eventTimeSeconds } from './match-state'
import type { Locale } from './i18n'

export type ShotOutcome = 'goal' | 'saved' | 'blocked' | 'off-target'

export type ShotZoneId = 'central' | 'left' | 'right' | 'outside'

export interface ShotRecord {
  event: MatchEvent
  x: number
  y: number
  outcome: ShotOutcome
  zone: ShotZoneId
  timeSeconds: number
}

export interface ShotZoneSummary {
  id: ShotZoneId
  total: number
  goals: number
  saved: number
  blocked: number
  offTarget: number
}

export interface ShotSummary {
  shots: ShotRecord[]
  total: number
  goals: number
  onTarget: number
  blocked: number
  offTarget: number
  conversion: number
  zones: ShotZoneSummary[]
  topZone: ShotZoneSummary
}

export const SHOT_ZONE_ORDER: ShotZoneId[] = ['central', 'left', 'right', 'outside']

export const SHOT_ZONE_LABELS: Record<ShotZoneId, { en: string; es: string }> = {
  central: { en: 'Central box', es: 'Zona central del área' },
  left: { en: 'Left of the box', es: 'Lado izquierdo del área' },
  right: { en: 'Right of the box', es: 'Lado derecho del área' },
  outside: { en: 'Outside the box', es: 'Fuera del área' },
}

export const SHOT_OUTCOME_LABELS: Record<ShotOutcome, { en: string; es: string }> = {
  goal: { en: 'Goal', es: 'Gol' },
  saved: { en: 'Saved', es: 'Parada' },
  blocked: { en: 'Blocked', es: 'Bloqueado' },
  'off-target': { en: 'Off target', es: 'Fuera' },
}

export function shotOutcomeLabel(outcome: ShotOutcome, locale: Locale): string {
  return locale === 'es' ? SHOT_OUTCOME_LABELS[outcome].es : SHOT_OUTCOME_LABELS[outcome].en
}

export function shotZoneLabel(zone: ShotZoneId, locale: Locale): string {
  return locale === 'es' ? SHOT_ZONE_LABELS[zone].es : SHOT_ZONE_LABELS[zone].en
}

export function classifyShotOutcome(event: MatchEvent): ShotOutcome {
  if (event.type === 'goal' || event.outcome === 'goal') return 'goal'
  if (event.outcome === 'saved' || event.type === 'save') return 'saved'
  if (event.outcome === 'blocked') return 'blocked'
  return 'off-target'
}

/** Classifies a shot into a goal-relative zone (depth in metres, lateral offset relative to the team's attack). */
export function classifyShotZone(event: MatchEvent, team: TeamId): ShotZoneId {
  const x = event.x ?? 50
  const y = event.y ?? 50
  const depthM = (team === 'home' ? 100 - x : x) * 1.05
  const lateralM = (y - 50) * 0.68
  if (depthM > 16.5) return 'outside'
  if (Math.abs(lateralM) <= 7) return 'central'
  // Facing right (home), the left side of the attack is the top half (negative lateral);
  // facing left (away), it is the bottom half (positive lateral).
  const leftSide = team === 'home' ? lateralM < 0 : lateralM > 0
  return leftSide ? 'left' : 'right'
}

/** Recorded shot events for one team inside the analysis scope (never future events). */
export function getTeamShots(data: MatchData, team: TeamId, timeSeconds: number, fromSeconds = 0): ShotRecord[] {
  const tolerance = timeSeconds >= data.durationSeconds - 1 ? 2 : 0.5
  return data.events
    .filter((e) => e.team === team && (e.type === 'shot' || e.type === 'goal'))
    .filter((e) => eventTimeSeconds(e) <= timeSeconds + tolerance && eventTimeSeconds(e) >= fromSeconds - 0.001)
    .filter((e): e is MatchEvent & { x: number; y: number } => e.x != null && e.y != null)
    .map((e) => ({
      event: e,
      x: e.x,
      y: e.y,
      outcome: classifyShotOutcome(e),
      zone: classifyShotZone(e, team),
      timeSeconds: eventTimeSeconds(e),
    }))
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
}

export function summarizeShots(shots: ShotRecord[]): ShotSummary {
  const zones: ShotZoneSummary[] = SHOT_ZONE_ORDER.map((id) => {
    const inZone = shots.filter((s) => s.zone === id)
    return {
      id,
      total: inZone.length,
      goals: inZone.filter((s) => s.outcome === 'goal').length,
      saved: inZone.filter((s) => s.outcome === 'saved').length,
      blocked: inZone.filter((s) => s.outcome === 'blocked').length,
      offTarget: inZone.filter((s) => s.outcome === 'off-target').length,
    }
  })
  const goals = shots.filter((s) => s.outcome === 'goal').length
  const onTarget = shots.filter((s) => s.outcome === 'goal' || s.outcome === 'saved').length
  const blocked = shots.filter((s) => s.outcome === 'blocked').length
  const offTarget = shots.filter((s) => s.outcome === 'off-target').length
  const topZone = [...zones].sort((a, b) => b.total - a.total || b.goals - a.goals)[0]
  return {
    shots,
    total: shots.length,
    goals,
    onTarget,
    blocked,
    offTarget,
    conversion: shots.length > 0 ? Math.round((goals / shots.length) * 100) : 0,
    zones,
    topZone,
  }
}

export function getShotSummary(data: MatchData, team: TeamId, timeSeconds: number, fromSeconds = 0): ShotSummary {
  return summarizeShots(getTeamShots(data, team, timeSeconds, fromSeconds))
}


export interface ShotXgRecord {
  shot: ShotRecord
  /** Distance-based expected-goals estimate (documented deterministic model, 0.02–0.75). */
  xg: number
}

export function estimateShotXg(event: MatchEvent, team: TeamId): number {
  const x = event.x ?? 50
  const y = event.y ?? 50
  const goalX = team === 'home' ? 100 : 0
  const dx = (goalX - x) * 1.05
  const dy = (y - 50) * 0.68
  const distance = Math.hypot(dx, dy)
  return Math.round(Math.max(0.02, Math.min(0.75, 0.5 * Math.exp(-distance / 10))) * 100) / 100
}

export function getShotXgList(shots: ShotRecord[], team: TeamId): ShotXgRecord[] {
  return shots.map((shot) => ({ shot, xg: estimateShotXg(shot.event, team) }))
}

export function totalShotXg(shots: ShotRecord[], team: TeamId): number {
  return Math.round(shots.reduce((sum, shot) => sum + estimateShotXg(shot.event, team), 0) * 100) / 100
}
