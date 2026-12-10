import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine, StatusWord } from '../components/bits'
import { backend, explain, type Assignment, type Checkin, type Round } from '../lib/backend'
import { buildBoard, sentLateMinutes, summarize } from '../lib/board'
import { formatTemp } from '../lib/forecast'
import { clock, longDate, minutesText } from '../lib/time'
import { useBlockCtx } from '../lib/blockContext'

// What happened in one round, in a form a captain can print and hand to a
// council member, a funder, or the next captain.
export default function Report() {
  const { roundId } = useParams()
  const { data, isCaptain } = useBlockCtx()
  const { block, residents, members } = data
  const [round, setRound] = useState<Round | null>(null)
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [checkins, setCheckins] = useState<Checkin[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!roundId) return
    const db = backend()
    Promise.all([
      db.from('rounds').select('*').eq('id', roundId).maybeSingle(),
      db.from('assignments').select('*').eq('round_id', roundId),
      db.from('checkins').select('*').eq('round_id', roundId).order('at'),
    ]).then(([r, a, c]) => {
      const err = r.error ?? a.error ?? c.error
      if (err) setError(explain(err, "Couldn't load the round."))
      setRound((r.data as Round) ?? null)
      setAssignments((a.data ?? []) as Assignment[])
      setCheckins((c.data ?? []) as Checkin[])
      setLoading(false)
    })
  }, [roundId])

  const [now] = useState(() => new Date())
  const rows = useMemo(
    () => (round ? buildBoard(round, residents, assignments, checkins, now) : []),
    [round, residents, assignments, checkins, now],
  )
  const summary = useMemo(() => (round ? summarize(round, rows) : null), [round, rows])
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.display_name])), [members])

  if (loading) return <Page><p className="muted">Loading the report…</p></Page>
  if (!round || !summary) return <Page><ErrorLine message={error ?? 'No such round on this block.'} /></Page>

  const ended = round.closed_at ?? (new Date(round.ends_at) < now ? round.ends_at : null)

  return (
    <Page>
      <span className="kicker">Round report · {block.name}</span>
      <h1>{longDate(round.opened_at, block.timezone)}</h1>
      <p>{round.reason}</p>
      <dl className="facts">
        <dt>Opened</dt>
        <dd>
          {clock(round.opened_at, block.timezone)}
          {round.trigger === 'manual' ? ' by a captain' : round.trigger === 'drill' ? ' (drill)' : ' by the forecast'}
        </dd>
        <dt>First knocks due</dt>
        <dd>{clock(round.check_by, block.timezone)}</dd>
        <dt>{ended ? 'Ended' : 'Ends'}</dt>
        <dd>{clock(ended ?? round.ends_at, block.timezone)}</dd>
      </dl>

      {isCaptain ? (
        <>
          <h2>In short</h2>
          <p>
            <strong>
              {summary.reached} of {summary.total} neighbors were reached
            </strong>
            , {summary.reachedByDeadline} of them by the {clock(round.check_by, block.timezone)} deadline.
            {summary.medianMinutesToContact != null &&
              ` Half were reached within ${minutesText(summary.medianMinutesToContact)} of the round opening; the last after ${minutesText(summary.slowestMinutesToContact ?? 0)}.`}
            {summary.needHelp > 0 && ` ${summary.needHelp} needed help.`}
            {summary.emergencies > 0 && ` ${summary.emergencies} ${summary.emergencies === 1 ? 'was an emergency' : 'were emergencies'}.`}
            {summary.stillMissing > 0 ? (
              <strong className="error"> {summary.stillMissing} were never reached.</strong>
            ) : (
              ' Nobody was missed.'
            )}
          </p>
          {summary.indoorReadings > 0 && (
            <p>
              Volunteers took {summary.indoorReadings} indoor temperature reading{summary.indoorReadings === 1 ? '' : 's'}.
              The hottest home was {summary.hottestIndoorName}'s at{' '}
              <strong>{formatTemp(summary.hottestIndoorC!, block.units)}</strong>.
            </p>
          )}

          <h2>Neighbor by neighbor</h2>
          <table className="ledger stack">
            <thead>
              <tr>
                <th scope="col">Neighbor</th>
                <th scope="col">Outcome</th>
                <th scope="col">First reached</th>
                <th scope="col">By</th>
                <th scope="col" className="num">Indoors</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const first = r.firstContact
                const after = first ? (new Date(first.at).getTime() - new Date(round.opened_at).getTime()) / 60000 : null
                const unanswered = checkins.filter((c) => c.resident_id === r.resident.id && c.outcome === 'no_answer').length
                return (
                  <tr key={r.resident.id} className={!first ? 'urgent' : ''}>
                    <td>
                      <strong>{r.resident.full_name}</strong>
                    </td>
                    <td>
                      <StatusWord status={r.status} />
                    </td>
                    <td className="small">
                      {first ? (
                        <>
                          {clock(first.at, block.timezone)} <span className="muted">(+{minutesText(after!)})</span>
                          {sentLateMinutes(first) != null && (
                            <div className="muted">No signal at the door; sent {minutesText(sentLateMinutes(first)!)} later</div>
                          )}
                        </>
                      ) : (
                        'Not reached'
                      )}
                      {unanswered > 0 && <div className="muted">{unanswered} unanswered knock{unanswered === 1 ? '' : 's'} first</div>}
                    </td>
                    <td className="small">{first?.member_id ? memberName.get(first.member_id) ?? '' : ''}</td>
                    <td className="num small">
                      {r.latest?.indoor_temp_c != null ? formatTemp(Number(r.latest.indoor_temp_c), block.units) : '–'}
                    </td>
                    <td className="small">{r.latest?.note ?? ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="actions no-print">
            <button className="quiet" onClick={() => window.print()}>
              Print or save as PDF
            </button>
            <Link to={`/b/${block.id}`}>Back to the block</Link>
          </div>
        </>
      ) : (
        <>
          <h2>Your check-ins</h2>
          {checkins.length === 0 ? (
            <p className="muted">You recorded none in this round.</p>
          ) : (
            <ul className="rows small">
              {checkins.map((c) => (
                <li key={c.id}>
                  {clock(c.at, block.timezone)}: {c.outcome.replace('_', ' ')}
                  {c.indoor_temp_c != null && `, ${formatTemp(Number(c.indoor_temp_c), block.units)} inside`}
                </li>
              ))}
            </ul>
          )}
          <p className="small muted">
            Neighbors' names are no longer shown to you now that the round has ended. Your captain has the full report.
          </p>
        </>
      )}
    </Page>
  )
}
