import { useEffect } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useSession } from '../lib/sessionContext'

export default function Shell() {
  const { user, signOut } = useSession()
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <>
      <a className="skip" href="#main" style={{ position: 'absolute', left: -9999 }}>
        Skip to content
      </a>
      <header className="masthead">
        <div className="wrap">
          <Link to={user ? '/blocks' : '/'} className="wordmark">
            Stoop
          </Link>
          <span className="muted small">heat-wave check-ins between neighbors</span>
          <nav aria-label="Main">
            {user ? (
              <>
                <NavLink to="/blocks">Your blocks</NavLink>
                <NavLink to="/privacy">Privacy</NavLink>
                <button
                  className="link"
                  onClick={async () => {
                    await signOut()
                    navigate('/')
                  }}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink to="/privacy">How privacy works</NavLink>
                <NavLink to="/signin">Sign in</NavLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <Outlet />
      <footer className="colophon">
        <div className="wrap">
          <p>
            Stoop helps neighbors check on each other in extreme heat. It is not an emergency service: if someone is in
            danger, call your local emergency number first.
          </p>
          <p>
            Forecasts from <a href="https://open-meteo.com/">Open-Meteo</a>. Maps from{' '}
            <a href="https://openfreemap.org/">OpenFreeMap</a> and{' '}
            <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors. First-aid wording follows
            the CDC's <a href="https://www.cdc.gov/heat-health/">heat and health</a> guidance.
          </p>
        </div>
      </footer>
    </>
  )
}

export function RequireSignIn() {
  const { user, checking } = useSession()
  const location = useLocation()
  if (checking) {
    return (
      <main id="main">
        <div className="wrap">
          <p className="muted">Checking sign-in…</p>
        </div>
      </main>
    )
  }
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/signin?next=${next}`} replace />
  }
  return <Outlet />
}

export function Page({ children, narrow }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <main id="main">
      <div className="wrap" style={narrow ? { maxWidth: 640 } : undefined}>
        {children}
      </div>
    </main>
  )
}
