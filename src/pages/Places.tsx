import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Page } from '../components/Shell'
import { LazyMap, type Pin } from '../components/bits'
import { directionsUrl } from '../lib/geo'
import { useBlockCtx } from '../lib/blockContext'

export default function Places() {
  const { data, isCaptain } = useBlockCtx()
  const { block, places } = data
  const navigate = useNavigate()

  const pins: Pin[] = useMemo(
    () => places.map((p) => ({ id: p.id, lat: p.lat, lon: p.lon, label: p.name, tone: 'place' as const })),
    [places],
  )

  return (
    <Page>
      <h1>Places to cool off</h1>
      <p className="muted">
        Where to take someone whose home is too hot: a cooling center, a library, a store with AC and somewhere to sit.
        The knock page shows each neighbor the one nearest their door.
      </p>
      {isCaptain && (
        <div className="actions">
          <Link className="button" to="new">
            Add a place
          </Link>
        </div>
      )}
      {places.length === 0 ? (
        <p className="muted">
          None yet.{' '}
          {isCaptain
            ? 'Your city or county usually publishes a list of cooling centers each summer; add the ones within reach.'
            : 'Your captain can add some.'}
        </p>
      ) : (
        <>
          <ul className="rows">
            {places.map((p) => (
              <li key={p.id}>
                <strong>{p.name}</strong>
                <div className="small">
                  {p.address}{' '}
                  <a href={directionsUrl(p)} target="_blank" rel="noreferrer">
                    Directions
                  </a>
                  {isCaptain && (
                    <>
                      {' · '}
                      <Link to={p.id}>Edit</Link>
                    </>
                  )}
                </div>
                {p.hours && <div className="small muted">{p.hours}</div>}
                {p.note && <div className="small muted">{p.note}</div>}
              </li>
            ))}
          </ul>
          <LazyMap
            center={{ lat: block.lat, lon: block.lon }}
            pins={pins}
            onPinClick={isCaptain ? (id) => navigate(id) : undefined}
            height={300}
            label="Map of places to cool off"
          />
        </>
      )}
      <p className="small muted">
        Check the hours before a heat wave, not during one. Many places stretch their hours under a heat warning, and
        some close on Sundays.
      </p>
    </Page>
  )
}
