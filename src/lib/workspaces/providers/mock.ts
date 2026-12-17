import type { EvidenceMoment, MatchData } from '../../../data/types'
import { matchData } from '../../../data/match'
import { formatClock, samplePlayerPosition } from '../../match-state'
import { pitchDistanceMeters, getPressingAnalytics, getPressingWindowAnalytics } from '../../pressing'
import { getMatchDataProvider } from '../../match/provider'
import { getShotSummary, shotZoneLabel, totalShotXg, type ShotZoneSummary } from '../../shots'
import { getMomentumAnalytics, getTerritoryControl, momentumBinLabel } from '../../momentum'
import { getTurnoverAnalytics } from '../../turnovers'
import { getRecordedBallActionsAnalytics, getSpatialOccupationAnalytics } from '../../soccertrack'
import {
  createWorkspaceDefinition,
  definitionSatisfiesContext,
  type ResolvedContext,
  type WorkspaceGenerationInput,
  type WorkspaceGenerationResult,
  type WorkspaceProvider,
} from '../contract'
import { validateOpenUILang } from '../parser'
import type { Locale } from '../../i18n'

const q = (value: string) => JSON.stringify(value)
const arr = (values: string[]) => `[${values.map(q).join(', ')}]`

const SPATIAL_QUESTION = {
  en: 'How did both teams occupy space across the pitch during the first half?',
  es: '¿Cómo ocuparon ambos equipos el espacio del campo durante la primera parte?',
}
const BALL_ACTION_QUESTION = {
  en: 'Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?',
  es: '¿Qué jugadores participaron en más acciones de balón registradas y cuándo se produjeron pases, conducciones, centros y tiros?',
}
const SPACE_QUESTION = {
  en: 'Why are we conceding space behind our defensive line?',
  es: '¿Por qué estamos concediendo espacio a la espalda de nuestra línea defensiva?',
}
const PRESSING_QUESTION = {
  en: 'How does our pressing intensity compare between both halves?',
  es: '¿Cómo se compara nuestra intensidad de presión entre ambas partes?',
}
const CHANCE_QUESTION = {
  en: 'Where are we creating our most dangerous chances?',
  es: '¿Dónde estamos creando nuestras ocasiones más peligrosas?',
}
const MOMENTUM_QUESTION = {
  en: 'Who is controlling territory?',
  es: '¿Quién está controlando el territorio?',
}
const TURNOVER_QUESTION = {
  en: 'Where are we losing possession?',
  es: '¿Dónde estamos perdiendo la posesión?',
}
const IMPACT_QUESTION = {
  en: 'Who is driving our midfield?',
  es: '¿Quién está liderando nuestro mediocampo?',
}

function selectedMoments(ids: string[], data: MatchData): EvidenceMoment[] {
  return ids
    .map((id) => data.evidenceMoments.find((m) => m.id === id))
    .filter((m): m is EvidenceMoment => Boolean(m))
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
}

function signed(value: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`
}

/* ------------------------------------------------------------------ */
/* Copy + compositions per verified intent                             */
/* ------------------------------------------------------------------ */

interface SpaceCopy {
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  pitchTitle: string
  overlayTitle: string
  playerTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function spaceCopy(input: WorkspaceGenerationInput, locale: Locale): SpaceCopy {
  const data = matchData
  const time = input.time
  const inWindow = !input.resolvedContext.scopeModifiers.includes('window:most-recent-evidence')
  const moments = selectedMoments(input.resolvedContext.relevantEvidenceIds, data)
  const anchor = [...moments].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0] ?? { timeSeconds: time, variant: 0, id: '', kind: 'space-behind-right-back', team: 'home', playerIds: [] } as EvidenceMoment
  const t = anchor.timeSeconds
  const park = samplePlayerPosition(data, 'a8', t)
  const sato = samplePlayerPosition(data, 'h2', t)
  const voss = samplePlayerPosition(data, 'h3', t)
  const bianchi = samplePlayerPosition(data, 'h6', t)
  const parkEarlier = samplePlayerPosition(data, 'a8', Math.max(0, t - 6))
  const parkRun = pitchDistanceMeters(park, parkEarlier)
  const behindMetres = Math.max(0, (sato.x - park.x) * 1.05)
  const vossGap = pitchDistanceMeters(voss, park)
  const bianchiGap = pitchDistanceMeters(bianchi, park)
  const clocks = moments.map((m) => formatClock(m.timeSeconds)).join(', ')
  const clock = formatClock(t)
  const n = moments.length

  if (locale === 'es') {
    const headline = 'Riverside está castigando el espacio a la espalda de Sato'
    const bodyParts = inWindow
      ? [
          `En los últimos 10 minutos Riverside ha atacado una y otra vez el carril derecho de Northbridge: ${n} ${n === 1 ? 'instantánea del tracking muestra' : 'instantáneas del tracking muestran'} a Y. Park ocupando el espacio a la espalda de J. Sato.`,
          `En el minuto ${clock}, Park está ${behindMetres.toFixed(1)} m por detrás de Sato hacia su portería tras recorrer ${parkRun.toFixed(0)} m en los últimos 6 s; R. Voss cubre a ${vossGap.toFixed(0)} m y T. Bianchi queda a ${bianchiGap.toFixed(0)} m, fuera del carril.`,
        ]
      : [
          `A este minuto no hay instantáneas dentro de la ventana estricta de 10 minutos, así que se muestran los últimos registros del mismo carril (${clocks}).`,
          `En el minuto ${clock}, Park está ${behindMetres.toFixed(1)} m por detrás de Sato hacia su portería; Voss cubre a ${vossGap.toFixed(0)} m y Bianchi queda a ${bianchiGap.toFixed(0)} m, fuera del carril.`,
        ]
    return {
      title: 'Espacio a la espalda del lateral derecho',
      subtitle: `Northbridge FC vs Riverside United · Sin posesión · ${clock}`,
      summary: [headline, bodyParts.join(' '), 'Diagnóstico', 'Ver pressing por partes'],
      followUp: PRESSING_QUESTION.es,
      pitchTitle: 'Espacio a la espalda de Sato',
      overlayTitle: 'Movimientos sin balón · últimos 6 s',
      playerTitle: 'Protagonistas de la acción',
      evidenceTitle: 'Evidencia en el carril derecho',
      evidenceNote: inWindow
        ? `${n} ${n === 1 ? 'instantánea dentro' : 'instantáneas dentro'} de los 10 minutos previos a ${formatClock(time)}.`
        : `Ventana estricta de 10 minutos vacía en ${formatClock(time)}; se muestran los registros anteriores más recientes.`,
    }
  }

  const headline = 'Riverside are punishing the space behind Sato'
  const bodyParts = inWindow
    ? [
        `For the last 10 minutes Riverside have kept going back to Northbridge’s right channel: ${n} tracking ${n === 1 ? 'snapshot shows' : 'snapshots show'} Y. Park occupying the space behind J. Sato.`,
        `At ${clock}, Park is ${behindMetres.toFixed(1)} m beyond Sato toward goal after covering ${parkRun.toFixed(0)} m in the last 6 s; R. Voss is ${vossGap.toFixed(0)} m away covering across and T. Bianchi is ${bianchiGap.toFixed(0)} m away, outside the lane.`,
      ]
    : [
        `No tracking snapshot falls inside the strict 10-minute window at this minute, so the most recent moments in the same channel are shown (${clocks}).`,
        `At ${clock}, Park is ${behindMetres.toFixed(1)} m beyond Sato toward goal; Voss is ${vossGap.toFixed(0)} m away covering across and Bianchi is ${bianchiGap.toFixed(0)} m away, outside the lane.`,
      ]
  return {
    title: 'Space behind the right-back',
    subtitle: `Northbridge FC vs Riverside United · Out of possession · ${clock}`,
    summary: [headline, bodyParts.join(' '), 'Diagnosis', 'See pressing by half'],
    followUp: PRESSING_QUESTION.en,
    pitchTitle: 'Space behind Sato',
    overlayTitle: 'Off-ball movement · last 6 s',
    playerTitle: 'Players in the action',
    evidenceTitle: 'Evidence in the right channel',
    evidenceNote: inWindow
      ? `${n} ${n === 1 ? 'snapshot' : 'snapshots'} inside the 10 minutes before ${formatClock(time)}.`
      : `Strict 10-minute window empty at ${formatClock(time)}; the most recent earlier snapshots are shown.`,
  }
}

interface PressingCopy {
  layout: 'comparison' | 'analysis'
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  heatTitle: string
  metricTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function pressingCopy(input: WorkspaceGenerationInput, locale: Locale): PressingCopy {
  const time = input.time
  const from = input.scope?.fromSeconds ?? 0
  const comparisons = input.resolvedContext.scopeModifiers.includes('comparison:first-vs-second-half')
  const clock = formatClock(time)
  const evidenceMoments = selectedMoments(input.resolvedContext.relevantEvidenceIds, matchData)

  if (!comparisons) {
    const range = `${formatClock(from)}–${formatClock(time)}`
    const win = getPressingWindowAnalytics(matchData, 'home', time, from)
    const actionCount = win.actions.length
    const recoveryCount = win.recoveries.length
    const hasSamples = win.samples > 0 && win.pressureRate != null
    const actionsTextEn = actionCount > 0
      ? `The event log records ${actionCount} pressure action${actionCount === 1 ? '' : 's'} in this scope.`
      : 'No pressure actions are recorded in this scope.'
    const recoveriesTextEn = recoveryCount > 0
      ? `Tracking records ${recoveryCount} recoveries in this scope.`
      : 'No recoveries are recorded in this scope.'
    const actionsTextEs = actionCount > 0
      ? `El registro de eventos recoge ${actionCount} ${actionCount === 1 ? 'acción de presión' : 'acciones de presión'} en este ámbito.`
      : 'No hay acciones de presión registradas en este ámbito.'
    const recoveriesTextEs = recoveryCount > 0
      ? `El tracking registra ${recoveryCount} recuperaciones en este ámbito.`
      : 'No hay recuperaciones registradas en este ámbito.'
    if (locale === 'es') {
      const headline = hasSamples
        ? `${range}: Northbridge presionó ${win.pressureRate!.toFixed(1)} veces por minuto`
        : `Sin muestras de presión validadas en ${range}`
      const body = hasSamples
        ? `Dentro de ${range}, el ${win.highPressShare}% de la posesión de Riverside fue en su propio campo y la defensa quedó a ${win.ballDistance?.toFixed(1) ?? '—'} m del balón de media en ${win.outOfPossessionMinutes} minutos sin posesión. ${actionsTextEs} ${recoveriesTextEs} Cambia entre Resumen, Acciones de presión y Recuperaciones en el panel principal; todos usan exactamente este ámbito.`
        : `El tracking a 5 Hz no tiene muestras validadas sin posesión de Northbridge dentro de ${range}. No se usa el partido completo como sustituto.`
      return {
        layout: 'analysis',
        title: 'Actividad de presión',
        subtitle: `${matchData.home.name} vs ${matchData.away.name} · Sin posesión · ${range}`,
        summary: [headline, body, 'Presión', 'Ver el espacio a la espalda del lateral derecho'],
        followUp: SPACE_QUESTION.es,
        heatTitle: `Presión en ${range}`,
        metricTitle: '',
        evidenceTitle: 'Acciones de presión y recuperación en el ámbito',
        evidenceNote: `${evidenceMoments.length} ${evidenceMoments.length === 1 ? 'evidencia seleccionada' : 'evidencias seleccionadas'} dentro de ${range}.`,
      }
    }
    const headline = hasSamples
      ? `${range}: Northbridge pressed at ${win.pressureRate!.toFixed(1)} spells per minute`
      : `No validated pressing samples in ${range}`
    const body = hasSamples
      ? `Inside ${range}, ${win.highPressShare}% of Riverside’s possession was played in their own half and the defence averaged ${win.ballDistance?.toFixed(1) ?? '—'} m from the ball across ${win.outOfPossessionMinutes} out-of-possession minutes. ${actionsTextEn} ${recoveriesTextEn} Switch between Overview, Pressure Actions and Recoveries in the primary pitch panel; every mode uses exactly this scope.`
      : `The 5 Hz tracking feed has no validated out-of-possession samples for Northbridge inside ${range}. No full-match data is substituted.`
    return {
      layout: 'analysis',
      title: 'Pressing activity',
      subtitle: `${matchData.home.name} vs ${matchData.away.name} · Out of possession · ${range}`,
      summary: [headline, body, 'Pressing', 'See the space behind our right-back'],
      followUp: SPACE_QUESTION.en,
      heatTitle: `Pressing inside ${range}`,
      metricTitle: '',
      evidenceTitle: 'Pressing and recovery evidence in scope',
      evidenceNote: `${evidenceMoments.length} selected evidence ${evidenceMoments.length === 1 ? 'moment' : 'moments'} inside ${range}.`,
    }
  }

  const analytics = getPressingAnalytics(matchData, 'home', time, from)
  const f = analytics.firstHalf
  const s = analytics.secondHalf
  const secondStarted = s.minutes > 0 && s.samples > 0
  const firstEvidence = evidenceMoments.filter((m) => m.timeSeconds < 45 * 60).length
  const secondEvidence = evidenceMoments.length - firstEvidence
  const evidenceNoteEs = secondEvidence === 0
    ? 'Solo hay acciones de presión de la primera parte disponibles en este minuto.'
    : `Registradas ${evidenceMoments.length} acciones de presión hasta este minuto (${firstEvidence} en la primera parte, ${secondEvidence} en la segunda).`
  const evidenceNoteEn = secondEvidence === 0
    ? 'Only first-half pressing actions are available at this minute.'
    : `${evidenceMoments.length} recorded pressing actions up to this minute (${firstEvidence} in the first half, ${secondEvidence} in the second).`

  if (locale === 'es') {
    const headline = !secondStarted ? 'Primera parte: la presión alta sostiene al equipo' : 'Misma frecuencia de presión, pero más lejos del área rival tras el descanso'
    const body = !secondStarted
      ? `En el minuto ${clock} la segunda parte aún no ha comenzado. En la primera parte Northbridge registra ${f.pressureRate?.toFixed(1) ?? '—'} presiones por minuto y un ${f.highPressShare ?? '—'}% de presión en campo rival; pregunta por un periodo posterior para comparar ambas partes.`
      : `Northbridge presionó con una frecuencia casi idéntica antes y después del descanso (${f.pressureRate?.toFixed(1) ?? '—'} vs ${s.pressureRate?.toFixed(1) ?? '—'} presiones por minuto), pero lo hizo más arriba en la primera parte: el ${f.highPressShare ?? '—'}% de la posesión de Riverside fue en su propio campo antes del descanso, frente al ${s.highPressShare ?? '—'}% después. La distancia media al balón pasó de ${f.ballDistance?.toFixed(1) ?? '—'} m a ${s.ballDistance?.toFixed(1) ?? '—'} m.`
    return {
      layout: 'comparison',
      title: 'Intensidad de presión por partes',
      subtitle: `Northbridge FC vs Riverside United · Sin posesión · ${clock}`,
      summary: [headline, body, 'Comparativa', 'Ver espacio a la espalda del lateral'],
      followUp: SPACE_QUESTION.es,
      heatTitle: 'Mapas de presión: primera y segunda parte',
      metricTitle: 'Rendimiento de presión por parte',
      evidenceTitle: 'Acciones de presión y recuperación',
      evidenceNote: evidenceNoteEs,
    }
  }

  const headline = !secondStarted
    ? 'First half: Northbridge’s high press is holding'
    : 'Same pressing frequency, but a deeper press after half-time'
  const body = !secondStarted
    ? `At ${clock} the second half has not started. In the first half Northbridge record ${f.pressureRate?.toFixed(1) ?? '—'} pressure spells per minute and ${f.highPressShare ?? '—'}% high press; ask about a later period to compare both halves.`
    : `Northbridge pressed at almost the same frequency before and after half-time (${f.pressureRate?.toFixed(1) ?? '—'} vs ${s.pressureRate?.toFixed(1) ?? '—'} pressure spells per minute), but did it higher up in the first half: ${f.highPressShare ?? '—'}% of Riverside’s possession was in their own half before the break, compared with ${s.highPressShare ?? '—'}% after it. Average distance to the ball moved from ${f.ballDistance?.toFixed(1) ?? '—'} m to ${s.ballDistance?.toFixed(1) ?? '—'} m.`
  return {
    layout: 'comparison',
    title: 'Pressing intensity by half',
    subtitle: `Northbridge FC vs Riverside United · Out of possession · ${clock}`,
    summary: [headline, body, 'Comparison', 'See the space behind our right-back'],
    followUp: SPACE_QUESTION.en,
    heatTitle: 'Pressing heatmaps: first half vs second half',
    metricTitle: 'Pressing output by half',
    evidenceTitle: 'Pressing and recovery moments',
    evidenceNote: evidenceNoteEn,
  }
}

interface ChanceCopy {
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  shotTitle: string
  zonesTitle: string
  playerTitle: string
  playerIds: string[]
  xgTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1)
}

function zoneParts(zone: ShotZoneSummary, locale: Locale): string {
  const parts: string[] = []
  const push = (count: number, singular: string, plural: string) => {
    if (count > 0) parts.push(`${count} ${count === 1 ? singular : plural}`)
  }
  const goalWord = locale === 'es' ? 'gol' : 'goal'
  push(zone.goals, goalWord, locale === 'es' ? 'goles' : 'goals')
  push(zone.saved, locale === 'es' ? 'parado' : 'saved', locale === 'es' ? 'parados' : 'saved')
  push(zone.blocked, locale === 'es' ? 'bloqueado' : 'blocked', locale === 'es' ? 'bloqueados' : 'blocked')
  push(zone.offTarget, locale === 'es' ? 'fuera' : 'off target', locale === 'es' ? 'fuera' : 'off target')
  return parts.join(' · ')
}

function otherZonesText(zones: ShotZoneSummary[], topId: string, locale: Locale): string {
  return zones
    .filter((z) => z.id !== topId && z.total > 0)
    .map((z) => {
      const label = shotZoneLabel(z.id, locale)
      const parts = zoneParts(z, locale)
      return locale === 'es' ? `${parts} desde ${lowerFirst(label)}` : `${parts} from ${lowerFirst(label)}`
    })
    .join(locale === 'es' ? '; ' : '; ')
}

function chanceCopy(input: WorkspaceGenerationInput, locale: Locale): ChanceCopy {
  const time = input.time
  const from = input.scope?.fromSeconds ?? 0
  const clock = formatClock(time)
  const summary = getShotSummary(matchData, 'home', time, from)
  const top = summary.topZone
  const playerIds = input.resolvedContext.relevantPlayerIds.length > 0
    ? input.resolvedContext.relevantPlayerIds
    : [...new Set(summary.shots.map((s) => s.event.playerId).filter((id): id is string => Boolean(id)))].slice(0, 3)
  const others = otherZonesText(summary.zones, top.id, locale)
  const topLabel = shotZoneLabel(top.id, locale)
  const topLabelLower = lowerFirst(topLabel)
  const totalXg = totalShotXg(summary.shots, 'home')

  if (locale === 'es') {
    const headline = top.id === 'central'
      ? 'El peligro de Northbridge llega por la zona central del área'
      : `${topLabel} es la zona desde la que Northbridge genera más tiros`
    const body = `Hasta el minuto ${clock} Northbridge registra ${summary.total} ${summary.total === 1 ? 'tiro' : 'tiros'}: ${summary.goals} ${summary.goals === 1 ? 'gol' : 'goles'} de ${summary.onTarget} a puerta (${summary.conversion}% de acierto). ${top.total} de ${summary.total} salen desde ${topLabelLower} (${zoneParts(top, locale)})${others ? `; el resto: ${others}` : ''}. La distribución de xG por distancia suma ${totalXg.toFixed(2)} xG entre los tiros registrados.`
    return {
      title: 'Creación de ocasiones',
      subtitle: `Northbridge FC vs Riverside United · En posesión · ${clock}`,
      summary: [headline, body, 'Perfil de ocasiones', '¿Quién está liderando el mediocampo?'],
      followUp: IMPACT_QUESTION.es,
      shotTitle: 'Tiros y resultados',
      zonesTitle: 'Tiros por zona',
      playerTitle: 'Líderes de tiro',
      playerIds,
      xgTitle: 'Distribución de xG por tiro',
      evidenceTitle: 'Eventos de tiro registrados',
      evidenceNote: `Todos los eventos de tiro de Northbridge registrados hasta el minuto ${clock}.`,
    }
  }

  const headline = top.id === 'central'
    ? 'Northbridge’s danger is coming through the central box'
    : `${topLabel} is where Northbridge are producing most of their shots`
  const body = `Up to ${clock} Northbridge have recorded ${summary.total} shot ${summary.total === 1 ? 'event' : 'events'}: ${summary.goals} ${summary.goals === 1 ? 'goal' : 'goals'} from ${summary.onTarget} on target (${summary.conversion}% conversion). ${top.total} of the ${summary.total} come from the ${topLabelLower} (${zoneParts(top, locale)})${others ? `; the rest: ${others}` : ''}. The distance-based xG distribution totals ${totalXg.toFixed(2)} xG across those recorded shots.`
  return {
    title: 'Chance creation',
    subtitle: `Northbridge FC vs Riverside United · In possession · ${clock}`,
    summary: [headline, body, 'Chance profile', 'Who is driving our midfield?'],
    followUp: IMPACT_QUESTION.en,
    shotTitle: 'Shots and outcomes',
    zonesTitle: 'Shots by zone',
    playerTitle: 'Shot leaders',
    playerIds,
    xgTitle: 'xG distribution by shot',
    evidenceTitle: 'Recorded shot events',
    evidenceNote: `All recorded Northbridge shot events up to ${clock}.`,
  }
}

interface MomentumCopy {
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  territoryTitle: string
  chartTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function momentumCopy(input: WorkspaceGenerationInput, locale: Locale): MomentumCopy {
  const time = input.time
  const from = input.scope?.fromSeconds ?? 0
  const clock = formatClock(time)
  const analytics = getMomentumAnalytics(matchData, time, from)
  const territory = getTerritoryControl(matchData, time, from)
  const home = analytics.strongestHome
  const away = analytics.strongestAway
  const n = analytics.bins.length
  const homeBlock = home ? momentumBinLabel(home) : '—'
  const awayBlock = away ? momentumBinLabel(away) : '—'

  if (locale === 'es') {
    const headline = analytics.average > 0.02
      ? 'Northbridge domina ligeramente el territorio y su mejor tramo llega pronto'
      : analytics.average < -0.02
        ? 'Riverside domina el territorio y tiene los mejores tramos'
        : 'El territorio está muy igualado y el mejor tramo de Northbridge es ' + homeBlock
    const body = `En ${n} bloques de cinco minutos hasta el minuto ${clock}, Northbridge domina ${analytics.homeAhead} con un momento medio de ${signed(analytics.average)}. Su mejor tramo es ${homeBlock} (${signed(home?.value ?? 0)}, ${home?.homePossession ?? 0}% de posesión para Northbridge); el mejor de Riverside es ${awayBlock} (${signed(away?.value ?? 0)}, ${100 - (away?.homePossession ?? 50)}% de posesión para Riverside). El mapa de control territorial muestra un ${territory.overallHomeShare}% de control de Northbridge sobre el tiempo con balón registrado.`
    return {
      title: 'Momento territorial',
      subtitle: `Northbridge FC vs Riverside United · Resumen · ${clock}`,
      summary: [headline, body, 'Momento', '¿Dónde estamos creando nuestras ocasiones más peligrosas?'],
      followUp: CHANCE_QUESTION.es,
      territoryTitle: 'Mapa de control territorial',
      chartTitle: 'Momento territorial, bloques de 5 minutos',
      evidenceTitle: 'Goles y momentos clave',
      evidenceNote: `Eventos clave registrados hasta el minuto ${clock}.`,
    }
  }

  const headline = analytics.average > 0.02
    ? 'Northbridge hold a slight territory edge and peak early'
    : analytics.average < -0.02
      ? 'Riverside hold the stronger territory and the best spells'
      : `Territory is finely balanced, with Northbridge’s best spell at ${homeBlock}`
  const body = `Across ${n} five-minute blocks up to ${clock}, Northbridge are ahead in ${analytics.homeAhead} of ${n} blocks (average momentum ${signed(analytics.average)}). Their best spell is ${homeBlock} (${signed(home?.value ?? 0)}, ${home?.homePossession ?? 0}% Northbridge possession); Riverside’s strongest spell is ${awayBlock} (${signed(away?.value ?? 0)}, ${100 - (away?.homePossession ?? 50)}% Riverside possession). The territorial control map shows Northbridge with ${territory.overallHomeShare}% of tracked on-ball control.`
  return {
    title: 'Territory momentum',
    subtitle: `Northbridge FC vs Riverside United · Overview · ${clock}`,
    summary: [headline, body, 'Momentum', 'Where are we creating our most dangerous chances?'],
    followUp: CHANCE_QUESTION.en,
    territoryTitle: 'Territorial control map',
    chartTitle: 'Territory momentum, 5-minute blocks',
    evidenceTitle: 'Goals and key swings',
    evidenceNote: `Key recorded events up to ${clock}.`,
  }
}

interface TurnoverCopy {
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  mapTitle: string
  playerTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function turnoverCopy(input: WorkspaceGenerationInput, locale: Locale): TurnoverCopy {
  const time = input.time
  const from = input.scope?.fromSeconds ?? 0
  const clock = formatClock(time)
  const analytics = getTurnoverAnalytics(matchData, 'home', time, from)
  const thirdEn = ['defensive third', 'middle third', 'attacking third']
  const thirdEs = ['tercio defensivo', 'tercio medio', 'tercio ofensivo']
  const lostTop = analytics.lost.topThird
  const wonTop = analytics.won.topThird

  if (locale === 'es') {
    const headline = `Northbridge pierde el balón sobre todo en el ${thirdEs[lostTop]}`
    const body = `El ${analytics.lost.thirdShares[lostTop]}% de las pérdidas de posesión registradas de Northbridge se producen en el ${thirdEs[lostTop]}, mientras que el ${analytics.won.thirdShares[wonTop]}% de sus recuperaciones llegan en el ${thirdEs[wonTop]}. El mapa muestra las zonas con más cambios; haz clic en cualquier celda para saltar a un cambio registrado.`
    return {
      title: 'Pérdidas y transiciones',
      subtitle: `Northbridge FC vs Riverside United · Transiciones · ${clock}`,
      summary: [headline, body, 'Pérdidas', '¿Dónde generamos nuestras ocasiones más peligrosas?'],
      followUp: CHANCE_QUESTION.es,
      mapTitle: 'Dónde cambia la posesión',
      playerTitle: 'Mediocampo central',
      evidenceTitle: 'Eventos de recuperación y transición',
      evidenceNote: `Eventos de recuperación y transición registrados hasta el minuto ${clock}.`,
    }
  }

  const headline = `Northbridge lose the ball most often in the ${thirdEn[lostTop]}`
  const body = `${analytics.lost.thirdShares[lostTop]}% of Northbridge’s recorded lost possessions happen in the ${thirdEn[lostTop]}, while ${analytics.won.thirdShares[wonTop]}% of their recoveries come in the ${thirdEn[wonTop]}. The grid shows the busiest zones; click any cell to jump to a recorded possession change.`
  return {
    title: 'Turnovers and transitions',
    subtitle: `Northbridge FC vs Riverside United · Transitions · ${clock}`,
    summary: [headline, body, 'Turnovers', 'Where are we creating our most dangerous chances?'],
    followUp: CHANCE_QUESTION.en,
    mapTitle: 'Where possession changes',
    playerTitle: 'Central midfield',
    evidenceTitle: 'Recovery and transition events',
    evidenceNote: `Recorded recovery and transition events up to ${clock}.`,
  }
}

type ImpactMetricId = 'rating' | 'passes' | 'progressivePasses' | 'duelsWon' | 'distanceKm'

const IMPACT_LABELS: Record<ImpactMetricId, { en: string; es: string; format: (v: number) => string }> = {
  rating: { en: 'rating', es: 'valoración', format: (v) => v.toFixed(1) },
  passes: { en: 'passes', es: 'pases', format: (v) => String(Math.round(v)) },
  progressivePasses: { en: 'progressive passes', es: 'pases progresivos', format: (v) => String(Math.round(v)) },
  duelsWon: { en: 'duels won', es: 'duelos ganados', format: (v) => String(Math.round(v)) },
  distanceKm: { en: 'distance covered', es: 'distancia recorrida', format: (v) => `${v.toFixed(1)} km` },
}

interface ImpactCopy {
  title: string
  subtitle: string
  summary: string[]
  followUp: string
  metric: ImpactMetricId
  passTitle: string
  metricTitle: string
  playerTitle: string
  evidenceTitle: string
  evidenceNote: string
}

function playerImpactCopy(input: WorkspaceGenerationInput, locale: Locale): ImpactCopy {
  const time = input.time
  const from = input.scope?.fromSeconds ?? 0
  const clock = formatClock(time)
  const provider = getMatchDataProvider(matchData)
  const players = input.resolvedContext.relevantPlayerIds.filter((id) => provider.getPlayer(id))
  const question = input.question.toLowerCase()
  const metric: ImpactMetricId = /duel|duelo/.test(question)
    ? 'duelsWon'
    : /distance|distancia|running|fisico|physical|km/.test(question)
      ? 'distanceKm'
      : /pass|pase|progressive|progres|midfield|mediocampo|driving|liderando|control/.test(question)
        ? 'progressivePasses'
        : 'rating'
  const rows = players
    .map((id) => {
      const player = provider.getPlayer(id)!
      const stats = provider.getPlayerMetrics(id, time, from)
      return stats ? { player, value: stats[metric] } : null
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name))
  const top = rows[0]
  const rest = rows.slice(1)
  const label = IMPACT_LABELS[metric]
  const restItems = rest.map((r) => `${r.player.name} (${label.format(r.value)})`)
  const andWord = locale === 'es' ? 'y' : 'and'
  const valuesText = restItems.length === 0
    ? ''
    : restItems.length === 1
      ? restItems[0]
      : `${restItems.slice(0, -1).join(', ')} ${andWord} ${restItems[restItems.length - 1]}`
  const evidenceEvents = input.resolvedContext.relevantEventIds
  const hasDirectEvent = matchData.events.some((e) => evidenceEvents.includes(e.id) && e.playerId && players.includes(e.playerId))
  const evidenceNote = locale === 'es'
    ? hasDirectEvent
      ? `Eventos registrados de los jugadores comparados hasta el minuto ${clock}.`
      : `Eventos registrados del equipo hasta el minuto ${clock}.`
    : hasDirectEvent
      ? `Recorded events involving the compared players up to ${clock}.`
      : `Recorded team events up to ${clock}.`

  if (locale === 'es') {
    const headline = top ? `${top.player.name} lidera el grupo en ${label.es}` : 'Comparación de impacto de jugadores'
    const body = top
      ? `Hasta el minuto ${clock}, ${top.player.name} lidera este grupo con ${label.format(top.value)} ${label.es}${valuesText ? `, por delante de ${valuesText}` : ''}. El ranking compara ${rows.length} ${rows.length === 1 ? 'jugador' : 'jugadores'} con las métricas del minuto de la investigación.`
      : 'No hay métricas suficientes para estos jugadores en este minuto.'
    return {
      title: 'Impacto de jugadores',
      subtitle: `Northbridge FC vs Riverside United · Foco en jugador · ${clock}`,
      summary: [headline, body, 'Impacto', '¿Dónde estamos perdiendo la posesión?'],
      followUp: TURNOVER_QUESTION.es,
      metric,
      passTitle: 'Red de pases',
      metricTitle: 'Ranking de impacto',
      playerTitle: 'Jugadores comparados',
      evidenceTitle: 'Acciones registradas de estos jugadores',
      evidenceNote,
    }
  }

  const headline = top ? `${top.player.name} leads the group on ${label.en}` : 'Player impact comparison'
  const body = top
    ? `Up to ${clock}, ${top.player.name} leads this group with ${label.format(top.value)} ${label.en}${valuesText ? `, ahead of ${valuesText}` : ''}. The ranking compares ${rows.length} ${rows.length === 1 ? 'player' : 'players'} on metrics at this investigation’s match clock.`
    : 'There are not enough metrics for these players at this minute.'
  return {
    title: 'Player impact',
    subtitle: `Northbridge FC vs Riverside United · Player focus · ${clock}`,
    summary: [headline, body, 'Player impact', 'Where are we losing possession?'],
    followUp: TURNOVER_QUESTION.en,
    metric,
    passTitle: 'Pass network',
    metricTitle: 'Player impact ranking',
    playerTitle: 'Players compared',
    evidenceTitle: 'Recorded actions involving these players',
    evidenceNote,
  }
}

function spatialOccupationCopy(input: WorkspaceGenerationInput, locale: Locale) {
  const data = matchData
  const from = input.scope?.fromSeconds ?? 0
  const to = input.scope?.toSeconds ?? input.time
  const range = `${formatClock(from)}–${formatClock(to)}`
  const a = getSpatialOccupationAnalytics(data, from, to)
  const hasSamples = a.frameCount > 0 && a.home.samples > 0 && a.away.samples > 0
  const homeHas = a.home.samples > 0
  const awayHas = a.away.samples > 0
  const fmt = (v: number | null, unit = '') => (v == null ? '—' : `${v.toFixed(1)}${unit}`)
  const homeTextEn = homeHas
    ? `${data.home.name} averaged ${fmt(a.home.meanX, '%')} along the pitch length (average span ${fmt(a.home.lengthM, ' m')} long × ${fmt(a.home.widthM, ' m')} wide)`
    : `No validated tracked samples were available for ${data.home.name}`
  const awayTextEn = awayHas
    ? `${data.away.name} averaged ${fmt(a.away.meanX, '%')} along the pitch length (average span ${fmt(a.away.lengthM, ' m')} long × ${fmt(a.away.widthM, ' m')} wide)`
    : `No validated tracked samples were available for ${data.away.name}`
  const homeTextEs = homeHas
    ? `${data.home.name} promedió ${fmt(a.home.meanX, '%')} a lo largo del campo (span medio ${fmt(a.home.lengthM, ' m')} de largo × ${fmt(a.home.widthM, ' m')} de ancho)`
    : `No hubo muestras validadas de ${data.home.name}`
  const awayTextEs = awayHas
    ? `${data.away.name} promedió ${fmt(a.away.meanX, '%')} a lo largo del campo (span medio ${fmt(a.away.lengthM, ' m')} de largo × ${fmt(a.away.widthM, ' m')} de ancho)`
    : `No hubo muestras validadas de ${data.away.name}`
  const evidenceNoteEn = `${input.resolvedContext.relevantEvidenceIds.length} validated tracking ${input.resolvedContext.relevantEvidenceIds.length === 1 ? 'snapshot' : 'snapshots'} inside ${range}. The maps show shares of tracked player-position samples per zone, not possession.`
  const evidenceNoteEs = `${input.resolvedContext.relevantEvidenceIds.length} ${input.resolvedContext.relevantEvidenceIds.length === 1 ? 'instantánea validada' : 'instantáneas validadas'} de tracking dentro de ${range}. Los mapas muestran porcentajes de muestras de posición de jugadores por zona, no posesión.`
  if (locale === 'es') {
    const headline = hasSamples ? 'Ambos equipos registran ocupaciones espaciales distintas en la primera parte' : 'Sin muestras de tracking validadas en este ámbito'
    const body = hasSamples
      ? `En ${range}, sobre ${a.frameCount.toLocaleString()} frames de tracking muestreados (${a.home.samples.toLocaleString()} muestras de jugadores locales y ${a.away.samples.toLocaleString()} visitantes), ${homeTextEs}; ${awayTextEs}. Las zonas coloreadas representan el porcentaje de muestras de posición de jugadores de cada equipo, no posesión.`
      : `El tracking de SoccerTrack v2 a 5 Hz no tiene muestras validadas de ambos equipos dentro de ${range}. No se sustituyen datos de otro periodo.`
    return {
      title: 'Ocupación espacial · primera parte',
      subtitle: `${data.home.name} vs ${data.away.name} · ${range} · Tracking SoccerTrack v2`,
      headline, body,
      summary: [headline, body, 'Ocupación espacial', 'Ver acciones de balón registradas'],
      eyebrow: 'Ocupación espacial',
      followUpLabel: 'Ver acciones de balón registradas',
      followUp: BALL_ACTION_QUESTION.es,
      pitchTitle: 'Posiciones registradas en el corte del ámbito',
      mapTitle: 'Porcentaje de muestras de posición de jugadores por zona',
      overTimeTitle: 'Posición media registrada a lo largo del campo · bloques de 5 minutos',
      evidenceTitle: 'Evidencia de tracking en el ámbito',
      evidenceNote: evidenceNoteEs,
    }
  }
  const headline = hasSamples ? 'Both teams record distinct spatial occupation across the pitch in the first half' : 'No validated tracking samples in this scope'
  const body = hasSamples
    ? `Inside ${range}, across ${a.frameCount.toLocaleString()} sampled tracking frames (${a.home.samples.toLocaleString()} home player-position samples and ${a.away.samples.toLocaleString()} away samples), ${homeTextEn}; ${awayTextEn}. The coloured zones show the share of each team’s tracked player-position samples per zone and are not possession.`
    : `The SoccerTrack v2 5 Hz tracking replay has no validated samples for both teams inside ${range}. No data from another period is substituted.`
  return {
    title: 'Spatial occupation · first half',
    subtitle: `${data.home.name} vs ${data.away.name} · ${range} · SoccerTrack v2 tracking`,
    headline, body,
    summary: [headline, body, 'Spatial occupation', 'See recorded ball actions'],
    eyebrow: 'Spatial occupation',
    followUpLabel: 'See recorded ball actions',
    followUp: BALL_ACTION_QUESTION.en,
    pitchTitle: 'Recorded tracked positions at the scope cutoff',
    mapTitle: 'Share of tracked player-position samples by pitch zone',
    overTimeTitle: 'Average tracked position along pitch length · 5-minute blocks',
    evidenceTitle: 'Tracking evidence in scope',
    evidenceNote: evidenceNoteEn,
  }
}

function recordedBallActionsCopy(input: WorkspaceGenerationInput, locale: Locale) {
  const data = matchData
  const from = input.scope?.fromSeconds ?? 0
  const to = input.scope?.toSeconds ?? input.time
  const range = `${formatClock(from)}–${formatClock(to)}`
  const a = getRecordedBallActionsAnalytics(data, from, to)
  const top = a.players[0]
  const topThree = a.players.slice(0, 3)
  const topText = topThree
    .map((p) => `${p.number != null ? `#${p.number}` : p.label}${p.team ? ` (${data[p.team].short})` : ''}: ${p.count}`)
    .join(' · ')
  const hasActions = a.total > 0
  const topName = top
    ? top.number != null
      ? `#${top.number}${top.team ? ` (${data[top.team].short})` : ''}`
      : top.label
    : null
  const countsEn = `${a.keyCounts.pass} passes, ${a.keyCounts.drive} drives, ${a.keyCounts.cross} crosses and ${a.keyCounts.shot} shots`
  const countsEs = `${a.keyCounts.pass} pases, ${a.keyCounts.drive} conducciones, ${a.keyCounts.cross} centros y ${a.keyCounts.shot} tiros`
  const evidenceNoteEn = `${input.resolvedContext.relevantEvidenceIds.length} recorded ${input.resolvedContext.relevantEvidenceIds.length === 1 ? 'action' : 'actions'} cited inside ${range} with original timestamps. No ball positions, pass recipients, pass networks, xG or PPDA are inferred.`
  const evidenceNoteEs = `${input.resolvedContext.relevantEvidenceIds.length} ${input.resolvedContext.relevantEvidenceIds.length === 1 ? 'acción registrada' : 'acciones registradas'} citadas dentro de ${range} con sus tiempos originales. No se infieren posiciones de balón, receptores de pase, redes de pase, xG ni PPDA.`
  if (locale === 'es') {
    const headline = hasActions && topName ? `${topName} lidera las acciones de balón registradas (${top?.count})` : 'Sin acciones de balón registradas en este periodo'
    const body = hasActions
      ? `En ${range} hay ${a.total.toLocaleString()} acciones registradas: ${countsEs}. Los jugadores con más acciones son ${topText || '—'}. ${a.linkedLocations.toLocaleString()} de ${a.total.toLocaleString()} acciones incluyen la ubicación del jugador que la realizó. No se infieren posiciones de balón, receptores de pase, redes de pase, xG ni PPDA.`
      : `No hay acciones de balón registradas dentro de ${range}. No se sustituyen datos de otro periodo ni se estiman acciones.`
    return {
      title: 'Acciones de balón registradas',
      subtitle: `${data.home.name} vs ${data.away.name} · ${range} · SoccerTrack v2`,
      headline, body, summary: [headline, body, 'Acciones registradas', 'Ver ocupación espacial de la primera parte'], eyebrow: 'Acciones registradas',
      followUpLabel: 'Ver ocupación espacial de la primera parte',
      followUp: SPATIAL_QUESTION.es,
      hasLinkedLocations: a.linkedLocations > 0,
      pitchTitle: 'Ubicaciones del jugador en las acciones de balón',
      timelineTitle: 'Cuándo ocurrieron las acciones registradas',
      summaryTitle: 'Jugadores con más acciones de balón registradas',
      distributionTitle: 'Tipos de acción registrados',
      evidenceTitle: 'Evidencia de acciones de balón registradas',
      evidenceNote: evidenceNoteEs,
    }
  }
  const headline = hasActions && topName ? `${topName} was involved in the most recorded ball actions (${top?.count})` : 'No recorded ball actions in this period'
  const body = hasActions
    ? `Inside ${range} there are ${a.total.toLocaleString()} recorded ball actions: ${countsEn}. The players involved in the most actions are ${topText || '—'}. ${a.linkedLocations.toLocaleString()} of ${a.total.toLocaleString()} actions include the recorded location of the player who performed them. No ball positions, pass recipients, pass networks, xG or PPDA are inferred.`
    : `There are no recorded ball actions inside ${range}. No data from another period is substituted and no actions are estimated.`
  return {
    title: 'Recorded ball actions',
    subtitle: `${data.home.name} vs ${data.away.name} · ${range} · SoccerTrack v2`,
    headline, body, summary: [headline, body, 'Recorded actions', 'See first-half spatial occupation'], eyebrow: 'Recorded actions',
    followUpLabel: 'See first-half spatial occupation',
    followUp: SPATIAL_QUESTION.en,
    hasLinkedLocations: a.linkedLocations > 0,
    pitchTitle: 'Recorded player locations at ball actions',
    timelineTitle: 'When recorded actions occurred',
    summaryTitle: 'Players involved in the most recorded ball actions',
    distributionTitle: 'Recorded action types',
    evidenceTitle: 'Recorded ball-action evidence',
    evidenceNote: evidenceNoteEn,
  }
}

export function mockFixtureId(context: ResolvedContext, locale: Locale = 'en'): string {
  const scope = context.analysisScope
  const scopeKey = scope ? `${scope.fromSeconds}-${scope.toSeconds}-${scope.kind}` : 'none'
  return `dev:${context.intent}:${locale}:${scopeKey}:${[...context.relevantPlayerIds].join('+') || 'none'}:${[...context.relevantEvidenceIds].join('+') || 'none'}`
}

export function buildMockFixtureSource(input: WorkspaceGenerationInput): { source: string; fixtureId: string } {
  const context = input.resolvedContext
  const locale: Locale = input.locale === 'es' ? 'es' : 'en'
  const lines: string[] = []
  const evidence = arr(context.relevantEvidenceIds)

  const summaryLine = (copy: { summary: string[]; followUp: string }) =>
    `s1 = TacticalSummary(${[...copy.summary.map(q), `@ToAssistant(${q(copy.followUp)})`].join(', ')})`

  switch (context.intent) {
    case 'spatial-occupation': {
      const copy = spatialOccupationCopy(input, locale)
      const summaryExpr = summaryLine(copy).replace(/^s1 = /, '')
      const calls = [
        summaryExpr,
        `TacticalPitch(${q(copy.pitchTitle)}, "general")`,
        `TeamSpatialOccupationMap(${q(copy.mapTitle)})`,
        `SpatialOccupationOverTime(${q(copy.overTimeTitle)})`,
        `EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`,
      ]
      const refs = calls.map((_, i) => `s${i + 1}`)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [${refs.join(', ')}])`)
      calls.forEach((call, i) => lines.push(`s${i + 1} = ${call}`))
      break
    }
    case 'recorded-ball-actions': {
      const copy = recordedBallActionsCopy(input, locale)
      const summaryExpr = summaryLine(copy).replace(/^s1 = /, '')
      const calls = [summaryExpr]
      if (copy.hasLinkedLocations) calls.push(`TacticalPitch(${q(copy.pitchTitle)}, "recorded-actions")`)
      calls.push(
        `ActionTimeline(${q(copy.timelineTitle)})`,
        `PlayerActionSummary(${q(copy.summaryTitle)})`,
        `ActionTypeDistribution(${q(copy.distributionTitle)})`,
        `EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`,
      )
      const refs = calls.map((_, i) => `s${i + 1}`)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [${refs.join(', ')}])`)
      calls.forEach((call, i) => lines.push(`s${i + 1} = ${call}`))
      break
    }
    case 'space-behind-right-back': {
      const copy = spaceCopy(input, locale)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4, s5])`)
      lines.push(summaryLine(copy))
      lines.push(`s2 = TacticalPitch(${q(copy.pitchTitle)}, "space-behind-right-back")`)
      lines.push(`s3 = MovementOverlay(${q(copy.overlayTitle)}, ["a8", "h2", "h3", "h6"])`)
      lines.push(`s4 = PlayerFocus(["h2", "a8"], ${q(copy.playerTitle)})`)
      lines.push(`s5 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      break
    }
    case 'pressing-comparison': {
      const copy = pressingCopy(input, locale)
      if (copy.layout === 'analysis') {
        lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3])`)
        lines.push(summaryLine(copy))
        lines.push(`s2 = PressingHeatmapComparison(${q(copy.heatTitle)}, "home", "analysis")`)
        lines.push(`s3 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      } else {
        lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4])`)
        lines.push(summaryLine(copy))
        lines.push(`s2 = PressingHeatmapComparison(${q(copy.heatTitle)}, "home")`)
        lines.push(`s3 = MetricComparison(["pressureRate", "highPressShare", "ballDistance"], "home", ${q(copy.metricTitle)})`)
        lines.push(`s4 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      }
      break
    }
    case 'chance-creation': {
      const copy = chanceCopy(input, locale)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4, s5, s6])`)
      lines.push(summaryLine(copy))
      lines.push(`s2 = ShotMap(${q(copy.shotTitle)}, "home")`)
      lines.push(`s3 = ShotZones(${q(copy.zonesTitle)}, "home")`)
      lines.push(`s4 = PlayerFocus(${arr(copy.playerIds)}, ${q(copy.playerTitle)}, false)`)
      lines.push(`s5 = XgDistribution(${q(copy.xgTitle)}, "home")`)
      lines.push(`s6 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      break
    }
    case 'momentum': {
      const copy = momentumCopy(input, locale)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4])`)
      lines.push(summaryLine(copy))
      lines.push(`s2 = TerritoryHeatmap(${q(copy.territoryTitle)})`)
      lines.push(`s3 = MomentumChart(${q(copy.chartTitle)}, "home")`)
      lines.push(`s4 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      break
    }
    case 'turnovers': {
      const copy = turnoverCopy(input, locale)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4])`)
      lines.push(summaryLine(copy))
      lines.push(`s2 = TurnoverMap(${q(copy.mapTitle)}, "home")`)
      lines.push(`s3 = PlayerFocus(["h6", "h7"], ${q(copy.playerTitle)}, true)`)
      lines.push(`s4 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      break
    }
    case 'player-impact': {
      const copy = playerImpactCopy(input, locale)
      const players = arr(context.relevantPlayerIds)
      lines.push(`root = TacticalWorkspace(${q(copy.title)}, ${q(copy.subtitle)}, [s1, s2, s3, s4, s5])`)
      lines.push(summaryLine(copy))
      lines.push(`s2 = PassNetwork(${q(copy.passTitle)}, "home")`)
      lines.push(`s3 = PlayerImpact(${players}, ${q(copy.metric)}, ${q(copy.metricTitle)})`)
      lines.push(`s4 = PlayerFocus(${players}, ${q(copy.playerTitle)}, true)`)
      lines.push(`s5 = EvidenceList(${evidence}, ${q(copy.evidenceTitle)}, ${q(copy.evidenceNote)})`)
      break
    }
    default:
      throw new Error('El proveedor de desarrollo no genera workspaces para preguntas fuera del alcance verificado.')
  }

  return {
    source: lines.join('\n'),
    fixtureId: mockFixtureId(context, locale),
  }
}

export function generateMockWorkspace(input: WorkspaceGenerationInput): WorkspaceGenerationResult {
  const { source, fixtureId } = buildMockFixtureSource(input)
  const validation = validateOpenUILang(source)
  if (!validation.valid) {
    throw new Error(`El fixture de desarrollo ${fixtureId} no es OpenUI Lang válido: ${validation.errors.join(' · ')}`)
  }
  const definition = createWorkspaceDefinition(source, input.resolvedContext)
  const coverage = definitionSatisfiesContext(definition, input.resolvedContext)
  if (!coverage.ok) {
    throw new Error(`El fixture de desarrollo ${fixtureId} no cubre las capacidades requeridas: ${coverage.missing.join(', ')}`)
  }
  return {
    definition,
    provider: 'mock',
    metadata: {
      provider: 'mock',
      fixtureId,
      fixtureVersion: 5,
      deterministic: true,
    },
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

/**
 * Development-only provider: streams a deterministic OpenUI Lang composition built from the real match
 * data (same format and renderer as the real OpenUI gateway). It is never used as a silent fallback in
 * production: the runtime refuses to start generation if the configured provider fails.
 */
export const mockWorkspaceProvider: WorkspaceProvider = {
  id: 'mock',
  async generate(input, hooks) {
    if (hooks?.onSourceDelta) {
      const { source, fixtureId } = buildMockFixtureSource(input)
      const chunkSize = 48
      for (let i = 0; i < source.length; i += chunkSize) {
        hooks.onSourceDelta(source.slice(i, i + chunkSize))
        await sleep(6)
      }
      const result = generateMockWorkspace(input)
      if (result.metadata.fixtureId !== fixtureId) {
        throw new Error('El fixture de desarrollo cambió durante el streaming.')
      }
      return result
    }
    return generateMockWorkspace(input)
  },
}

/** Catalog of dev fixtures and their supported questions (kept for documentation and tests). */
export const MOCK_FIXTURE_CATALOG = [
  { intent: 'spatial-occupation', sample: SPATIAL_QUESTION.en, sampleEs: SPATIAL_QUESTION.es },
  { intent: 'recorded-ball-actions', sample: BALL_ACTION_QUESTION.en, sampleEs: BALL_ACTION_QUESTION.es },
  { intent: 'space-behind-right-back', sample: SPACE_QUESTION.en, sampleEs: SPACE_QUESTION.es },
  { intent: 'pressing-comparison', sample: PRESSING_QUESTION.en, sampleEs: PRESSING_QUESTION.es },
  { intent: 'chance-creation', sample: CHANCE_QUESTION.en, sampleEs: CHANCE_QUESTION.es },
  { intent: 'momentum', sample: MOMENTUM_QUESTION.en, sampleEs: MOMENTUM_QUESTION.es },
  { intent: 'turnovers', sample: TURNOVER_QUESTION.en, sampleEs: TURNOVER_QUESTION.es },
  { intent: 'player-impact', sample: IMPACT_QUESTION.en, sampleEs: IMPACT_QUESTION.es },
] as const

export function createMockProvider(): WorkspaceProvider {
  return mockWorkspaceProvider
}
