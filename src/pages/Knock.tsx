import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine, LazyMap, type Pin } from '../components/bits'
import { backend, explain, type Checkin, type CoolPlace, type Outcome } from '../lib/backend'
import { formatTemp, parseTempInput } from '../lib/forecast'
import { directionsUrl, formatDistance, nearest, walkMinutes } from '../lib/geo'
import { notifyCheckin } from '../lib/push'
import { enqueue, isNetworkFailure, type CheckinRow } from '../lib/outbox'
import { DANGEROUS_INDOOR_C, EXHAUSTION_STEPS, STROKE_STEPS, WARNING_SIGNS, assessSigns, indoorAdvice } from '../lib/heat'
import { doorstepPhrases } from '../lib/phrases'
import { riskLabel } from '../lib/risk'
import { clock } from '../lib/time'
import { useBlockCtx } from '../lib/blockContext'

const OUTCOMES: { key: Outcome; title: string; sub: string }[] = [
  { key: 'ok', title: "They're OK", sub: 'Answered, and doing alright' },
  { key: 'needs_help', title: 'They need something', sub: 'Water, a fan, a ride somewhere cool, a call to family' },
  { key: 'emergency', title: 'Emergency', sub: "Signs of heat stroke, or they can't be woken" },
  { key: 'no_answer', title: 'No answer', sub: 'Nobody came to the door or the phone' },
]

export default function Knock() {
  const { residentId } = useParams()
  const navigate = useNavigate()
  const { data, reload } = useBlockCtx()
  const { block, current, me, residents, checkins, places } = data
  const resident = residents.find((r) => r.id === residentId)

  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [method, setMethod] = useState<'knock' | 'call'>(resident?.contact_pref === 'call' ? 'call' : 'knock')
  const [temp, setTemp] = useState('')
  const [cooling, setCooling] = useState<Checkin['cooling']>(null)
  const [water, setWater] = useState<boolean | null>(null)
  const [signs, setSigns] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedEmergency, setSavedEmergency] = useState<'sent' | 'on_phone' | null>(null)

  const assessment = assessSigns(signs)
  const tempC = parseTempInput(temp, block.units)
  const advice = indoorAdvice(tempC)
  const previous = useMemo(
    () => checkins.filter((c) => c.resident_id === residentId).sort((a, b) => b.at.localeCompare(a.at)),
    [checkins, residentId],
  )
  const cool = useMemo(() => (resident ? nearest(resident, places) : null), [resident, places])
  const pins: Pin[] = useMemo(() => {
    if (!resident) return []
    const home: Pin = { id: resident.id, lat: resident.lat, lon: resident.lon, label: resident.full_name.split(' ').slice(-1)[0] }
    if (!cool) return [home]
    return [home, { id: cool.place.id, lat: cool.place.lat, lon: cool.place.lon, label: cool.place.name, tone: 'place' }]
  }, [resident, cool])

  if (!current) {
    return (
      <Page narrow>
        <h1>No round is open</h1>
        <p>Check-ins happen during a heat round. This one has ended, and its details are no longer shown.</p>
        <Link to={`/b/${block.id}`}>Back to the block</Link>
      </Page>
    )
  }
  if (!resident) {
    return (
      <Page narrow>
        <h1>You can't see this neighbor right now</h1>
        <p>
          A neighbor's details are shown only to the volunteers matched with them, while a round is open. If you're their
          backup, they appear if the first knock is late or finds nobody home, and disappear again once someone reaches them.
        </p>
        <Link to={`/b/${block.id}`}>Back to the block</Link>
      </Page>
    )
  }

  const effectiveOutcome: Outcome | null = outcome && outcome !== 'no_answer' && assessment === 'stroke' ? 'emergency' : outcome
  const call = `tel:${block.emergency_number.replace(/\s/g, '')}`
  const myName = me && me.display_name !== 'You' ? me.display_name.split(' ')[0] : null
  const phrases = doorstepPhrases(resident.language, { me: myName, place: cool?.place.name ?? null, number: block.emergency_number })

  function toggleSign(key: string) {
    setSigns((s) => (s.includes(key) ? s.filter((x) => x !== key) : [...s, key]))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!effectiveOutcome || !resident || !current) return setError('Choose what happened first.')
    if (temp.trim() && tempC == null) return setError('The indoor temperature should be a number.')
    setBusy(true)
    setError(null)
    const reached = effectiveOutcome !== 'no_answer'
    const row: Omit<CheckinRow, 'at'> = {
      round_id: current.id,
      block_id: block.id,
      resident_id: resident.id,
      member_id: me?.id ?? null,
      method,
      outcome: effectiveOutcome,
      indoor_temp_c: reached && tempC != null ? Math.round(tempC * 10) / 10 : null,
      cooling: reached ? cooling : null,
      has_water: reached ? water : null,
      warning_signs: reached ? signs : [],
      note: note.trim() || null,
    }
    const knockedAt = new Date().toISOString()
    // Online, the server stamps the time. With no signal, the check-in waits
    // on this phone with the time it happened, and is sent when signal returns.
    const res = await backend()
      .from('checkins')
      .insert(row)
      .select('id')
      .single()
      .then(
        (r) => r,
        () => ({ status: 0, data: null, error: null }),
      )
    setBusy(false)
    if (isNetworkFailure(res, navigator.onLine)) {
      enqueue(resident.full_name, { ...row, at: knockedAt })
      if (effectiveOutcome === 'emergency') setSavedEmergency('on_phone')
      else navigate(`/b/${block.id}`)
      return
    }
    if (res.error) return setError(explain(res.error, "Couldn't save the check-in."))
    if (effectiveOutcome !== 'ok' && res.data) void notifyCheckin((res.data as { id: string }).id)
    await reload()
    if (effectiveOutcome === 'emergency') setSavedEmergency('sent')
    else navigate(`/b/${block.id}`)
  }

  return (
    <Page narrow>
      <span className="kicker">
        {method === 'call' ? 'Call' : 'Knock'} · round open until {clock(current.ends_at, block.timezone)}
      </span>
      <h1>{resident.full_name}</h1>
      <dl className="facts">
        <dt>Address</dt>
        <dd>
          {resident.address}{' '}
          <a
            className="small"
            href={`https://www.google.com/maps/dir/?api=1&destination=${resident.lat},${resident.lon}`}
            target="_blank"
            rel="noreferrer"
          >
            Directions
          </a>
        </dd>
        <dt>Phone</dt>
        <dd>{resident.phone ? <a href={`tel:${resident.phone}`}>{resident.phone}</a> : 'No phone'}</dd>
        {resident.access_notes && (
          <>
            <dt>Good to know</dt>
            <dd>{resident.access_notes}</dd>
          </>
        )}
        {resident.emergency_contact && (
          <>
            <dt>Family or contact</dt>
            <dd>{resident.emergency_contact}</dd>
          </>
        )}
        {resident.risk_factors.length > 0 && (
          <>
            <dt>Why they're on the list</dt>
            <dd>{resident.risk_factors.map(riskLabel).join('; ')}</dd>
          </>
        )}
        {cool && (
          <>
            <dt>Nearest place to cool off</dt>
            <dd>
              <CoolPlaceLine place={cool.place} meters={cool.meters} units={block.units} />
            </dd>
          </>
        )}
      </dl>
      <LazyMap
        center={{ lat: resident.lat, lon: resident.lon }}
        pins={pins}
        height={200}
        label={cool ? `Map showing ${resident.full_name}'s home and ${cool.place.name}` : `Map showing ${resident.full_name}'s home`}
      />

      {phrases.length > 0 && (
        <details className="phrases" open>
          <summary>Say it in Spanish</summary>
          <p className="small muted">
            {resident.full_name.split(' ')[0]} is most at ease in Spanish. Read these aloud; what each one means is underneath.
          </p>
          <ul>
            {phrases.map((p) => (
              <li key={p.said}>
                <span lang="es" className="said">
                  {p.said}
                </span>
                <span className="meaning">{p.meaning}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {savedEmergency ? (
        <div className="notice urgent" role="alert">
          <span className="lead">
            {savedEmergency === 'sent'
              ? 'Saved. Your captain can see it now.'
              : "No signal, so it's saved on this phone and your captain hasn't seen it yet. A phone call still works: call now."}
          </span>
          <ol>
            {STROKE_STEPS.map((s) => (
              <li key={s}>{s.replace('{number}', block.emergency_number)}</li>
            ))}
          </ol>
          <div className="actions">
            <a className="button danger" href={call}>
              Call {block.emergency_number}
            </a>
            <Link className="button quiet" to={`/b/${block.id}`}>
              Back to the block
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={save}>
          <h2>What happened?</h2>
          <div className="outcomes" role="group" aria-label="What happened">
            {OUTCOMES.map((o) => (
              <button
                key={o.key}
                type="button"
                className={o.key === 'emergency' ? 'emergency' : ''}
                aria-pressed={outcome === o.key}
                onClick={() => setOutcome(o.key)}
              >
                {o.title}
                <span>{o.sub}</span>
              </button>
            ))}
          </div>

          {(effectiveOutcome === 'emergency') && (
            <div className="notice urgent" role="alert">
              <span className="lead">
                {assessment === 'stroke' && outcome !== 'emergency'
                  ? 'These are signs of heat stroke. This is an emergency.'
                  : 'Heat stroke is an emergency.'}
              </span>
              <ol>
                {STROKE_STEPS.map((s) => (
                  <li key={s}>{s.replace('{number}', block.emergency_number)}</li>
                ))}
              </ol>
              <a className="button danger" href={call}>
                Call {block.emergency_number}
              </a>
            </div>
          )}

          {outcome === 'no_answer' && (
            <div className="notice">
              <span className="lead">Before you go</span>
              <ul>
                {resident.phone && (
                  <li>
                    Call them: <a href={`tel:${resident.phone}`}>{resident.phone}</a>. They may not hear the door.
                  </li>
                )}
                <li>Look for signs they're inside: a TV on, a car outside, mail not picked up.</li>
                <li>
                  If you think they're inside and can't respond, call <a href={call}>{block.emergency_number}</a>. Don't
                  wait for the backup.
                </li>
              </ul>
              <p className="small">
                Saving "no answer" shows this neighbor to their backup right away and flags your captain.
              </p>
            </div>
          )}

          {outcome && (
            <fieldset>
              <legend>How did you check?</legend>
              <div className="radios">
                <label>
                  <input type="radio" name="method" checked={method === 'knock'} onChange={() => setMethod('knock')} />
                  Knocked
                </label>
                <label>
                  <input type="radio" name="method" checked={method === 'call'} onChange={() => setMethod('call')} />
                  Called
                </label>
              </div>
            </fieldset>
          )}

          {outcome && outcome !== 'no_answer' && (
            <>
              <fieldset>
                <legend>Warning signs</legend>
                <p className="small muted">Tick any you notice. Leave them all blank if they seem fine.</p>
                <div className="checks">
                  {WARNING_SIGNS.map((s) => (
                    <label key={s.key}>
                      <input type="checkbox" checked={signs.includes(s.key)} onChange={() => toggleSign(s.key)} />
                      {s.label}
                    </label>
                  ))}
                </div>
                {assessment === 'exhaustion' && (
                  <div className="notice" role="status">
                    <span className="lead">These can be heat exhaustion.</span>
                    <ol>
                      {EXHAUSTION_STEPS.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                    {cool && (
                      <p className="small">
                        Nearest place to cool off: <CoolPlaceLine place={cool.place} meters={cool.meters} units={block.units} />
                      </p>
                    )}
                  </div>
                )}
              </fieldset>

              <fieldset>
                <legend>Their home</legend>
                <div className="field">
                  <label htmlFor="t">Indoor temperature, °{block.units}</label>
                  <input
                    id="t"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    value={temp}
                    onChange={(e) => setTemp(e.target.value)}
                  />
                  <span className="hint">
                    Optional. Any thermometer will do. Cities have almost no record of how hot homes get in a heat wave;
                    this is how a block builds one.
                  </span>
                  {advice && <p className={tempC != null && tempC >= DANGEROUS_INDOOR_C ? 'error small' : 'small'}>{advice}</p>}
                  {cool && tempC != null && tempC >= DANGEROUS_INDOOR_C && (
                    <p className="small">
                      Nearest: <CoolPlaceLine place={cool.place} meters={cool.meters} units={block.units} />
                    </p>
                  )}
                </div>
                <span className="label">Cooling</span>
                <div className="radios" style={{ marginBottom: '0.9rem' }}>
                  {(
                    [
                      ['ac_working', 'AC working'],
                      ['fan_only', 'Fan only'],
                      ['none', 'Nothing'],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k}>
                      <input type="radio" name="cooling" checked={cooling === k} onChange={() => setCooling(k)} />
                      {label}
                    </label>
                  ))}
                </div>
                <span className="label">Cold water within reach?</span>
                <div className="radios">
                  <label>
                    <input type="radio" name="water" checked={water === true} onChange={() => setWater(true)} />
                    Yes
                  </label>
                  <label>
                    <input type="radio" name="water" checked={water === false} onChange={() => setWater(false)} />
                    No
                  </label>
                </div>
              </fieldset>
            </>
          )}

          {outcome && (
            <div className="field">
              <label htmlFor="note">Note for the captain</label>
              <textarea
                id="note"
                maxLength={500}
                placeholder={outcome === 'needs_help' ? 'What do they need?' : 'Anything the next person should know'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          )}

          <ErrorLine message={error} />
          <div className="actions">
            <button type="submit" className={effectiveOutcome === 'emergency' ? 'danger' : ''} disabled={busy || !outcome}>
              {busy ? 'Saving…' : 'Save check-in'}
            </button>
            <Link className="button quiet" to={`/b/${block.id}`}>
              Cancel
            </Link>
          </div>
        </form>
      )}

      {previous.length > 0 && (
        <>
          <h2>Earlier this round</h2>
          <ul className="rows small">
            {previous.map((c) => (
              <li key={c.id}>
                {clock(c.at, block.timezone)}: {OUTCOMES.find((o) => o.key === c.outcome)?.title}
                {c.indoor_temp_c != null && `, ${formatTemp(Number(c.indoor_temp_c), block.units)} inside`}
                {c.note && <div className="muted">{c.note}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  )
}

function CoolPlaceLine({ place, meters, units }: { place: CoolPlace; meters: number; units: 'C' | 'F' }) {
  const walk = walkMinutes(meters)
  return (
    <>
      <strong>{place.name}</strong>, {formatDistance(meters, units)}
      {walk != null && `, about ${walk} min on foot`}.{place.hours && ` ${place.hours}.`}{' '}
      <a className="small" href={directionsUrl(place, walk == null ? 'driving' : 'walking')} target="_blank" rel="noreferrer">
        Directions
      </a>
      {place.note && <span className="small muted" style={{ display: 'block' }}>{place.note}</span>}
    </>
  )
}
