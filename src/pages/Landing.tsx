import { Link } from 'react-router-dom'
import { Page } from '../components/Shell'
import { ErrorLine } from '../components/bits'
import { useStartDemo } from '../lib/demo'
import { useSession } from '../lib/sessionContext'

export default function Landing() {
  const { user } = useSession()
  const demo = useStartDemo()

  return (
    <Page>
      <span className="kicker">For streets, buildings and mobile-home parks</span>
      <h1>When the heat comes, every door gets a knock.</h1>
      <p className="lede">
        Most people who die in a heat wave die at home, alone, behind a door nobody knocked on. Stoop turns a
        street's good intentions into a plan that runs itself: the forecast opens a round, every neighbor at risk gets a
        volunteer who lives a short walk away, and nobody's address is shown to anyone until it is needed.
      </p>

      <div className="actions">
        <button onClick={demo.start} disabled={demo.busy}>
          {demo.busy ? 'Setting up the demo…' : 'Try a heat day in two minutes'}
        </button>
        {user ? (
          <Link className="button quiet" to="/blocks">
            Your blocks
          </Link>
        ) : (
          <Link className="button quiet" to="/signin?mode=signup">
            Start a block
          </Link>
        )}
      </div>
      <ErrorLine message={demo.error} />
      <p className="small muted">
        The demo signs you in to a throwaway account and gives you a made-up court in Phoenix with eight neighbors and
        four volunteers. No email needed.
      </p>

      <hr />

      <div className="cols">
        <section>
          <h2 style={{ marginTop: 0 }}>How a heat round works</h2>
          <ol className="steps">
            <li>
              <strong>The forecast opens it.</strong> Every six hours Stoop checks each block's forecast. When the
              feels-like high crosses the block's line, or the night doesn't cool down, a round opens before anyone has
              to remember.
            </li>
            <li>
              <strong>Everyone gets their people.</strong> Each neighbor on the list, highest risk first, is matched to
              the nearest volunteer with room, plus a backup. Phones buzz.
            </li>
            <li>
              <strong>Knock, then a thirty-second check-in.</strong> Answered? Indoor temperature, AC, water, warning
              signs. Heat-stroke signs turn into the first-aid steps and a call button; a hot home gets the nearest
              place to cool off. It works with no signal in the stairwell, and in Spanish at the door.
            </li>
            <li>
              <strong>Nobody falls through.</strong> No answer, or a knock not done by the deadline, hands that neighbor
              to their backup and flags the captain.
            </li>
          </ol>
        </section>
        <section>
          <h2 style={{ marginTop: 0 }}>Addresses stay locked until the heat comes</h2>
          <p>
            A list of older people who live alone, with their addresses, is exactly what a scammer wants. So the
            volunteers on a block can't read it. The database itself, not the app, decides:
          </p>
          <ul>
            <li>a volunteer sees a neighbor only while a heat round is open,</li>
            <li>only if they are assigned to that neighbor,</li>
            <li>a backup only if the first knock is late or finds nobody home, and nobody has reached them since,</li>
            <li>and when the round ends, the address disappears again.</li>
          </ul>
          <p>
            <Link to="/privacy">How that works, and how it's tested</Link>
          </p>
        </section>
      </div>

      <hr />

      <h2 style={{ marginTop: 0 }}>Who it's for</h2>
      <p>
        A <strong>block captain</strong>: the tenant-association lead, the church volunteer, the building manager, the
        neighbor everyone already calls. They add the people who agreed to be checked on, and invite a handful of
        neighbors to knock. On a hot morning they watch one page fill in instead of making twenty phone calls.
      </p>
      <p>
        And the <strong>neighbor behind the door</strong>, who doesn't need an app, a phone, or a smart thermostat. Just
        someone who knows to come by.
      </p>

      <p className="figure-note">
        In British Columbia's 2021 heat dome, 619 people died of the heat. 98 percent died indoors and 56 percent lived
        alone (BC Coroners Service, 2022). Maricopa County, Arizona recorded 645 heat deaths in 2023, about a quarter of
        them indoors, most with air conditioning that wasn't working (Maricopa County Public Health).
      </p>
    </Page>
  )
}
