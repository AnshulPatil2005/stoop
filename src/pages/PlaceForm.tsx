import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine, LazyMap } from '../components/bits'
import { backend, explain } from '../lib/backend'
import { useBlockCtx } from '../lib/blockContext'

export default function PlaceForm() {
  const { placeId } = useParams()
  const { data, isCaptain, reload } = useBlockCtx()
  const { block, places } = data
  const navigate = useNavigate()
  const existing = placeId ? places.find((p) => p.id === placeId) : undefined

  const [f, setF] = useState({
    name: existing?.name ?? '',
    address: existing?.address ?? '',
    hours: existing?.hours ?? '',
    note: existing?.note ?? '',
  })
  const [spot, setSpot] = useState<{ lat: number; lon: number } | null>(
    existing ? { lat: existing.lat, lon: existing.lon } : null,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isCaptain) return <Page><p>Only captains change the list of places.</p></Page>
  if (placeId && !existing) return <Page><p>That place isn't on this block's list.</p></Page>

  const back = `/b/${block.id}/places`

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!spot) return setError('Tap the map on its entrance.')
    setBusy(true)
    setError(null)
    const row = {
      name: f.name.trim(),
      address: f.address.trim(),
      hours: f.hours.trim() || null,
      note: f.note.trim() || null,
      lat: spot.lat,
      lon: spot.lon,
    }
    const db = backend()
    const { error: err } = existing
      ? await db.from('cool_places').update(row).eq('id', existing.id).select('id')
      : await db.from('cool_places').insert({ ...row, block_id: block.id })
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't save."))
    await reload()
    navigate(back)
  }

  async function remove() {
    if (!existing || !confirm(`Take ${existing.name} off the list?`)) return
    setBusy(true)
    const { error: err } = await backend().from('cool_places').delete().eq('id', existing.id).select('id')
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't remove it."))
    await reload()
    navigate(back)
  }

  return (
    <Page narrow>
      <h1>{existing ? `Edit ${existing.name}` : 'Add a place to cool off'}</h1>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="pn">Name</label>
          <input
            id="pn"
            type="text"
            required
            minLength={2}
            maxLength={80}
            placeholder="Main library, cooling center"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="pa">Address</label>
          <input
            id="pa"
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={f.address}
            onChange={(e) => setF({ ...f, address: e.target.value })}
          />
        </div>
        <div className="field">
          <span className="label">Entrance</span>
          <span className="hint" style={{ marginTop: 0 }}>
            Tap the map on the door people should use.
          </span>
          <LazyMap
            center={spot ?? { lat: block.lat, lon: block.lon }}
            pins={[]}
            picked={spot}
            onPick={(lat, lon) => setSpot({ lat, lon })}
            zoom={15}
            height={240}
            label="Pick the entrance"
          />
        </div>
        <div className="field">
          <label htmlFor="ph">Hours</label>
          <input
            id="ph"
            type="text"
            maxLength={80}
            placeholder="Mon to Sat, 10 am to 6 pm"
            value={f.hours}
            onChange={(e) => setF({ ...f, hours: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="pt">Good to know</label>
          <textarea
            id="pt"
            maxLength={200}
            placeholder="Free water; wheelchair ramp at the side; pets in carriers"
            value={f.note}
            onChange={(e) => setF({ ...f, note: e.target.value })}
          />
        </div>
        <ErrorLine message={error} />
        <div className="actions">
          <button type="submit" disabled={busy}>
            {busy ? 'Saving…' : existing ? 'Save changes' : 'Add the place'}
          </button>
          <Link className="button quiet" to={back}>
            Cancel
          </Link>
          {existing && (
            <button type="button" className="link" onClick={remove} disabled={busy} style={{ marginLeft: 'auto' }}>
              Remove
            </button>
          )}
        </div>
      </form>
    </Page>
  )
}
