import { Page } from '../components/Shell'

const POLICY = `create policy residents_select on public.residents
  for select to authenticated using (
    block_id in (select private.my_captain_block_ids())
    or id in (select private.my_open_resident_ids())
  );

-- my_open_resident_ids(): the neighbors assigned to the caller
-- in a round that is open right now
where m.user_id = auth.uid()
  and r.closed_at is null
  and now() >= r.opened_at and now() < r.ends_at
  and ( a.rank = 1                          -- first knock
        or <the backup has checked in>      -- they've been there
        or coalesce(<latest check-in is 'no_answer'>,
                    now() >= a.visible_from) )  -- nobody reached them,
                                                -- and it's overdue`

export default function Privacy() {
  return (
    <Page narrow>
      <span className="kicker">How privacy works</span>
      <h1>The database decides who sees an address, and the weather opens the door.</h1>
      <p>
        A heat-wave check-in list is a list of older people who live alone, with their addresses, phone numbers and
        health conditions. It must not leak to a curious volunteer, a stolen phone, or a scammer who joined the block.
      </p>
      <p>
        So in Stoop, hiding it isn't the app's job. The rule lives in the database as row level security, and every
        request runs as the person who sent it. A volunteer's phone can ask for every neighbor on the block; the database
        returns only the rows the rule allows:
      </p>
      <ol className="steps">
        <li>
          <strong>Captains</strong> see the list for their block. They add people only with consent, and record how it
          was given.
        </li>
        <li>
          <strong>A volunteer sees nobody</strong> until a heat round is open on their block. A round is opened by the
          forecast (a scheduled job, the only thing allowed to open a forecast round) or by a captain who has to say why.
          Everyone on the block can see who opened it.
        </li>
        <li>
          <strong>During a round</strong>, a volunteer sees only the neighbors they're matched with as first knock.
        </li>
        <li>
          <strong>A backup</strong> sees their neighbor only if the first knock is overdue or found nobody home, and
          nobody has reached them since. If the first volunteer gets through on a second try, the neighbor drops out of
          the backup's view again. The backup can read the first volunteer's note, so they know what they're walking into.
        </li>
        <li>
          <strong>When the round ends</strong>, at night or when a captain closes it, the rows disappear from volunteers'
          view again. Their own check-ins stay theirs.
        </li>
      </ol>
      <h2>The rule itself</h2>
      <pre className="small" style={{ overflowX: 'auto', borderLeft: '3px solid var(--ink)', paddingLeft: '0.8rem' }}>
        {POLICY}
      </pre>
      <h2>How it's tested</h2>
      <p>
        A script signs up a captain, two volunteers, an outsider and a signed-out visitor, and checks 27 things through
        the same API the app uses: nobody but the captain sees anyone before a round; a captain can't fake a forecast
        round; each volunteer sees only their own neighbor during one; a backup can't check in early; "no answer" opens
        the neighbor to the backup, along with the first volunteer's note; once someone reaches a neighbor, their backup
        can no longer see them, their check-ins, or record one; volunteers see street-wide counts, not other people's
        neighbors; nobody can make themselves captain; and when the round closes, everyone but the captain sees nobody
        again.
      </p>
      <h2>What else we don't keep</h2>
      <ul>
        <li>No tracking, no ads, no analytics.</li>
        <li>A volunteer's start point is visible only to captains, and only used for matching.</li>
        <li>Neighbors don't need an account, a phone or an email.</li>
        <li>Demo blocks are deleted after three days.</li>
      </ul>
    </Page>
  )
}
