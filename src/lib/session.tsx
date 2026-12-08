import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { backend } from './backend'
import { SessionContext, type SessionUser } from './sessionContext'

function toUser(u: { id: string; email?: string | null; name?: string | null } | null | undefined): SessionUser | null {
  return u ? { id: u.id, email: u.email ?? undefined, name: u.name ?? undefined } : null
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [checking, setChecking] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const { data } = await backend().auth.getSession()
      setUser(toUser(data?.session?.user))
    } catch (err) {
      console.warn('getSession failed', err)
      setUser(null)
    } finally {
      setChecking(false)
    }
  }, [])

  const signOut = useCallback(async () => {
    await backend().auth.signOut()
    setUser(null)
  }, [])

  useEffect(() => {
    let live = true
    backend()
      .auth.getSession()
      .then(({ data }) => live && setUser(toUser(data?.session?.user)))
      .catch((err: unknown) => console.warn('getSession failed', err))
      .finally(() => live && setChecking(false))
    return () => {
      live = false
    }
  }, [])

  const value = useMemo(() => ({ user, checking, refresh, signOut }), [user, checking, refresh, signOut])
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
