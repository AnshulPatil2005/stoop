import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine, LazyMap } from '../components/bits'
import { backend, explain } from '../lib/backend'
import { useSession } from '../lib/sessionContext'
import { useStartDemo } from '../lib/demo'

type MyBlock = { id: string; name: string; is_demo: boolean; role: 'captain' | 'knocker' }

const US_LIKE = /^en-(US|LR)|^my\b/i

export default function Blocks() {
  const { user } = useSession()
  const [blocks, setBlocks] = useState<MyBlock[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const demo = useStartDemo()

  useEffect(() => {
    if (!user) return
    const db = backend()
    Promise.all([
      db.from('blocks').select('id, name, is_demo').order('created_at', { ascending: false }),
      db.from('members').select('block_id, role').eq('user_id', user.id),
    ]).then(([b, m]) => {
      if (b.error || m.error) {
        setError(explain(b.error ?? m.error, "Couldn't load your blocks."))
        return
      }
      const roles = new Map((m.data ?? []).map((x: { block_id: string; role: MyBlock['role'] }) => [x.block_id, x.role]))
      setBlocks(
        (b.data ?? [])
          .filter((x: { id: string }) => roles.has(x.id))
          .map((x: Omit<MyBlock, 'role'>) => ({ ...x, role: roles.get(x.id)! })),
      )
    })
  }, [user])

  return (
    <Page>
      <h1>Your blocks</h1>
      <ErrorLine message={error} />
      {blocks === null && !error && <p className="muted">Loading…</p>}
      {blocks && blocks.length === 0 && (
        <p>
          You're not on a block yet. Start one below, join one with the code your captain gave you, or{' '}
          <button className="link" onClick={demo.start} disabled={demo.busy}>
            try the demo block
          </button>
          .
        </p>
      )}
      {blocks && blocks.length > 0 && (
        <ul className="rows">
          {blocks.map((b) => (
            <li key={b.id}>
              <div className="row-head">
                <Link to={`/b/${b.id}`} className="grow">
                  <strong>{b.name}</strong>
                </Link>
                <span className="muted small">
                  {b.role === 'captain' ? 'You coordinate' : 'You knock'}
                  {b.is_demo ? ' · demo' : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine message={demo.error} />

      <div className="cols-wide">
        <CreateBlock defaultName={user?.name ?? ''} />
        <JoinBlock defaultName={user?.name ?? ''} />
      </div>
    </Page>
  )
}

function CreateBlock({ defaultName }: { defaultName: string }) {
  const navigate = useNavigate()
  const { user } = useSession()
  const [name, setName] = useState('')
  const [yourName, setYourName] = useState(defaultName)
  const [spot, setSpot] = useState<{ lat: number; lon: number } | null>(null)
  const [units, setUnits] = useState<'C' | 'F'>(US_LIKE.test(navigator.language) ? 'F' : 'C')
  const [emergency, setEmergency] = useState(US_LIKE.test(navigator.language) ? '911' : '112')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

  function locate() {
    if (!navigator.geolocation) return setError("This browser can't share its location. Tap the map instead.")
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setSpot({ lat: p.coords.latitude, lon: p.coords.longitude })
        setLocating(false)
      },
      () => {
        setError("Couldn't get your location. Tap the map instead.")
        setLocating(false)
      },
      { enableHighAccuracy: false, timeout: 10000 },
    )
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!spot) return setError('Tap the map where your block is.')
    if (!user) return
    setBusy(true)
    setError(null)
    const db = backend()
    const created = await db
      .from('blocks')
      .insert({ name: name.trim(), lat: spot.lat, lon: spot.lon, timezone, units, emergency_number: emergency.trim() })
      .select('id')
      .single()
    if (created.error) {
      setBusy(false)
      return setError(explain(created.error, "Couldn't create the block."))
    }
    const id = (created.data as { id: string }).id
    const joined = await db.from('members').insert({
      block_id: id,
      user_id: user.id,
      role: 'captain',
      display_name: yourName.trim() || 'Captain',
      home_lat: spot.lat,
      home_lon: spot.lon,
    })
    if (joined.error) {
      setBusy(false)
      return setError(explain(joined.error, "The block was created but you couldn't be added as captain."))
    }
    navigate(`/b/${id}/neighbors?first=1`)
  }

  return (
    <section>
      <h2>Start a block</h2>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="bname">What do neighbors call it?</label>
          <input
            id="bname"
            type="text"
            required
            minLength={2}
            maxLength={80}
            placeholder="Elm Street, 400 block"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field">
          <span className="label">Where is it?</span>
          <span className="hint" style={{ marginTop: 0 }}>
            Tap the middle of the block. The forecast is fetched for this spot.{' '}
            <button type="button" className="link" onClick={locate} disabled={locating}>
              {locating ? 'Finding you…' : 'Use my location'}
            </button>
          </span>
          <LazyMap
            center={spot ?? { lat: 33.45, lon: -112.07 }}
            zoom={spot ? 16 : 10}
            pins={[]}
            picked={spot}
            onPick={(lat, lon) => setSpot({ lat, lon })}
            height={260}
            label="Pick the block's location"
          />
        </div>
        <div className="inline">
          <div className="field">
            <label htmlFor="units">Temperatures in</label>
            <select id="units" value={units} onChange={(e) => setUnits(e.target.value as 'C' | 'F')}>
              <option value="F">°F</option>
              <option value="C">°C</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="em">Emergency number</label>
            <input
              id="em"
              type="tel"
              required
              pattern="[0-9+ ]{2,15}"
              value={emergency}
              onChange={(e) => setEmergency(e.target.value)}
              style={{ maxWidth: '8rem' }}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="yname">Your name, as the captain</label>
          <input id="yname" type="text" required value={yourName} onChange={(e) => setYourName(e.target.value)} />
        </div>
        <p className="small muted">
          Time zone: {timezone}. You can change the heat thresholds and the check-by time in the block's settings.
        </p>
        <ErrorLine message={error} />
        <button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create the block'}
        </button>
      </form>
    </section>
  )
}

function JoinBlock({ defaultName }: { defaultName: string }) {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState(defaultName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error: err } = await backend().rpc('join_block', { p_code: code, p_display_name: name })
    if (err) {
      setBusy(false)
      return setError(explain(err, "Couldn't join with that code."))
    }
    navigate(`/b/${data as string}/people?welcome=1`)
  }

  return (
    <section>
      <h2>Join a block</h2>
      <p className="muted small">Your captain has a six-letter code.</p>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="code">Invite code</label>
          <input
            id="code"
            type="text"
            className="mono"
            required
            autoCapitalize="characters"
            autoComplete="off"
            pattern="[A-Za-z2-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            style={{ maxWidth: '10rem', letterSpacing: '0.15em' }}
          />
        </div>
        <div className="field">
          <label htmlFor="jname">Your name</label>
          <input id="jname" type="text" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <ErrorLine message={error} />
        <button type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </form>
    </section>
  )
}
