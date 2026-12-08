import { createContext, useContext } from 'react'

export type SessionUser = { id: string; email?: string; name?: string }

export type SessionState = {
  user: SessionUser | null
  checking: boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

export const SessionContext = createContext<SessionState | null>(null)

export function useSession(): SessionState {
  const s = useContext(SessionContext)
  if (!s) throw new Error('useSession outside SessionProvider')
  return s
}
