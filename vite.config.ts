import { defineConfig, loadEnv } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

const config = defineConfig(({ mode }) => {
  // Vite reads env files itself. We only select conventional keys and expose them
  // as build-time constants; no application code reads .env files directly.
  const env = loadEnv(mode, process.cwd(), '')
  const apiKey =
    env.THESYS_API_KEY ||
    env.OPEN_UI_KEY ||
    env.OPENUI_API_KEY ||
    env.OPENAI_API_KEY ||
    env.OPENUI_GATEWAY_API_KEY ||
    env.VITE_OPENUI_API_KEY ||
    env.VITE_THESYS_API_KEY ||
    env.THE_SYS_API_KEY ||
    env.OPENUI_KEY ||
    env.API_KEY ||
    ''
  const rawBaseURL =
    env.OPENUI_GATEWAY_URL ||
    env.OPENUI_BASE_URL ||
    env.THESYS_BASE_URL ||
    env.OPENAI_BASE_URL ||
    'https://api.thesys.dev/v1'
  const trimmedBase = rawBaseURL.replace(/\/+$/, '')
  const baseURL = trimmedBase.endsWith('/v1') ? trimmedBase : `${trimmedBase}/v1`

  const rawModel = env.OPENUI_MODEL || env.THESYS_MODEL || env.OPENAI_MODEL || 'gpt-4.1-mini'
  // Gateway model ids use the `{author}/{model-slug}` form, e.g. openai/gpt-4.1-mini.
  const model = rawModel.includes('/') ? rawModel : `openai/${rawModel}`
  // 'mock' is the default for local development/tests; 'openui' (real provider) is explicit in production.
  const workspaceProvider = (env.WORKSPACE_PROVIDER || (mode === 'development' ? 'mock' : 'openui')).trim().toLowerCase()

  return {
    resolve: { tsconfigPaths: true },
    define: {
      __OPENUI_API_KEY__: JSON.stringify(apiKey),
      __OPENUI_BASE_URL__: JSON.stringify(baseURL),
      __OPENUI_MODEL__: JSON.stringify(model),
      __WORKSPACE_PROVIDER__: JSON.stringify(workspaceProvider),
    },
    plugins: [
      devtools(),
      nitro({ rollupConfig: { external: [/^@sentry\//] } }),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
    ],
  }
})

export default config
