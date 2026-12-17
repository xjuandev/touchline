export class WorkspaceProviderError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: Record<string, unknown>

  constructor(message: string, status = 502, details?: Record<string, unknown>, code?: string) {
    super(message)
    this.name = 'WorkspaceProviderError'
    this.status = status
    this.code = code
    this.details = details
  }
}
