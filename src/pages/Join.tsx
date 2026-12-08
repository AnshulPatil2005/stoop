import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine } from '../components/bits'
import { backend, explain } from '../lib/backend'
import { useSession } from '../lib/sessionContext'

// /join/ABC234 — the link a captain shares (or prints on a flyer).
export default function Join() {
  const { code = '' } = useParams()
  const { user, checking } = useSession()
  const navigate = useNavigate()
  const [name, setName] = useState(user?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const here = `/join/${encodeURIComponent(code)}`

  if (checking) return <Page narrow><p className="muted">Checking sign-in…</p></Page>

  if (!user) {
    return (
      <Page narrow>
        <h1>You've been invited to knock</h1>
        <p>
          A neighbor is setting up heat-wave check-ins on your block and asked you to help. Volunteers are matched to a
          neighbor or two who live a short walk away, and only on the hottest days.
        </p>
        <div className="actions">
          <Link className="button" to={`/signin?mode=signup&next=${encodeURIComponent(here)}`}>
            Create an account
          </Link>
          <Link className="button quiet" to={`/signin?next=${encodeURIComponent(here)}`}>
            I have one
          </Link>
        </div>
        <p className="small muted">
          Invite code <span className="mono">{code.toUpperCase()}</span>
        </p>
      </Page>
    )
  }

  async function join(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error: err } = await backend().rpc('join_block', { p_code: code, p_display_name: name })
    if (err) {
      setBusy(false)
      return setError(explain(err, "Couldn't join with that code."))
    }
    navigate(`/b/${data as string}/people?welcome=1`, { replace: true })
  }

  return (
    <Page narrow>
      <h1>Join with code {code.toUpperCase()}</h1>
      <form onSubmit={join}>
        <div className="field">
          <label htmlFor="n">Your name, as neighbors will see it</label>
          <input id="n" type="text" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <ErrorLine message={error} />
        <button type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join the block'}
        </button>
      </form>
    </Page>
  )
}
