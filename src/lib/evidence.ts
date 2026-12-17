import type { EvidenceMoment, MatchData, TeamId } from '../data/types'
import { eventTitle, type Locale } from './i18n'
import { eventTimeSeconds, formatClock } from './match-state'

const L = (locale: Locale, en: string, es: string) => (locale === 'es' ? es : en)

export interface EvidenceNarrative {
  title: string
  detail: string
}

/** English event descriptions (the raw dataset stores Spanish descriptions). */
const EVENT_DETAIL_EN: Record<string, string> = {
  e1: 'Low drive from inside the box, held by the goalkeeper.',
  e2: 'Cross turned behind for a corner by Rami.',
  e3: 'First-time finish after Novak’s cut-back following an overload out wide.',
  e4: 'Interception in midfield that starts Riverside’s transition.',
  e5: 'Header from a corner drifts wide of the far post.',
  e6: 'Late challenge on Yilmaz near the touchline.',
  e7: 'Northbridge push the full-backs high and force Riverside long.',
  e8: 'Quick switch of play finds Costa behind the left-back; low finish across goal.',
  e9: 'Hale makes way for a fresh midfielder to steady the midfield.',
  e10: 'Bianchi’s recovery launches a 4-v-3 break down the right.',
  e11: 'Powerful cross blocked by Sato.',
  e12: 'Finish at the far post after sustained pressure and a recycled cross.',
  e13: 'Reflex save to deny Mendez a second goal from close range.',
  e14: 'Tactical foul to stop a Riverside counter in midfield.',
  e15: 'Tight-angle strike from the left wing, held by Larsen.',
  e16: 'Bianchi anticipates in midfield and cuts out Riverside’s build-up.',
  e17: 'Moreau tries his luck from the edge of the box and sends it over.',
  e18: 'Solis stops Novak’s central run with a foul.',
  e19: 'Duarte’s cross is turned behind for a corner by Grant.',
  e20: 'Calder turns Costa’s cross-shot behind for a corner.',
  e21: 'Yilmaz’s shot from the corner of the box is blocked by Shaw.',
  e22: 'Hale wins the ball back in his own half and starts the move.',
  e23: 'Diallo shoots from inside the box and forces Calder into a save.',
  e24: 'Rami brings down Mendez on the edge of the box to stop the shot.',
  e25: 'Costa drives a quick transition down the left after Petrov’s recovery.',
  e26: 'Duarte’s cross is cleared behind by the defence.',
}

/** Resolves either a backend evidence moment (sp-… / pr-…) or a recorded event id (e…). */
export function resolveEvidenceMoment(data: MatchData, id: string): EvidenceMoment | null {
  const stored = data.evidenceMoments.find((m) => m.id === id)
  if (stored) return stored
  if (!/^e\d+$/.test(id)) return null
  const event = data.events.find((e) => e.id === id)
  if (!event) return null
  return {
    id: event.id,
    kind: 'event',
    timeSeconds: eventTimeSeconds(event),
    team: event.team,
    eventId: event.id,
    playerIds: event.playerId ? [event.playerId] : [],
    weight: 0,
  }
}

export function evidenceTimeSeconds(data: MatchData, id: string): number | null {
  const moment = resolveEvidenceMoment(data, id)
  return moment ? moment.timeSeconds : null
}

/** Localized, human-readable narrative for one evidence moment or recorded event. */
export function evidenceNarrative(moment: EvidenceMoment, data: MatchData, locale: Locale): EvidenceNarrative {
  if (moment.eventId) {
    const event = data.events.find((e) => e.id === moment.eventId)
    if (event) {
      if (event.bas) {
        const labelEs: Record<string, string> = {
          Pass: 'Pase', Drive: 'Conducción', 'High Pass': 'Pase alto', Cross: 'Centro', Header: 'Cabezazo',
          Out: 'Fuera', 'Throw In': 'Saque de banda', Shot: 'Tiro', 'Ball Player Block': 'Bloqueo',
          'Player Successful Tackle': 'Recuperación', 'Free Kick': 'Falta', Goal: 'Gol',
        }
        const labelEn: Record<string, string> = {
          Pass: 'Pass', Drive: 'Drive', 'High Pass': 'High pass', Cross: 'Cross', Header: 'Header',
          Out: 'Out', 'Throw In': 'Throw-in', Shot: 'Shot', 'Ball Player Block': 'Block',
          'Player Successful Tackle': 'Recovery', 'Free Kick': 'Free kick', Goal: 'Goal',
        }
        const label = locale === 'es' ? labelEs[event.bas.label] ?? event.bas.label : labelEn[event.bas.label] ?? event.bas.label
        const hasActor = Boolean(event.playerId || event.bas.rawPlayerId)
        const actor = hasActor
          ? locale === 'es' && /^Player (\d+)$/.test(event.playerName)
            ? `Jugador ${event.playerName.slice(7)}`
            : event.playerName
          : locale === 'es' ? 'Jugador sin identificar' : 'Unidentified player'
        return {
          title: label,
          detail: locale === 'es'
            ? `Registrada en ${event.bas.gameTime} · ${data[event.team].name} · ${actor}.`
            : `Recorded at ${event.bas.gameTime} · ${data[event.team].name} · ${actor}.`,
        }
      }
      const detail = locale === 'en' ? EVENT_DETAIL_EN[event.id] ?? event.description : event.description
      return { title: eventTitle(locale, event), detail }
    }
  }
  if (moment.kind === 'pressing') {
    return {
      title: L(locale, 'Pressing action', 'Acción de presión'),
      detail: L(locale, 'Recorded pressing action by Northbridge.', 'Acción de presión registrada por Northbridge.'),
    }
  }
  if (moment.kind === 'event') {
    return {
      title: L(locale, 'Recorded match event', 'Evento registrado del partido'),
      detail: L(locale, 'Recorded event in the match log.', 'Evento registrado en el parte del partido.'),
    }
  }
  if (moment.kind === 'spatial-occupation') {
    return {
      title: L(locale, 'Tracked player-position snapshot', 'Instantánea de posiciones registradas'),
      detail: L(
        locale,
        `Validated SoccerTrack v2 tracking snapshot at ${formatClock(moment.timeSeconds)} (sampled pitch-space positions of both teams), used as evidence for spatial occupation. It describes player positions, not possession.`,
        `Instantánea validada de tracking de SoccerTrack v2 en ${formatClock(moment.timeSeconds)} (posiciones muestreadas en el campo de ambos equipos), usada como evidencia de ocupación espacial. Describe posiciones de jugadores, no posesión.`,
      ),
    }
  }

  const variant = moment.variant ?? 0
  if (variant === 1) {
    return {
      title: L(locale, 'Park’s run drags Sato to his own goal', 'La carrera de Park arrastra a Sato hacia su portería'),
      detail: L(
        locale,
        'Park attacks the gap at speed while Sato backpedals toward the byline; Voss slides across and Bianchi is late to screen the channel.',
        'Park ataca el hueco a gran velocidad mientras Sato retrocede hacia la línea de fondo; Voss bascula y Bianchi llega tarde a proteger el carril.',
      ),
    }
  }
  if (variant === 2) {
    return {
      title: L(locale, 'Ball played into the space behind Sato', 'Balón filtrado a la espalda de Sato'),
      detail: L(
        locale,
        'Riverside move the ball into the space behind Sato; Park peels off towards the far post while Voss and Bianchi retreat.',
        'Riverside juega el balón al espacio a la espalda de Sato; Park se desmarca al segundo palo mientras Voss y Bianchi repliegan.',
      ),
    }
  }
  return {
    title: L(locale, 'Park attacks the gap behind Sato', 'Park ataca el hueco a la espalda de Sato'),
    detail: L(
      locale,
      'Riverside have the ball in the right channel and Park occupies the space behind Sato, with Voss covering across and Bianchi outside the lane.',
      'Riverside tiene el balón en el carril derecho y Park ocupa el espacio a la espalda de Sato; Voss cubre el centro y Bianchi queda fuera del carril.',
    ),
  }
}

export function evidencePlayerNames(moment: EvidenceMoment, data: MatchData): string[] {
  return moment.playerIds
    .map((id) => data.players.find((p) => p.id === id)?.name)
    .filter((name): name is string => Boolean(name))
}

export function teamShort(team: TeamId, data: MatchData): string {
  return data[team].short
}

/** All evidence ids (sp-…/pr-… moments and e… recorded events) cited in an OpenUI Lang program. */
export function citedEvidenceIds(source: string): string[] {
  return [...new Set(source.match(/\b(?:sp|pr)-\d+\b|\be\d+\b/g) ?? [])]
}

/** Text shown in Saved list for the match minute being investigated. */
export function workspaceMinuteLabel(source: string, data: MatchData): string | null {
  const moments = citedEvidenceIds(source)
    .map((id) => resolveEvidenceMoment(data, id))
    .filter((m): m is EvidenceMoment => Boolean(m))
  if (moments.length === 0) return null
  const space = moments.filter((m) => m.kind === 'space-behind-right-back')
  if (space.length > 0) {
    const anchor = [...space].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]
    return formatClock(anchor.timeSeconds)
  }
  const first = [...moments].sort((a, b) => a.timeSeconds - b.timeSeconds)[0]
  return formatClock(first.timeSeconds)
}

/**
 * When a defensive-space workspace opens, jump the shared clock to its strongest cited moment
 * so the pitch, the overlay and the evidence list all start on the frame being explained.
 */
export function workspaceAnchorTime(source: string, data: MatchData): number | null {
  const space = citedEvidenceIds(source)
    .map((id) => data.evidenceMoments.find((m) => m.id === id))
    .filter((m): m is EvidenceMoment => Boolean(m) && m!.kind === 'space-behind-right-back')
  if (space.length === 0) return null
  const anchor = [...space].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]
  return anchor.timeSeconds
}

export interface SelectedEvidenceFact {
  id: string
  kind: EvidenceMoment['kind']
  clock: string
  timeSeconds: number
  title: string
  detail: string
  eventId?: string
  eventTitle?: string
  players: string[]
}

/** Compact selected-evidence block appended to the fact sheet so the generator cites real moments only. */
export function selectedEvidenceFacts(data: MatchData, ids: string[], locale: Locale): SelectedEvidenceFact[] {
  return ids
    .map((id) => resolveEvidenceMoment(data, id))
    .filter((m): m is EvidenceMoment => Boolean(m))
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .map((m) => {
      const narrative = evidenceNarrative(m, data, locale)
      const event = m.eventId ? data.events.find((e) => e.id === m.eventId) : undefined
      return {
        id: m.id,
        kind: m.kind,
        clock: formatClock(m.timeSeconds),
        timeSeconds: m.timeSeconds,
        title: narrative.title,
        detail: narrative.detail,
        eventId: m.eventId,
        eventTitle: event ? eventTitle(locale, event) : undefined,
        players: evidencePlayerNames(m, data),
      }
    })
}
