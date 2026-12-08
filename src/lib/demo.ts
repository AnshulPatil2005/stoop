import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { backend, explain } from './backend'
import { useSession } from './sessionContext'

// Anyone can try Stoop without an email: a throwaway account and a made-up
// block in Phoenix, created in one tap.
export function useStartDemo() {
  const { user, refresh } = useSession()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function start() {
    setBusy(true)
    setError(null)
    try {
      const db = backend()
      if (!user) {
        const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        const bytes = crypto.getRandomValues(new Uint8Array(18))
        const password = btoa(String.fromCharCode(...bytes))
        const { error: e } = await db.auth.signUp.email({
          email: `demo-${id}@example.com`,
          password,
          name: 'Demo captain',
        })
        if (e) throw new Error(explain(e, "Couldn't start the demo."))
        await refresh()
      }
      const { data, error: e } = await db.rpc('create_demo_block', { p_display_name: 'You' })
      if (e) throw new Error(explain(e, "Couldn't set up the demo block."))
      navigate(`/b/${data as string}?welcome=1`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return { start, busy, error }
}
