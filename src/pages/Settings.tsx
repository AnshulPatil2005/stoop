import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine } from '../components/bits'
import { backend, explain } from '../lib/backend'
import { formatTemp, parseTempInput, toF } from '../lib/forecast'
import { hourLabel } from '../lib/time'
import { useBlockCtx } from '../lib/blockContext'

export default function Settings() {
  const { data, isCaptain, reload } = useBlockCtx()
  const { block } = data
  const navigate = useNavigate()
  const show = (c: number) => String(Math.round(block.units === 'F' ? toF(c) : c))
  const [name, setName] = useState(block.name)
  const [units, setUnits] = useState(block.units)
  const [day, setDay] = useState(show(Number(block.feels_like_threshold_c)))
  const [night, setNight] = useState(show(Number(block.night_threshold_c)))
  const [hour, setHour] = useState(block.check_by_hour)
  const [emergency, setEmergency] = useState(block.emergency_number)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!isCaptain) return <Page><p>Only captains change a block's settings.</p></Page>

  async function save(e: React.FormEvent) {
    e.preventDefault()
    // The inputs are in the units shown when the page opened.
    const dayC = parseTempInput(day, block.units)
    const nightC = parseTempInput(night, block.units)
    if (dayC == null || nightC == null) return setError('Both thresholds need a number.')
    setBusy(true)
    setError(null)
    setMsg(null)
    const { error: err } = await backend()
      .from('blocks')
      .update({
        name: name.trim(),
        units,
        feels_like_threshold_c: Math.round(dayC * 10) / 10,
        night_threshold_c: Math.round(nightC * 10) / 10,
        check_by_hour: hour,
        emergency_number: emergency.trim(),
      })
      .eq('id', block.id)
      .select('id')
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't save. Thresholds must be sensible: a feels-like line between 20 and 50°C, a night line between 15 and 35°C."))
    setMsg('Saved.')
    await reload()
  }

  async function remove() {
    if (!confirm(`Delete ${block.name}, its neighbors, volunteers and every round? This can't be undone.`)) return
    const { error: err } = await backend().from('blocks').delete().eq('id', block.id).select('id')
    if (err) return setError(explain(err))
    navigate('/blocks')
  }

  return (
    <Page narrow>
      <h1>Settings</h1>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="n">Block name</label>
          <input id="n" type="text" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <fieldset>
          <legend>When a round opens</legend>
          <p className="small muted">
            Use your health department's heat-alert levels if it publishes them. The defaults are a feels-like high of{' '}
            {formatTemp(32, block.units)} and a night that stays at {formatTemp(24, block.units)} or warmer; hot-climate
            blocks usually set them higher.
          </p>
          <div className="inline">
            <div className="field">
              <label htmlFor="d">Feels-like high, °{block.units}</label>
              <input id="d" type="number" inputMode="decimal" required value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="nt">Night low, °{block.units}</label>
              <input id="nt" type="number" inputMode="decimal" required value={night} onChange={(e) => setNight(e.target.value)} />
            </div>
          </div>
        </fieldset>
        <div className="field">
          <label htmlFor="h">Everyone reached by</label>
          <select id="h" value={hour} onChange={(e) => setHour(Number(e.target.value))} style={{ maxWidth: '10rem' }}>
            {Array.from({ length: 13 }, (_, i) => i + 8).map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
          <span className="hint">
            Before the hottest part of the day. If a round opens later than that, the deadline is three hours after it
            opens. Late first knocks go to the backup.
          </span>
        </div>
        <div className="inline">
          <div className="field">
            <label htmlFor="u">Temperatures in</label>
            <select id="u" value={units} onChange={(e) => setUnits(e.target.value as 'C' | 'F')}>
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
        <p className="small muted">Time zone: {block.timezone}.</p>
        <ErrorLine message={error} />
        {msg && <p className="small">{msg}</p>}
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save settings'}
        </button>
      </form>
      <hr />
      <p className="small">
        <button className="link" onClick={remove}>
          Delete this block
        </button>
      </p>
    </Page>
  )
}
