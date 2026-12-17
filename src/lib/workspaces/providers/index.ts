import { openuiConfig } from '../../openui-env'
import type { WorkspaceProvider, WorkspaceProviderId } from '../contract'
import { WorkspaceProviderError } from '../errors'
import { mockWorkspaceProvider } from './mock'
import { openUIProvider } from './openui'

export function normalizeProviderId(value: string | null | undefined): WorkspaceProviderId | null {
  const raw = (value ?? '').trim().toLowerCase()
  if (raw === 'mock' || raw === 'openui') return raw
  return null
}

/** Provider configured for this runtime (WORKSPACE_PROVIDER, read through Vite constants). */
export function getConfiguredProviderId(): WorkspaceProviderId {
  const raw = (openuiConfig.workspaceProvider || '').trim().toLowerCase()
  const id = normalizeProviderId(raw)
  if (!id) {
    throw new WorkspaceProviderError(
      `WORKSPACE_PROVIDER no válido: "${raw}". Usa "mock" para desarrollo/pruebas o "openui" para el proveedor real.`,
      500,
      { configuredProvider: raw },
      'INVALID_WORKSPACE_PROVIDER',
    )
  }
  return id
}

export function getWorkspaceProvider(id: WorkspaceProviderId = getConfiguredProviderId()): WorkspaceProvider {
  if (id === 'mock') return mockWorkspaceProvider
  if (id === 'openui') return openUIProvider
  throw new WorkspaceProviderError(`Proveedor de workspaces desconocido: ${String(id)}`, 500, { provider: id }, 'UNKNOWN_WORKSPACE_PROVIDER')
}

export const WORKSPACE_PROVIDERS: Record<WorkspaceProviderId, WorkspaceProvider> = {
  mock: mockWorkspaceProvider,
  openui: openUIProvider,
}
