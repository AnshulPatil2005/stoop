import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import PushToggle from '../components/PushToggle'
import { ErrorLine, LazyMap } from '../components/bits'
import { backend, explain, type Member } from '../lib/backend'
import { useBlockCtx } from '../lib/blockContext'

export default function People() {
  const { data, isCaptain, reload } = useBlockCtx()
  const { block, me, members } = data
  const [params] = useSearchParams()
  const captains = members.filter((m) => m.role === 'captain' && m.id !== me?.id)

  return (
    <Page>
      {params.get('welcome') === '1' && (
        <div className="notice">
          <span className="lead">You're on {block.name}.</span>
          <p>
            Two things help: tell us roughly where you start from, so you're matched with neighbors a short walk away, and
            turn on alerts so your phone buzzes when a round opens.
          </p>
        </div>
      )}

      <div className="cols-wide">
        <section>
          <h1>{isCaptain ? 'Volunteers' : 'You'}</h1>
          {me && <MyDetails me={me} center={{ lat: block.lat, lon: block.lon }} onSaved={reload} />}
          <PushToggle heading="Alerts on this device" />
        </section>
        <section>
          {isCaptain ? (
            <Invite code={block.invite_code} blockId={block.id} onRotated={reload} />
          ) : (
            <>
              <h2>Your captain{captains.length === 1 ? '' : 's'}</h2>
              {captains.length === 0 && <p className="muted">None listed.</p>}
              <ul className="rows">
                {captains.map((c) => (
                  <li key={c.id}>
                    <strong>{c.display_name}</strong>
                    {c.phone && (
                      <>
                        {' '}
                        · <a href={`tel:${c.phone}`}>{c.phone}</a>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <p className="small muted">
                You can't see the other volunteers or the neighbors on the list. On a heat day you'll see the neighbors
                you're matched with, until the round ends.
              </p>
              <LeaveBlock me={me} />
            </>
          )}
        </section>
      </div>

      {isCaptain && <Roster members={members} me={me} onChanged={reload} blockId={block.id} center={{ lat: block.lat, lon: block.lon }} />}
    </Page>
  )
}

function MyDetails({ me, center, onSaved }: { me: Member; center: { lat: number; lon: number }; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(me.display_name)
  const [phone, setPhone] = useState(me.phone ?? '')
  const [available, setAvailable] = useState(me.available)
  const [home, setHome] = useState(me.home_lat != null && me.home_lon != null ? { lat: me.home_lat, lon: me.home_lon } : null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMsg(null)
    const { error: err } = await backend()
      .from('members')
      .update({
        display_name: name.trim(),
        phone: phone.trim() || null,
        available,
        home_lat: home?.lat ?? null,
        home_lon: home?.lon ?? null,
      })
      .eq('id', me.id)
      .select('id')
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't save."))
    setMsg('Saved.')
    await onSaved()
  }

  return (
    <form onSubmit={save}>
      <div className="field">
        <label htmlFor="dn">Your name</label>
        <input id="dn" type="text" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="mp">Phone</label>
        <input id="mp" type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <span className="hint">Only your block's captains see it.</span>
      </div>
      <div className="field">
        <span className="label">Where you usually start from</span>
        <span className="hint" style={{ marginTop: 0 }}>
          Your door, roughly. Only captains see it. Used to match you with neighbors close by.
        </span>
        <LazyMap
          center={home ?? center}
          pins={[]}
          picked={home}
          onPick={(lat, lon) => setHome({ lat, lon })}
          height={220}
          label="Pick where you start from"
        />
      </div>
      <div className="field">
        <label style={{ fontWeight: 400, display: 'flex', gap: '0.45rem' }}>
          <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
          Match me with neighbors on heat days
        </label>
        <span className="hint">Untick while you're away. Captains can untick it to coordinate instead of knocking.</span>
      </div>
      <ErrorLine message={error} />
      {msg && <p className="small">{msg}</p>}
      <button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </form>
  )
}

function Invite({ code, blockId, onRotated }: { code: string; blockId: string; onRotated: () => Promise<void> }) {
  const link = `${window.location.origin}/join/${code}`
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function rotate() {
    if (!confirm('Make a new code? The old code and link stop working. People already on the block stay on it.')) return
    const fresh = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('')
    const { error: err } = await backend().from('blocks').update({ invite_code: fresh }).eq('id', blockId).select('id')
    if (err) return setError(explain(err, "Couldn't change the code."))
    await onRotated()
  }

  return (
    <>
      <h2 style={{ marginTop: 0 }}>Invite volunteers</h2>
      <p>Give neighbors who'd knock this code, or send them the link.</p>
      <p className="code" aria-label={`Invite code ${code.split('').join(' ')}`}>
        {code}
      </p>
      <p className="small" style={{ wordBreak: 'break-all' }}>
        {link}{' '}
        <button
          className="link"
          onClick={async () => {
            await navigator.clipboard.writeText(link)
            setCopied(true)
          }}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </p>
      <p className="small muted">
        A code lets someone join as a volunteer. It doesn't show them any neighbor.{' '}
        <button className="link" onClick={rotate}>
          Make a new code
        </button>
      </p>
      <ErrorLine message={error} />
    </>
  )
}

function Roster(props: {
  members: Member[]
  me: Member | null
  blockId: string
  center: { lat: number; lon: number }
  onChanged: () => Promise<void>
}) {
  const { members, me, onChanged, blockId, center } = props
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  async function update(m: Member, patch: Partial<Member>) {
    setError(null)
    const { error: err } = await backend().from('members').update(patch).eq('id', m.id).select('id')
    if (err) return setError(explain(err))
    await onChanged()
  }
  async function remove(m: Member) {
    if (!confirm(`Remove ${m.display_name} from the block?`)) return
    const { error: err } = await backend().from('members').delete().eq('id', m.id).select('id')
    if (err) return setError(explain(err))
    await onChanged()
  }

  return (
    <section>
      <h2>Everyone on the block</h2>
      <table className="ledger stack">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Role</th>
            <th scope="col">On heat days</th>
            <th scope="col">Start point</th>
            <th scope="col">
              <span className="sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td>
                <strong>{m.display_name}</strong>
                {m.id === me?.id && ' (you)'}
                {m.phone && <div className="small muted">{m.phone}</div>}
                {!m.user_id && <div className="small muted">No app: log their check-ins for them</div>}
              </td>
              <td>{m.role === 'captain' ? 'Captain' : 'Knocks'}</td>
              <td>
                <button className="link" onClick={() => update(m, { available: !m.available })}>
                  {m.available ? 'Available' : 'Not available'}
                </button>
              </td>
              <td className="small">{m.home_lat != null ? 'Set' : <span className="muted">Not set: matched from the block's center</span>}</td>
              <td className="small">
                {m.user_id && m.id !== me?.id && (
                  <button className="link" onClick={() => update(m, { role: m.role === 'captain' ? 'knocker' : 'captain' })}>
                    {m.role === 'captain' ? 'Make volunteer' : 'Make captain'}
                  </button>
                )}{' '}
                {m.id !== me?.id && (
                  <button className="link" onClick={() => remove(m)}>
                    Remove
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ErrorLine message={error} />
      {adding ? (
        <AddOffline blockId={blockId} center={center} onDone={async () => { setAdding(false); await onChanged() }} />
      ) : (
        <p className="small">
          Someone who'd knock but won't use an app?{' '}
          <button className="link" onClick={() => setAdding(true)}>
            Add them yourself
          </button>
          . They'll be matched like anyone else; you call them and log what they find.
        </p>
      )}
    </section>
  )
}

function AddOffline({ blockId, center, onDone }: { blockId: string; center: { lat: number; lon: number }; onDone: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [home, setHome] = useState<{ lat: number; lon: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const { error: err } = await backend().from('members').insert({
      block_id: blockId,
      user_id: null,
      role: 'knocker',
      display_name: name.trim(),
      phone: phone.trim() || null,
      home_lat: home?.lat ?? null,
      home_lon: home?.lon ?? null,
    })
    if (err) return setError(explain(err, "Couldn't add them."))
    await onDone()
  }

  return (
    <form onSubmit={add} className="notice">
      <span className="lead">A volunteer without the app</span>
      <div className="field">
        <label htmlFor="on">Name</label>
        <input id="on" type="text" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="op">Phone</label>
        <input id="op" type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <span className="label">Where they start from</span>
      <LazyMap center={home ?? center} pins={[]} picked={home} onPick={(lat, lon) => setHome({ lat, lon })} height={200} />
      <ErrorLine message={error} />
      <button type="submit">Add</button>
    </form>
  )
}

function LeaveBlock({ me }: { me: Member | null }) {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  if (!me) return null
  async function leave() {
    if (!confirm('Leave this block? You can rejoin with the code.')) return
    const { error: err } = await backend().from('members').delete().eq('id', me!.id).select('id')
    if (err) return setError(explain(err))
    navigate('/blocks')
  }
  return (
    <>
      <p className="small">
        <button className="link" onClick={leave}>
          Leave this block
        </button>
      </p>
      <ErrorLine message={error} />
    </>
  )
}
