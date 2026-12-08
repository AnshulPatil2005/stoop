import { useEffect, useState } from 'react'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'

const isIos = /iP(hone|ad|od)/.test(navigator.userAgent)
const standalone = window.matchMedia?.('(display-mode: standalone)').matches

export default function PushToggle({ heading }: { heading?: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    pushState().then(setState).catch(() => setState('unsupported'))
  }, [])

  // Nothing to say on a server without push keys, so no heading either.
  if (state === null || state === 'unconfigured') return null
  const title = heading ? <h2>{heading}</h2> : null

  if (state === 'unsupported') {
    return (
      <>
        {title}
        <p className="small muted">
        {isIos && !standalone
          ? 'To get alerts on an iPhone, add Stoop to your home screen (Share, then Add to Home Screen) and open it from there.'
          : "This browser can't receive alerts. Keep this page open on heat days, or ask your captain to call you."}
        </p>
      </>
    )
  }

  async function turnOn() {
    setBusy(true)
    setError(null)
    try {
      setState(await enablePush())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    setBusy(true)
    try {
      await disablePush()
      setState('off')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      {title}
      {state === 'on' && (
        <p className="small">
          Alerts are on for this device.{' '}
          <button className="link" onClick={turnOff} disabled={busy}>
            Turn off
          </button>
        </p>
      )}
      {state === 'off' && (
        <p className="small">
          <button className="quiet" onClick={turnOn} disabled={busy}>
            {busy ? 'Asking…' : 'Buzz this phone when a round opens'}
          </button>
        </p>
      )}
      {state === 'denied' && (
        <p className="small muted">
          Alerts are blocked for this site. Allow notifications in the browser's site settings to get them.
        </p>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
