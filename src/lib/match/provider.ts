import type { EvidenceKind, EvidenceMoment, MatchClockConfig, MatchData, MatchEvent, Player, TeamId } from '../../data/types'
import {
  buildFactSheet,
  periodComparison,
  type MatchFactSheet,
  type PeriodSummary,
} from '../analytics'
import type { AnalysisScope } from '../temporal'
import {
  eventTimeSeconds,
  eventsUpTo,
  getPlayerById,
  nearestEvent,
  playerDistanceKm,
  playerDuelsWon,
  playerMaxSpeed,
  playerPassAccuracy,
  playerPasses,
  playerProgressivePasses,
  playerRating,
  playerSprints,
  possessionAtTime,
  possessionTeamAt,
  sampleMatchFrame,
  samplePlayerPosition,
  scoreAtTime,
  statAtTime,
  type MatchFrame,
} from '../match-state'

export type StatKey =
  | 'possession'
  | 'shots'
  | 'shotsOnTarget'
  | 'xg'
  | 'passes'
  | 'passAccuracy'
  | 'progressivePasses'
  | 'pressures'
  | 'duelsWon'
  | 'recoveries'
  | 'corners'
  | 'fouls'
  | 'saves'
  | 'bigChances'
  | 'distanceKm'

export interface PlayerMetrics {
  playerId: string
  distanceKm: number
  topSpeed: number
  passAccuracy: number
  sprints: number
  passes: number
  progressivePasses: number
  duelsWon: number
  rating: number
}

export interface EventFilter {
  team?: TeamId | 'all'
  types?: MatchEvent['type'][]
  fromTime?: number
  upToTime?: number
}

/**
 * Match Data Provider: single source of live/simulated match data for the
 * renderer, the backend and future real-time feeds. Workspace definitions never
 * freeze these values: components re-query the provider as the clock or
 * selections change.
 */
export interface MatchDataProvider {
  readonly id: string
  readonly data: MatchData
  getMatchClock(): MatchClockConfig
  getDuration(): number
  getFrame(time: number): MatchFrame
  getPlayerPosition(playerId: string, time: number): { x: number; y: number }
  getPossessionTeam(time: number): TeamId
  getPossessionPair(time: number): [number, number]
  getScore(time: number): [number, number]
  getEvents(): MatchEvent[]
  getEventsUpTo(time: number, filter?: EventFilter): MatchEvent[]
  getEventsFiltered(filter: EventFilter): MatchEvent[]
  getEvent(id: string): MatchEvent | undefined
  getNearestEvent(time: number, windowSec?: number): MatchEvent | null
  getPlayer(id: string): Player | undefined
  getPlayers(team?: TeamId): Player[]
  getPlayerMetrics(playerId: string, time: number, fromSeconds?: number): PlayerMetrics | null
  getStat(stat: StatKey, team: TeamId, time: number): number
  getPeriods(): { firstHalf: PeriodSummary; secondHalf: PeriodSummary }
  getFactSheet(time: number, scope?: AnalysisScope): MatchFactSheet
  getPlayerIds(): string[]
  getEventIds(): string[]
  getEvidenceMoment(id: string): EvidenceMoment | undefined
  getEvidenceMoments(kind?: EvidenceKind): EvidenceMoment[]
}

const STAT_INDEX: Record<Exclude<StatKey, 'possession'>, 'shots' | 'shotsOnTarget' | 'xg' | 'passes' | 'passAccuracy' | 'progressivePasses' | 'pressures' | 'duelsWon' | 'recoveries' | 'corners' | 'fouls' | 'saves' | 'bigChances' | 'distanceKm'> = {
  shots: 'shots',
  shotsOnTarget: 'shotsOnTarget',
  xg: 'xg',
  passes: 'passes',
  passAccuracy: 'passAccuracy',
  progressivePasses: 'progressivePasses',
  pressures: 'pressures',
  duelsWon: 'duelsWon',
  recoveries: 'recoveries',
  corners: 'corners',
  fouls: 'fouls',
  saves: 'saves',
  bigChances: 'bigChances',
  distanceKm: 'distanceKm',
}

export function createMatchDataProvider(data: MatchData, id = `match:${data.id}`): MatchDataProvider {
  const duration = data.durationSeconds
  const index = new Map(data.players.map((p) => [p.id, p]))
  const orderedEvents = [...data.events].sort((a, b) => eventTimeSeconds(a) - eventTimeSeconds(b))
  const eventsById = new Map(orderedEvents.map((e) => [e.id, e]))

  const filterEvents = (events: MatchEvent[], filter?: EventFilter) => {
    if (!filter) return events
    return events.filter((e) => {
      if (filter.team && filter.team !== 'all' && e.team !== filter.team) return false
      if (filter.types && filter.types.length > 0 && !filter.types.includes(e.type)) return false
      const t = eventTimeSeconds(e)
      if (filter.fromTime !== undefined && t < filter.fromTime) return false
      if (filter.upToTime !== undefined && t > filter.upToTime) return false
      return true
    })
  }

  const provider: MatchDataProvider = {
    id,
    data,
    getMatchClock: () => data.clock,
    getDuration: () => duration,
    getFrame: (time) => sampleMatchFrame(data, time),
    getPlayerPosition: (playerId, time) => samplePlayerPosition(data, playerId, time),
    getPossessionTeam: (time) => possessionTeamAt(data, time),
    getPossessionPair: (time) => possessionAtTime(data, time),
    getScore: (time) => scoreAtTime(data, time),
    getEvents: () => orderedEvents,
    getEventsUpTo: (time, filter) => filterEvents(eventsUpTo(orderedEvents, time), filter),
    getEventsFiltered: (filter) => filterEvents(orderedEvents, filter),
    getEvent: (eventId) => eventsById.get(eventId),
    getNearestEvent: (time, windowSec = 45) => nearestEvent(orderedEvents, time, windowSec),
    getPlayer: (playerId) => index.get(playerId) ?? getPlayerById(data, playerId),
    getPlayers: (team) => (team ? data.players.filter((p) => p.team === team) : data.players),
    getPlayerMetrics: (playerId, time, fromSeconds = 0) => {
      const p = index.get(playerId)
      if (!p) return null
      const from = Math.max(0, Math.min(time, Number.isFinite(fromSeconds) ? fromSeconds : 0))
      if (from <= 0) {
        return {
          playerId,
          distanceKm: playerDistanceKm(p, time),
          topSpeed: playerMaxSpeed(p),
          passAccuracy: playerPassAccuracy(p),
          sprints: playerSprints(p, time),
          passes: playerPasses(p, time),
          progressivePasses: playerProgressivePasses(p, time),
          duelsWon: playerDuelsWon(p, time),
          rating: playerRating(p, time),
        }
      }
      return {
        playerId,
        distanceKm: Math.max(0, Math.round((playerDistanceKm(p, time) - playerDistanceKm(p, from)) * 100) / 100),
        topSpeed: playerMaxSpeed(p),
        passAccuracy: playerPassAccuracy(p),
        sprints: Math.max(0, playerSprints(p, time) - playerSprints(p, from)),
        passes: Math.max(0, playerPasses(p, time) - playerPasses(p, from)),
        progressivePasses: Math.max(0, playerProgressivePasses(p, time) - playerProgressivePasses(p, from)),
        duelsWon: Math.max(0, playerDuelsWon(p, time) - playerDuelsWon(p, from)),
        rating: playerRating(p, time),
      }
    },
    getStat: (stat, team, time) => {
      const idx = team === 'home' ? 0 : 1
      if (stat === 'possession') return possessionAtTime(data, time)[idx]
      const key = STAT_INDEX[stat]
      if (stat === 'passAccuracy') return data.stats.passAccuracy[idx]
      if (stat === 'xg') return Math.round(data.stats.xg[idx] * Math.min(1, time / duration) * 100) / 100
      if (stat === 'distanceKm') {
        return Math.round((data.stats.distanceKm[idx] * Math.min(1, time / duration)) * 10) / 10
      }
      return statAtTime(data.stats[key][idx], time, duration)
    },
    getPeriods: () => periodComparison(data),
    getFactSheet: (time, scope) => buildFactSheet(data, time, scope),
    getPlayerIds: () => data.players.map((p) => p.id),
    getEventIds: () => data.events.map((e) => e.id),
    getEvidenceMoment: (id) => data.evidenceMoments.find((m) => m.id === id),
    getEvidenceMoments: (kind) => (kind ? data.evidenceMoments.filter((m) => m.kind === kind) : data.evidenceMoments),
  }
  return provider
}

const cache = new WeakMap<MatchData, MatchDataProvider>()

/** Returns the stable provider instance for a match dataset. */
export function getMatchDataProvider(data: MatchData): MatchDataProvider {
  let provider = cache.get(data)
  if (!provider) {
    provider = createMatchDataProvider(data)
    cache.set(data, provider)
  }
  return provider
}
