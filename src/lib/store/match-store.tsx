import { createContext, useContext, useMemo, useReducer } from 'react'
import type { ReactNode } from 'react'
import type { Locale } from '../i18n'

export interface MatchShellState {
  selectedPlayerId: string | null
  locale: Locale
}

const initialState: MatchShellState = {
  selectedPlayerId: null,
  locale: 'en',
}

export type MatchAction =
  | { type: 'SELECT_PLAYER'; playerId: string | null }
  | { type: 'SET_LOCALE'; locale: Locale }
  | { type: 'RESET_SHELL' }

export function matchReducer(state: MatchShellState, action: MatchAction): MatchShellState {
  switch (action.type) {
    case 'SELECT_PLAYER':
      return { ...state, selectedPlayerId: action.playerId }
    case 'SET_LOCALE':
      return state.locale === action.locale ? state : { ...state, locale: action.locale }
    case 'RESET_SHELL':
      return { ...initialState, locale: state.locale }
    default:
      return state
  }
}

interface MatchStoreValue {
  state: MatchShellState
  dispatch: React.Dispatch<MatchAction>
}

const MatchStoreContext = createContext<MatchStoreValue | null>(null)

export function MatchStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(matchReducer, initialState)
  const value = useMemo(() => ({ state, dispatch }), [state])
  return <MatchStoreContext.Provider value={value}>{children}</MatchStoreContext.Provider>
}

export function useMatchStore(): MatchStoreValue {
  const ctx = useContext(MatchStoreContext)
  if (!ctx) throw new Error('useMatchStore debe usarse dentro de MatchStoreProvider')
  return ctx
}
