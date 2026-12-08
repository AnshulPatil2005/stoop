import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import PushToggle from '../components/PushToggle'
import { ErrorLine, LazyMap, Outlook, StatusWord, type Pin } from '../components/bits'
import { backend, explain, type Member, type Progress, type Round } from '../lib/backend'
import { backupIsOpen, buildBoard, isUrgent, type Row } from '../lib/board'
import { formatTemp } from '../lib/forecast'
import { notifyRoundOpened } from '../lib/push'
import { riskLevel } from '../lib/risk'
import { clock, dayAndClock, relative } from '../lib/time'
import { useBlockCtx } from '../lib/blockContext'

const TRIGGER_TEXT: Record<Round['trigger'], string> = {
  hot_day: 'opened by the forecast',
  hot_night: 'opened by the forecast',
  both: 'opened by the forecast',
  manual: 'opened by a captain',
  drill: 'drill',
}

export default function Today() {
  const { data, isCaptain, now, reload } = useBlockCtx()
  const { block, current, me, members, residents, assignments, checkins, rounds, progress } = data
  const [params] = useSearchParams()

  const rows = useMemo(
    () => (current ? buildBoard(current, residents, assignments, checkins, now) : []),
    [current, residents, assignments, checkins, now],
  )
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.display_name])), [members])
  const past = rounds.filter((r) => r.id !== current?.id)

  return (
    <Page>
      {block.is_demo && !current && <DemoIntro welcome={params.get('welcome') === '1'} blockId={block.id} onStarted={reload} />}

      {current ? (
        <>
          <section className="round-open" aria-live="polite">
            <span className="kicker">
              Heat round open, {TRIGGER_TEXT[current.trigger]} · {dayAndClock(current.opened_at, block.timezone)}
            </span>
            <h1>{current.reason}</h1>
            <p>
              First knocks are due by <strong>{clock(current.check_by, block.timezone)}</strong> (
              {relative(current.check_by, now)}). The people knocking can see their neighbors' details until{' '}
              {clock(current.ends_at, block.timezone)}.
            </p>
            {progress && <ProgressLine p={progress} />}
          </section>

          {me && <MyKnocks rows={rows} me={me} blockId={block.id} />}

          {isCaptain && (
            <CaptainBoard
              rows={rows}
              memberName={memberName}
              timezone={block.timezone}
              units={block.units}
              center={{ lat: block.lat, lon: block.lon }}
              me={me}
              roundId={current.id}
              onChanged={reload}
            />
          )}
        </>
      ) : (
        <>
          <h1>{block.name}</h1>
          <h2 style={{ marginTop: '1rem' }}>Today</h2>
          <Outlook
            lat={block.lat}
            lon={block.lon}
            units={block.units}
            feelsLikeThresholdC={Number(block.feels_like_threshold_c)}
            nightThresholdC={Number(block.night_threshold_c)}
          />
          {isCaptain && <SetupHints data={data} />}
          {isCaptain && !block.is_demo && <ManualRound blockId={block.id} onOpened={reload} />}
          {!isCaptain && (
            <p className="muted">
              Nothing to do today. When a round opens, the neighbor{' '}
              you're matched with will appear here, with their address and how to reach them.
            </p>
          )}
        </>
      )}

      <PushToggle heading="Alerts on this device" />

      {past.length > 0 && (
        <>
          <h2>Past rounds</h2>
          <ul className="rows">
            {past.slice(0, 10).map((r) => (
              <li key={r.id}>
                <div className="row-head">
                  <span className="grow">
                    {dayAndClock(r.opened_at, block.timezone)}: {r.reason}
                  </span>
                  <Link to={`/b/${block.id}/rounds/${r.id}`}>Report</Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Page>
  )
}

function ProgressLine({ p }: { p: Progress }) {
  const reached = p.ok + p.needs_help + p.emergency
  const parts = [`${reached} of ${p.total} neighbors reached`]
  if (p.needs_help) parts.push(`${p.needs_help} need${p.needs_help === 1 ? 's' : ''} help`)
  if (p.emergency) parts.push(`${p.emergency} emergency`)
  if (p.no_answer) parts.push(`${p.no_answer} no answer`)
  if (p.overdue) parts.push(`${p.overdue} overdue`)
  if (p.waiting) parts.push(`${p.waiting} still to knock`)
  const bad = p.emergency + p.no_answer + p.overdue > 0
  return <p className={bad ? 'error' : ''}>{parts.join(' · ')}.</p>
}

function MyKnocks({ rows, me, blockId }: { rows: Row[]; me: Member; blockId: string }) {
  const { data, now } = useBlockCtx()
  // The database already hides a plain volunteer's backup neighbors until the
  // gate opens. A captain can read the whole block, so the same rule is
  // applied here: a captain who also knocks sees their list as a volunteer would.
  const captain = me.role === 'captain'
  const firsts = rows.filter((r) => r.primary?.member_id === me.id)
  const backups = rows.filter((r) => r.backup?.member_id === me.id && r.primary?.member_id !== me.id)
  const visibleBackups = backups.filter((r) => backupIsOpen(r, now))
  // A volunteer can't tell whether a hidden neighbor was reached; a captain can.
  const hiddenBackups = captain
    ? backups.filter((r) => !backupIsOpen(r, now) && r.status === 'waiting').length
    : data.assignments.filter(
        (a) => a.member_id === me.id && a.rank === 2 && !firsts.some((r) => r.resident.id === a.resident_id),
      ).length - visibleBackups.length
  const ordered = [...visibleBackups, ...firsts]

  if (ordered.length === 0 && hiddenBackups === 0) {
    if (data.me?.role === 'captain') return null
    return (
      <p className="muted">
        You have no neighbors on this round. You may be marked unavailable, or there are more volunteers than
        neighbors. Your captain can see the whole block.
      </p>
    )
  }

  return (
    <section>
      <h2>Your knocks</h2>
      <ul className="rows">
        {ordered.map((r) => {
          const asBackup = r.primary?.member_id !== me.id
          const done = r.latest && r.latest.outcome !== 'no_answer'
          return (
            <li key={r.resident.id} className={!done && (asBackup || isUrgent(r.status)) ? 'urgent' : ''}>
              <div className="row-head">
                <span className="grow">
                  <strong>{r.resident.full_name}</strong> · {r.resident.address}
                </span>
                <StatusWord status={r.status} />
              </div>
              {asBackup && !done && (
                <p className="error small" style={{ margin: '0.3rem 0' }}>
                  You're the backup: the first knock {r.latest?.outcome === 'no_answer' ? 'found nobody home' : 'is overdue'}.
                  Please go now.
                </p>
              )}
              {asBackup && !done && r.latest?.note && (
                <p className="small" style={{ margin: '0.2rem 0' }}>
                  Their note: "{r.latest.note}"
                </p>
              )}
              <p className="small muted" style={{ margin: '0.2rem 0 0.4rem' }}>
                {r.resident.contact_pref === 'call' ? 'Prefers a call' : r.resident.contact_pref === 'either' ? 'Knock or call' : 'Knock'}
                {r.resident.access_notes ? ` · ${r.resident.access_notes}` : ''}
              </p>
              <Link className={`button${done ? ' quiet' : asBackup ? ' danger' : ''}`} to={`/b/${blockId}/knock/${r.resident.id}`}>
                {done ? 'Add another check-in' : 'Check in'}
              </Link>
            </li>
          )
        })}
      </ul>
      {hiddenBackups > 0 && (
        <p className="small muted">
          You're also the backup for {hiddenBackups} neighbor{hiddenBackups === 1 ? '' : 's'}
          {captain ? " whose first knock isn't due yet" : ''}. If a first knock is late or finds nobody home, that
          neighbor appears here{captain ? '' : " and this phone buzzes (if alerts are on). Until then, you can't see who they are"}.
        </p>
      )}
    </section>
  )
}

function CaptainBoard(props: {
  rows: Row[]
  memberName: Map<string, string>
  timezone: string
  units: 'C' | 'F'
  center: { lat: number; lon: number }
  me: Member | null
  roundId: string
  onChanged: () => Promise<void>
}) {
  const { rows, memberName, timezone, units, center, roundId, onChanged } = props
  const [ending, setEnding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pins: Pin[] = useMemo(
    () =>
      rows.map((r) => ({
        id: r.resident.id,
        lat: r.resident.lat,
        lon: r.resident.lon,
        label: r.resident.full_name.split(' ').slice(-1)[0],
        tone: isUrgent(r.status) ? 'urgent' : r.status === 'ok' ? 'done' : 'plain',
        title: `${r.resident.full_name}: ${r.status}`,
      })),
    [rows],
  )

  async function endRound() {
    if (!confirm('End this round now? Volunteers will stop seeing their neighbors\' details at once.')) return
    setEnding(true)
    const { error: err } = await backend().rpc('close_round', { p_round: roundId })
    setEnding(false)
    if (err) return setError(explain(err))
    await onChanged()
  }

  return (
    <section>
      <h2>The whole block</h2>
      <table className="ledger stack">
        <thead>
          <tr>
            <th scope="col">Neighbor</th>
            <th scope="col">Status</th>
            <th scope="col">First knock</th>
            <th scope="col">Backup</th>
            <th scope="col">Latest</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.resident.id} className={isUrgent(r.status) ? 'urgent' : ''}>
              <td>
                <strong>{r.resident.full_name}</strong>
                <div className="small muted">
                  {r.resident.address} · {riskLevel(r.resident.risk_factors)} risk
                </div>
              </td>
              <td>
                <StatusWord status={r.status} />
              </td>
              <td>{r.primary ? memberName.get(r.primary.member_id) ?? '?' : '–'}</td>
              <td>{r.backup ? memberName.get(r.backup.member_id) ?? '?' : '–'}</td>
              <td className="small">
                {r.latest ? (
                  <>
                    {clock(r.latest.at, timezone)}
                    {r.latest.member_id ? `, ${memberName.get(r.latest.member_id) ?? ''}` : ''}
                    {r.latest.indoor_temp_c != null && ` · ${formatTemp(Number(r.latest.indoor_temp_c), units)} inside`}
                    {r.latest.has_water === false && ' · no water'}
                    {r.latest.note && <div className="muted">{r.latest.note}</div>}
                  </>
                ) : (
                  <span className="muted">Nothing yet</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.some((r) => r.status === 'unassigned') && (
        <p className="small error">
          Some neighbors have nobody assigned: there were no available volunteers. Call them yourself, or ask a
          volunteer to mark themselves available.
        </p>
      )}
      <LazyMap center={center} pins={pins} height={340} label="Map of the round" />
      <ErrorLine message={error} />
      <div className="actions no-print">
        <Link className="button quiet" to={`rounds/${roundId}`}>
          Round report so far
        </Link>
        <button className="quiet" onClick={endRound} disabled={ending}>
          {ending ? 'Ending…' : 'End the round now'}
        </button>
      </div>
    </section>
  )
}

function SetupHints({ data }: { data: ReturnType<typeof useBlockCtx>['data'] }) {
  const knockers = data.members.filter((m) => m.available).length
  const neighbors = data.residents.filter((r) => r.active).length
  if (neighbors > 0 && knockers > 1) {
    return (
      <p className="muted">
        {neighbors} neighbor{neighbors === 1 ? '' : 's'} on the list, {knockers} volunteer{knockers === 1 ? '' : 's'}{' '}
        available. You're set: the forecast will open the next round.
      </p>
    )
  }
  return (
    <div className="notice">
      <span className="lead">Getting the block ready</span>
      <ol>
        <li className={neighbors > 0 ? 'muted' : ''}>
          <Link to={`/b/${data.block.id}/neighbors/new`}>Add the neighbors</Link> who agreed to be checked on
          {neighbors > 0 ? ` (${neighbors} so far)` : ''}.
        </li>
        <li className={knockers > 1 ? 'muted' : ''}>
          <Link to={`/b/${data.block.id}/people`}>Invite a few neighbors to knock</Link> with your block's code,{' '}
          <span className="mono">{data.block.invite_code}</span>.
        </li>
        <li>That's it. Rounds open by themselves when the forecast crosses your block's line.</li>
      </ol>
    </div>
  )
}

function ManualRound({ blockId, onOpened }: { blockId: string; onOpened: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error: err } = await backend().rpc('open_round', {
      p_block: blockId,
      p_trigger: 'manual',
      p_reason: reason,
    })
    setBusy(false)
    if (err) return setError(explain(err, "Couldn't open the round."))
    void notifyRoundOpened(data as string)
    setOpen(false)
    await onOpened()
  }

  if (!open) {
    return (
      <p className="small">
        A power cut, a broken building cooler, a heat warning the forecast missed?{' '}
        <button className="link" onClick={() => setOpen(true)}>
          Open a round by hand
        </button>
        .
      </p>
    )
  }
  return (
    <form onSubmit={submit} className="notice">
      <span className="lead">Open a round by hand</span>
      <p className="small">
        Opening a round shows each volunteer the neighbors they're matched with, until tonight. Everyone on the block
        can see that you opened it, and why.
      </p>
      <div className="field">
        <label htmlFor="why">Why?</label>
        <input
          id="why"
          type="text"
          required
          minLength={4}
          maxLength={300}
          placeholder="Power is out on the whole block and it's 98°F"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <ErrorLine message={error} />
      <div className="actions">
        <button type="submit" className="danger" disabled={busy}>
          {busy ? 'Opening…' : 'Open the round'}
        </button>
        <button type="button" className="quiet" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function DemoIntro({ welcome, blockId, onStarted }: { welcome: boolean; blockId: string; onStarted: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function drill() {
    setBusy(true)
    setError(null)
    const { data, error: err } = await backend().rpc('start_drill', { p_block: blockId })
    if (err) {
      setBusy(false)
      return setError(explain(err, "Couldn't start the drill."))
    }
    void notifyRoundOpened(data as string)
    await onStarted()
    setBusy(false)
  }

  return (
    <div className="notice urgent">
      <span className="lead">{welcome ? 'Welcome to Palo Verde Court.' : 'Run a heat day.'}</span>
      <p>
        You're the captain of a made-up court in west Phoenix, and one of its five volunteers. The drill opens a heat
        round with the deadlines squeezed from hours into minutes. Then watch:
      </p>
      <ul>
        <li>the other four volunteers' check-ins arrive on the board over the next two minutes,</li>
        <li>one of them finds Mr. Okafor's door unanswered, and his address appears on your list, because you're his backup,</li>
        <li>and you knock: record what you find, and see what the app tells you to do.</li>
      </ul>
      <ErrorLine message={error} />
      <div className="actions">
        <button className="danger" onClick={drill} disabled={busy}>
          {busy ? 'Opening the round…' : 'Run the drill'}
        </button>
        <span className="small muted">Turn on alerts below first to get the buzz on your phone.</span>
      </div>
    </div>
  )
}
