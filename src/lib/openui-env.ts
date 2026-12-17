declare const __OPENUI_API_KEY__: string
declare const __OPENUI_BASE_URL__: string
declare const __OPENUI_MODEL__: string
declare const __WORKSPACE_PROVIDER__: string

export const openuiConfig = {
  apiKey: typeof __OPENUI_API_KEY__ === 'string' ? __OPENUI_API_KEY__ : '',
  baseURL: typeof __OPENUI_BASE_URL__ === 'string' ? __OPENUI_BASE_URL__ : 'https://api.thesys.dev/v1',
  model: typeof __OPENUI_MODEL__ === 'string' ? __OPENUI_MODEL__ : 'gpt-4.1-mini',
  workspaceProvider: typeof __WORKSPACE_PROVIDER__ === 'string' ? __WORKSPACE_PROVIDER__ : 'mock',
}
