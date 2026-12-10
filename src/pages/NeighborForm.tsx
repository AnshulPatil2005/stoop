import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine, LazyMap } from '../components/bits'
import { backend, explain, type Resident } from '../lib/backend'
import { LANGUAGES, type Language } from '../lib/phrases'
import { RISK_FACTORS } from '../lib/risk'
import { useBlockCtx } from '../lib/blockContext'

export default function NeighborForm() {
  const { residentId } = useParams()
  const { data, isCaptain, reload } = useBlockCtx()
  const { block, residents } = data
  const navigate = useNavigate()
  const existing = residentId ? residents.find((r) => r.id === residentId) : undefined

  const [f, setF] = useState({
    full_name: existing?.full_name ?? '',
    address: existing?.address ?? '',
    phone: existing?.phone ?? '',
    contact_pref: existing?.contact_pref ?? ('knock' as Resident['contact_pref']),
    risk_factors: existing?.risk_factors ?? ([] as string[]),
    access_notes: existing?.access_notes ?? '',
    emergency_contact: existing?.emergency_contact ?? '',
    consent_note: existing?.consent_note ?? '',
    language: (existing?.language ?? 'en') as Language,
    active: existing?.active ?? true,
  })
  const [spot, setSpot] = useState<{ lat: number; lon: number } | null>(
    existing ? { lat: existing.lat, lon: existing.lon } : null,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isCaptain) return <Page><p>Only captains manage the list of neighbors.</p></Page>
  if (residentId && !existing) return <Page><p>That neighbor isn't on this block.</p></Page>

  function set<K extends keyof typeof f>(k: K, v: (typeof f)[K]) {
    setF((x) => ({ ...x, [k]: v }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!spot) return setError('Tap the map on their front door, so the nearest volunteers can be matched.')
    setBusy(true)
    setError(null)
    const row = {
      full_name: f.full_name.trim(),
      address: f.address.trim(),
      phone: f.phone.trim() || null,
      contact_pref: f.contact_pref,
      risk_factors: f.risk_factors,
      access_notes: f.access_notes.trim() || null,
      emergency_contact: f.emergency_contact.trim() || null,
      consent_note: f.consent_note.trim(),
      language: f.language === 'en' ? null : f.language,
      active: f.active,
      lat: spot.lat,
      lon: spot.lon,
    }
    const db = backend()
    const { error: err } = existing
      ? await db.from('residents').update(row).eq('id', existing.id).select('id')
      : await db.from('residents').insert({ ...row, block_id: block.id })
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't save."))
    await reload()
    navigate(`/b/${block.id}/neighbors`)
  }

  async function remove() {
    if (!existing) return
    if (!confirm(`Remove ${existing.full_name} from the list, with their check-in history? To stop knocks for a while, pause them instead.`)) return
    setBusy(true)
    const { error: err } = await backend().from('residents').delete().eq('id', existing.id).select('id')
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't remove them."))
    await reload()
    navigate(`/b/${block.id}/neighbors`)
  }

  return (
    <Page narrow>
      <h1>{existing ? `Edit ${existing.full_name}` : 'Add a neighbor'}</h1>
      <p className="muted small">
        Only you and other captains of {block.name} can read this. A volunteer sees it only while a round is open and
        only if they're matched with this neighbor.
      </p>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="fn">Name</label>
          <input id="fn" type="text" required maxLength={80} value={f.full_name} onChange={(e) => set('full_name', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ad">Address, with unit or floor</label>
          <input id="ad" type="text" required maxLength={160} value={f.address} onChange={(e) => set('address', e.target.value)} />
        </div>
        <div className="field">
          <span className="label">Front door</span>
          <span className="hint" style={{ marginTop: 0 }}>
            Tap the map where a volunteer should go.
          </span>
          <LazyMap
            center={spot ?? { lat: block.lat, lon: block.lon }}
            pins={[]}
            picked={spot}
            onPick={(lat, lon) => setSpot({ lat, lon })}
            height={240}
            label="Pick the neighbor's front door"
          />
        </div>
        <div className="field">
          <label htmlFor="ph">Phone</label>
          <input id="ph" type="tel" maxLength={30} value={f.phone} onChange={(e) => set('phone', e.target.value)} />
        </div>
        <fieldset>
          <legend>Best way to reach them</legend>
          <div className="radios">
            {(
              [
                ['knock', 'Knock'],
                ['call', 'Call'],
                ['either', 'Either'],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                <input type="radio" name="pref" checked={f.contact_pref === k} onChange={() => set('contact_pref', k)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="lg">Language they're most at ease in</label>
          <select id="lg" value={f.language} onChange={(e) => set('language', e.target.value as Language)}>
            {LANGUAGES.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </select>
          <span className="hint">Volunteers who don't speak it get the doorstep questions in it, with the English underneath.</span>
        </div>
        <fieldset>
          <legend>What puts them at risk</legend>
          <p className="small muted">Decides who is knocked on first. Ask; don't guess.</p>
          <div className="checks">
            {RISK_FACTORS.map((r) => (
              <label key={r.key}>
                <input
                  type="checkbox"
                  checked={f.risk_factors.includes(r.key)}
                  onChange={() =>
                    set(
                      'risk_factors',
                      f.risk_factors.includes(r.key) ? f.risk_factors.filter((x) => x !== r.key) : [...f.risk_factors, r.key],
                    )
                  }
                />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="an">Good to know at the door</label>
          <textarea
            id="an"
            maxLength={400}
            placeholder="Hard of hearing; use the side door; speaks Spanish"
            value={f.access_notes}
            onChange={(e) => set('access_notes', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="ec">Family or other contact</label>
          <input
            id="ec"
            type="text"
            maxLength={120}
            placeholder="Ana (daughter) 555-0100"
            value={f.emergency_contact}
            onChange={(e) => set('emergency_contact', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="cn">How they agreed to be on the list</label>
          <input
            id="cn"
            type="text"
            required
            minLength={3}
            maxLength={200}
            placeholder="Asked in person on June 3; her son was there"
            value={f.consent_note}
            onChange={(e) => set('consent_note', e.target.value)}
          />
          <span className="hint">Required. People choose to be checked on.</span>
        </div>
        <div className="field">
          <label style={{ fontWeight: 400, display: 'flex', gap: '0.45rem' }}>
            <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />
            Include in rounds (untick while they're away)
          </label>
        </div>
        <ErrorLine message={error} />
        <div className="actions">
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : existing ? 'Save changes' : 'Add to the list'}
          </button>
          <Link className="button quiet" to={`/b/${block.id}/neighbors`}>
            Cancel
          </Link>
          {existing && (
            <button type="button" className="link" onClick={remove} disabled={busy} style={{ marginLeft: 'auto' }}>
              Remove from the list
            </button>
          )}
        </div>
      </form>
    </Page>
  )
}
