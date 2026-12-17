import type { MatchData, MatchEvent, Player, TeamId } from '../data/types'
import type { Locale } from './i18n'
import { resolveEvidenceMoment } from './evidence'
import { formatClock } from './match-state'
import { getMatchDataProvider } from './match/provider'
import { pitchDistanceMeters } from './pressing'
import type { InspectionInsight, InspectMomentRequest } from './inspection'

const ACTION_LABELS_ES: Record<string, string> = {
  Pass: 'Pase',
  Drive: 'Conducción',
  'High Pass': 'Pase alto',
  Cross: 'Centro',
  Header: 'Cabezazo',
  Out: 'Fuera',
  'Throw In': 'Saque de banda',
  Shot: 'Tiro',
  'Ball Player Block': 'Bloqueo',
  'Player Successful Tackle': 'Recuperación',
  'Free Kick': 'Falta',
  Goal: 'Gol',
}

const ACTION_LABELS_EN: Record<string, string> = {
  Pass: 'Pass',
  Drive: 'Drive',
  'High Pass': 'High pass',
  Cross: 'Cross',
  Header: 'Header',
  Out: 'Out',
  'Throw In': 'Throw-in',
  Shot: 'Shot',
  'Ball Player Block': 'Block',
  'Player Successful Tackle': 'Recovery',
  'Free Kick': 'Free kick',
  Goal: 'Goal',
}

function recordedLabel(locale: Locale, event: MatchEvent): string {
  const raw = event.bas?.label
  if (raw) {
    return locale === 'es' ? ACTION_LABELS_ES[raw] ?? raw : ACTION_LABELS_EN[raw] ?? raw
  }
  return event.title
}

function playerLabel(locale: Locale, player: Pick<Player, 'number' | 'name'>): string {
  const match = /^Player (\d+)$/.exec(player.name)
  const name = locale === 'es' && match ? `Jugador ${match[1]}` : player.name
  return `#${player.number} ${name}`
}

function zoneLabel(locale: Locale, x: number, y: number): string {
  const length = x < 34 ? (locale === 'es' ? 'tercio de salida' : 'build-up third') : x < 67 ? (locale === 'es' ? 'zona central' : 'middle zone') : (locale === 'es' ? 'tercio de ataque' : 'attacking third')
  const lane = y < 34 ? (locale === 'es' ? 'banda izquierda' : 'left lane') : y > 66 ? (locale === 'es' ? 'banda derecha' : 'right lane') : (locale === 'es' ? 'pasillo central' : 'central lane')
  return `${length}, ${lane}`
}

interface TeamShape {
  team: TeamId
  name: string
  short: string
  count: number
  meanX: number | null
  meanY: number | null
  ownHalfCount: number
  opponentHalfCount: number
  lengthM: number | null
  widthM: number | null
}

export interface InspectionInsightContext {
  locale: Locale
  clock: string
  timeSeconds: number
  momentKind: 'event' | 'snapshot'
  evidenceKind?: string
  event?: {
    id: string
    label: string
    team: TeamShortInfo
    playerName?: string
    gameTime?: string
    zone?: string
    title: string
  }
  possessionTeam: TeamShortInfo
  ball: { x: number; y: number; zone: string }
  home: TeamShape
  away: TeamShape
  nearestPlayer?: {
    name: string
    team: TeamShortInfo
    distanceM: number
  }
  involvedPlayer?: {
    name: string
    team: TeamShortInfo
    role: string
    distanceToBallM: number
    distanceRun6M: number
  }
  selectedPlayer?: {
    name: string
    team: TeamShortInfo
    role: string
    distanceToBallM: number
    distanceRun6M: number
  }
}

interface TeamShortInfo {
  id: TeamId
  name: string
  short: string
}

function buildTeamShape(data: MatchData, team: TeamId, positions: { x: number; y: number }[]): TeamShape {
  const total = positions.length
  const meanX = total > 0 ? positions.reduce((sum, p) => sum + p.x, 0) / total : null
  const meanY = total > 0 ? positions.reduce((sum, p) => sum + p.y, 0) / total : null
  const ownHalfCount = positions.filter((p) => (team === 'home' ? p.x < 50 : p.x > 50)).length
  let lengthM: number | null = null
  let widthM: number | null = null
  if (total >= 2) {
    const xs = positions.map((p) => p.x)
    const ys = positions.map((p) => p.y)
    lengthM = Math.round(((Math.max(...xs) - Math.min(...xs)) / 100) * 105 * 10) / 10
    widthM = Math.round(((Math.max(...ys) - Math.min(...ys)) / 100) * 68 * 10) / 10
  }
  return {
    team,
    name: data[team].name,
    short: data[team].short,
    count: total,
    meanX: meanX != null ? Math.round(meanX * 10) / 10 : null,
    meanY: meanY != null ? Math.round(meanY * 10) / 10 : null,
    ownHalfCount,
    opponentHalfCount: total - ownHalfCount,
    lengthM,
    widthM,
  }
}

export function buildInspectionInsightContext(
  data: MatchData,
  inspection: InspectMomentRequest,
  locale: Locale,
  selectedPlayerId?: string | null,
): InspectionInsightContext {
  const provider = getMatchDataProvider(data)
  const timeSeconds = Math.max(0, Math.min(data.durationSeconds, inspection.timeSeconds))
  const frame = provider.getFrame(timeSeconds)
  const evidenceMoment = inspection.evidenceId ? resolveEvidenceMoment(data, inspection.evidenceId) : null
  const event = inspection.eventId
    ? data.events.find((e) => e.id === inspection.eventId)
    : evidenceMoment?.eventId
      ? data.events.find((e) => e.id === evidenceMoment.eventId)
      : undefined

  const homePositions = data.players.filter((p) => p.team === 'home' && frame.players[p.id]).map((p) => frame.players[p.id])
  const awayPositions = data.players.filter((p) => p.team === 'away' && frame.players[p.id]).map((p) => frame.players[p.id])
  const home = buildTeamShape(data, 'home', homePositions)
  const away = buildTeamShape(data, 'away', awayPositions)

  const teamInfo = (team: TeamId): TeamShortInfo => ({ id: team, name: data[team].name, short: data[team].short })
  const playerById = new Map(data.players.map((p) => [p.id, p]))
  const distanceRun = (playerId: string) => pitchDistanceMeters(
    provider.getPlayerPosition(playerId, timeSeconds),
    provider.getPlayerPosition(playerId, Math.max(0, timeSeconds - 6)),
  )
  const animation = (player: Player) => ({
    name: playerLabel(locale, player),
    team: teamInfo(player.team),
    role: locale === 'es' ? player.role : player.role,
    distanceToBallM: Math.round(pitchDistanceMeters(frame.players[player.id] ?? { x: player.x, y: player.y }, frame.ball) * 10) / 10,
    distanceRun6M: Math.round(distanceRun(player.id) * 10) / 10,
  })

  let nearestPlayer: InspectionInsightContext['nearestPlayer']
  let nearestDistance = Infinity
  for (const player of data.players) {
    const pos = frame.players[player.id]
    if (!pos) continue
    const distanceM = pitchDistanceMeters(pos, frame.ball)
    if (distanceM < nearestDistance) {
      nearestDistance = distanceM
      nearestPlayer = { name: playerLabel(locale, player), team: teamInfo(player.team), distanceM: Math.round(distanceM * 10) / 10 }
    }
  }

  const involvedId = event?.playerId ?? inspection.playerIds?.find((id) => frame.players[id]) ?? null
  const involvedRaw = involvedId ? playerById.get(involvedId) : undefined
  const involvedPlayer = involvedRaw && frame.players[involvedRaw.id] ? animation(involvedRaw) : undefined
  const selectedRaw = selectedPlayerId ? playerById.get(selectedPlayerId) : undefined
  const selectedPlayer = selectedRaw && frame.players[selectedRaw.id] ? animation(selectedRaw) : undefined

  let eventContext: InspectionInsightContext['event']
  if (event) {
    const team = teamInfo(event.team)
    const player = event.playerId ? playerById.get(event.playerId) : undefined
    const location = event.actionLocation ?? (event.playerId && frame.players[event.playerId] ? frame.players[event.playerId] : undefined)
    eventContext = {
      id: event.id,
      label: recordedLabel(locale, event),
      team,
      ...(player ? { playerName: playerLabel(locale, player) } : {}),
      ...(event.bas?.gameTime ? { gameTime: event.bas.gameTime } : {}),
      ...(location ? { zone: zoneLabel(locale, location.x, location.y) } : {}),
      title: event.title,
    }
  }

  const possession = provider.getPossessionTeam(timeSeconds)
  const ball = {
    x: Math.round(frame.ball.x * 10) / 10,
    y: Math.round(frame.ball.y * 10) / 10,
    zone: zoneLabel(locale, frame.ball.x, frame.ball.y),
  }

  return {
    locale,
    clock: formatClock(timeSeconds),
    timeSeconds,
    momentKind: event ? 'event' : 'snapshot',
    ...(evidenceMoment ? { evidenceKind: evidenceMoment.kind } : {}),
    ...(eventContext ? { event: eventContext } : {}),
    possessionTeam: teamInfo(possession),
    ball,
    home,
    away,
    ...(nearestPlayer ? { nearestPlayer } : {}),
    ...(involvedPlayer ? { involvedPlayer } : {}),
    ...(selectedPlayer ? { selectedPlayer } : {}),
  }
}

/** Deterministic, data-grounded mock insights for the inspection drawer. */
export function buildMockInspectionInsights(data: MatchData, inspection: InspectMomentRequest, locale: Locale, selectedPlayerId?: string | null): InspectionInsight[] {
  const es = locale === 'es'
  const context = buildInspectionInsightContext(data, inspection, locale, selectedPlayerId)
  const insights: InspectionInsight[] = []
  const { event, home, away, possessionTeam, nearestPlayer, involvedPlayer, selectedPlayer } = context

  if (event) {
    const actor = event.playerName
    insights.push({
      id: 'action',
      title: es ? 'Lectura de la acción' : 'Action reading',
      detail: es
        ? `Acción registrada: ${event.label}${actor ? ` · ${actor}` : ''} (${event.team.short}) a las ${context.clock}${event.zone ? ` · ${event.zone}` : ''}.`
        : `Recorded action: ${event.label}${actor ? ` · ${actor}` : ''} (${event.team.short}) at ${context.clock}${event.zone ? ` · ${event.zone}` : ''}.`,
    })
    if (actor && involvedPlayer) {
      insights.push({
        id: 'protagonist',
        title: es ? 'Movimiento del protagonista' : 'Player movement',
        detail: es
          ? `${involvedPlayer.name} está a ${involvedPlayer.distanceToBallM.toFixed(1)} m del balón y ha recorrido ${involvedPlayer.distanceRun6M.toFixed(1)} m en los últimos 6 s.`
          : `${involvedPlayer.name} is ${involvedPlayer.distanceToBallM.toFixed(1)} m from the ball and has covered ${involvedPlayer.distanceRun6M.toFixed(1)} m in the last 6 s.`,
      })
    } else if (nearestPlayer) {
      insights.push({
        id: 'nearest',
        title: es ? 'Jugador más cerca del balón' : 'Closest player to the ball',
        detail: es
          ? `${nearestPlayer.name} (${nearestPlayer.team.short}) es el jugador más cercano al balón, a ${nearestPlayer.distanceM.toFixed(1)} m.`
          : `${nearestPlayer.name} (${nearestPlayer.team.short}) is the closest player to the ball, ${nearestPlayer.distanceM.toFixed(1)} m away.`,
      })
    }
    const teamShape = event.team.id === 'home' ? home : away
    insights.push({
      id: 'shape',
      title: es ? 'Estructura del equipo' : 'Team shape',
      detail: es
        ? `${teamShape.name} tiene ${teamShape.opponentHalfCount} ${teamShape.opponentHalfCount === 1 ? 'jugador' : 'jugadores'} en campo rival; su bloque ocupa ${teamShape.lengthM ?? '—'} m de largo y ${teamShape.widthM ?? '—'} m de ancho en este instante.`
        : `${teamShape.name} have ${teamShape.opponentHalfCount} ${teamShape.opponentHalfCount === 1 ? 'player' : 'players'} in the opponent half; their block spans ${teamShape.lengthM ?? '—'} m long and ${teamShape.widthM ?? '—'} m wide at this moment.`,
    })
  } else {
    const homeAdvance = home.meanX ?? 0
    const awayAdvance = away.meanX != null ? 100 - away.meanX : 0
    const moreAdvanced = homeAdvance > awayAdvance + 3 ? home : awayAdvance > homeAdvance + 3 ? away : null
    insights.push({
      id: 'shape',
      title: es ? 'Forma de los equipos' : 'Team shapes',
      detail: es
        ? `${home.name} se sitúa de media en el ${home.meanX ?? '—'}% del campo y ${away.name} en el ${away.meanX ?? '—'}%; ${moreAdvanced ? `${moreAdvanced.name} sostiene el bloque más adelantado en este instante.` : 'ambos bloques están equilibrados en este instante.'}`
        : `${home.name} average ${home.meanX ?? '—'}% of the pitch and ${away.name} average ${away.meanX ?? '—'}%; ${moreAdvanced ? `${moreAdvanced.name} hold the more advanced block at this moment.` : 'both blocks are balanced at this moment.'}`,
    })
    insights.push({
      id: 'block',
      title: es ? 'Bloque y amplitud' : 'Block depth and width',
      detail: es
        ? `${home.short} ocupa ${home.lengthM ?? '—'} m de largo y ${home.widthM ?? '—'} m de ancho; ${away.short}, ${away.lengthM ?? '—'} m de largo y ${away.widthM ?? '—'} m de ancho.`
        : `${home.short} span ${home.lengthM ?? '—'} m long and ${home.widthM ?? '—'} m wide; ${away.short} span ${away.lengthM ?? '—'} m long and ${away.widthM ?? '—'} m wide.`,
    })
    if (nearestPlayer) {
      insights.push({
        id: 'ball',
        title: es ? 'Foco en el balón' : 'Ball focus',
        detail: es
          ? `Con ${possessionTeam.name} en posesión, ${nearestPlayer.name} (${nearestPlayer.team.short}) es el jugador más cercano al balón, a ${nearestPlayer.distanceM.toFixed(1)} m, en el ${context.ball.zone}.`
          : `With ${possessionTeam.name} in possession, ${nearestPlayer.name} (${nearestPlayer.team.short}) is the closest player to the ball, ${nearestPlayer.distanceM.toFixed(1)} m away in the ${context.ball.zone}.`,
      })
    }
  }

  if (selectedPlayer && selectedPlayer.name !== involvedPlayer?.name && insights.length < 3) {
    insights.push({
      id: 'selected',
      title: es ? 'Jugador seleccionado' : 'Selected player',
      detail: es
        ? `${selectedPlayer.name} (${selectedPlayer.team.short}) se encuentra a ${selectedPlayer.distanceToBallM.toFixed(1)} m del balón y ha recorrido ${selectedPlayer.distanceRun6M.toFixed(1)} m en los últimos 6 s.`
        : `${selectedPlayer.name} (${selectedPlayer.team.short}) is ${selectedPlayer.distanceToBallM.toFixed(1)} m from the ball and has covered ${selectedPlayer.distanceRun6M.toFixed(1)} m in the last 6 s.`,
    })
  }

  return insights.slice(0, 3)
}

/** Compact JSON context supplied to the real OpenUI model for inspection insights. */
export function buildInsightModelMessages(context: InspectionInsightContext): { role: 'system' | 'user'; content: string }[] {
  const language = context.locale === 'es' ? 'Spanish (español)' : 'English'
  return [
    {
      role: 'system',
      content: [
        'You are TOUCHLINE, a football tactical assistant.',
        'Return ONLY a JSON object of the form {"insights":[{"title":"...","detail":"..."}]} with 2-3 concise insights about the inspected moment.',
        'Every insight must be grounded strictly in the supplied JSON facts: no invented events, names, metrics, pass recipients, ball trajectories, xG or PPDA.',
        'Write for football staff in plain football language; avoid technical data jargon such as BAS, actor, annotations, scope or coordinates.',
      ].join(' '),
    },
    {
      role: 'user',
      content: `RESPONSE LANGUAGE: ${language}\nINSPECTED MOMENT FACTS (JSON): ${JSON.stringify(context)}\nReturn the JSON object only.`,
    },
  ]
}
