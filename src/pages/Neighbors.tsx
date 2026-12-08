import { useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { LazyMap, type Pin } from '../components/bits'
import { riskLabel, riskLevel, riskScore } from '../lib/risk'
import { useBlockCtx } from '../lib/blockContext'

export default function Neighbors() {
  const { data, isCaptain } = useBlockCtx()
  const { block, residents } = data
  const navigate = useNavigate()
  const [params] = useSearchParams()

  const sorted = useMemo(
    () =>
      [...residents].sort(
        (a, b) =>
          Number(b.active) - Number(a.active) ||
          riskScore(b.risk_factors) - riskScore(a.risk_factors) ||
          a.full_name.localeCompare(b.full_name),
      ),
    [residents],
  )
  const pins: Pin[] = useMemo(
    () =>
      sorted
        .filter((r) => r.active)
        .map((r) => ({ id: r.id, lat: r.lat, lon: r.lon, label: r.full_name.split(' ').slice(-1)[0] })),
    [sorted],
  )

  if (!isCaptain) {
    return (
      <Page>
        <p>Only captains see the list of neighbors.</p>
      </Page>
    )
  }

  return (
    <Page>
      <h1>Neighbors on the list</h1>
      {params.get('first') === '1' && residents.length === 0 && (
        <div className="notice">
          <span className="lead">Your block is set up.</span>
          <p>
            Now add the people who should get a knock on hot days. Ask each one first, in person or through family, and
            note how they agreed. Volunteers will only ever see a neighbor while a round is open and only if they're
            matched with them.
          </p>
        </div>
      )}
      <div className="actions">
        <Link className="button" to="new">
          Add a neighbor
        </Link>
      </div>
      {sorted.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <>
          <table className="ledger stack">
            <thead>
              <tr>
                <th scope="col">Neighbor</th>
                <th scope="col">Risk</th>
                <th scope="col">Reach them by</th>
                <th scope="col">
                  <span className="sr">Edit</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'muted'}>
                  <td>
                    <strong>{r.full_name}</strong>
                    {!r.active && ' (paused)'}
                    <div className="small muted">{r.address}</div>
                  </td>
                  <td className="small">
                    <span className={`st ${riskLevel(r.risk_factors) === 'high' ? 'st-urgent' : 'st-wait'}`}>
                      {riskLevel(r.risk_factors)}
                    </span>
                    <div className="muted">{r.risk_factors.map(riskLabel).join(', ') || 'None noted'}</div>
                  </td>
                  <td className="small">
                    {r.contact_pref === 'call' ? 'Phone' : r.contact_pref === 'either' ? 'Door or phone' : 'Door'}
                    {r.phone && <div className="muted">{r.phone}</div>}
                  </td>
                  <td>
                    <Link to={r.id}>Edit</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <LazyMap
            center={{ lat: block.lat, lon: block.lon }}
            pins={pins}
            onPinClick={(id) => navigate(id)}
            height={320}
            label="Map of neighbors on the list"
          />
          <p className="small muted">
            The order above is the order they're knocked on: whoever is at most risk first. Weights: living alone and no
            working AC count most; age 75+, heat-sensitive medication, heart, lung or kidney conditions and memory
            difficulties next.
          </p>
        </>
      )}
    </Page>
  )
}
