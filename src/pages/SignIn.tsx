import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine } from '../components/bits'
import { backend, explain } from '../lib/backend'
import { useSession } from '../lib/sessionContext'

export default function SignIn() {
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'signin' | 'signup'>(params.get('mode') === 'signup' ? 'signup' : 'signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { refresh } = useSession()
  const navigate = useNavigate()
  const next = params.get('next')
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/blocks'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const auth = backend().auth
    const { error: err } =
      mode === 'signup'
        ? await auth.signUp.email({ email: email.trim(), password, name: name.trim() || undefined })
        : await auth.signIn.email({ email: email.trim(), password })
    if (err) {
      setError(explain(err, mode === 'signup' ? "Couldn't create the account." : "Couldn't sign in."))
      setBusy(false)
      return
    }
    await refresh()
    navigate(safeNext, { replace: true })
  }

  return (
    <Page narrow>
      <h1>{mode === 'signup' ? 'Create an account' : 'Sign in'}</h1>
      <p className="muted">
        {mode === 'signup'
          ? 'For captains and volunteers. The neighbors you check on never need an account.'
          : 'Welcome back.'}
      </p>
      <form onSubmit={submit}>
        {mode === 'signup' && (
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input id="name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            <span className="hint">What your captain and neighbors will see.</span>
          </div>
        )}
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required
            minLength={mode === 'signup' ? 10 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === 'signup' && <span className="hint">At least 10 characters.</span>}
        </div>
        <ErrorLine message={error} />
        <div className="actions">
          <button type="submit" disabled={busy}>
            {busy ? 'One moment…' : mode === 'signup' ? 'Create account' : 'Sign in'}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setMode(mode === 'signup' ? 'signin' : 'signup')
              setError(null)
            }}
          >
            {mode === 'signup' ? 'I already have an account' : 'I need an account'}
          </button>
        </div>
      </form>
      <p className="small muted">
        Just looking? <Link to="/">Try the demo</Link> without an account.
      </p>
    </Page>
  )
}
