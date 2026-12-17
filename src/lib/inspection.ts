/** Focused historical inspection request triggered from evidence items or chart marks. */
export interface InspectMomentRequest {
  timeSeconds: number
  /** Evidence id cited by the workspace (sp-…, pr-… or e…). */
  evidenceId?: string
  /** Recorded event id when the inspected moment is backed by an event. */
  eventId?: string
  /** Players directly involved in the moment. */
  playerIds?: string[]
}

/** One AI/mock insight shown next to the inspected moment graph. */
export interface InspectionInsight {
  id: string
  title: string
  detail: string
}
