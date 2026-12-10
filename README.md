# Stoop

[![check](https://github.com/AnshulPatil2005/stoop/actions/workflows/check.yml/badge.svg)](https://github.com/AnshulPatil2005/stoop/actions/workflows/check.yml)

Heat-wave check-ins between neighbors.

Most people who die in a heat wave die at home, alone, behind a door nobody
knocked on. In British Columbia's 2021 heat dome, 98 percent of the 619 people
who died of the heat died indoors and 56 percent lived alone (BC Coroners
Service, 2022). Plenty of streets would happily check on the older man in 3B.
What's missing is a plan that starts itself on the right morning, knows who
goes to which door, notices when a knock goes unanswered, and doesn't leave a
list of vulnerable people's addresses lying around the rest of the year.

Stoop is that plan:

1. **The forecast opens a round.** Every six hours a small scheduled function
   reads each block's forecast (Open-Meteo) in the block's local morning. If
   the feels-like high crosses the block's line, or the night didn't cool down,
   it opens a heat round. A captain can also open one by hand and has to say why.
2. **Everyone gets their people.** Each neighbor on the list, highest heat
   risk first, is matched to the nearest available volunteer who still has
   room, plus a backup. Phones buzz.
3. **Knock, then a thirty-second check-in.** If the neighbor is more at ease
   in Spanish, the volunteer gets the doorstep questions in Spanish to read
   aloud, with the English underneath. OK, needs something, emergency,
   or no answer. Indoor temperature, cooling, water, warning signs. Signs of
   heat stroke turn the form into the CDC's first-aid steps and a call button;
   a home that's too hot gets the nearest place to cool off, with its hours
   and walking directions. No signal on the fourth floor? The check-in waits on
   the phone with the time it really happened and sends itself when the
   signal comes back; the report notes which ones arrived late.
4. **Nobody falls through.** A "no answer", or a first knock not done by the
   deadline, sends that neighbor to their backup and flags the captain.
5. **The captain gets a board and a report.** A live board during the round,
   and afterwards a printable report: who was reached and how fast, who needed
   help, and how hot people's homes actually got.

Anyone can try it without an email: the landing page's "Try a heat day in two
minutes" button makes a throwaway account and a made-up court in Phoenix with
eight neighbors and four volunteers, and runs a drill whose deadlines are
minutes instead of hours.

## What it looks like

The captain's board two minutes into the demo drill: one neighbor's first
knock found nobody home, so he went to his backup (you), who found signs of
heat stroke. Two knocks are overdue.

<img src="docs/board.png" alt="The block's board during a drill: eight neighbors with their status, first knock, backup and latest check-in, and a map" width="720">

<table>
<tr>
<td width="50%"><img src="docs/heat-stroke.png" alt="The check-in form after ticking 'confused': it says these are signs of heat stroke, lists the first-aid steps and shows a Call 911 button"></td>
<td width="50%"><img src="docs/spanish.png" alt="Doorstep questions in Spanish with the English under each one"></td>
</tr>
<tr>
<td>Tick "confused" and the form becomes heat-stroke first aid with a call button.</td>
<td>For a neighbor more at ease in Spanish, the questions to read aloud.</td>
</tr>
</table>

<table>
<tr>
<td width="34%"><img src="docs/phone.png" alt="The volunteer's view on a phone: the round, and their own knocks"></td>
<td><img src="docs/report.png" alt="The round report: who was reached and how fast, who needed help, and indoor temperatures"></td>
</tr>
<tr>
<td>A volunteer's phone.</td>
<td>The report afterwards, ready to print.</td>
</tr>
</table>

## Addresses stay locked until the heat comes

A heat-wave check-in list is a list of older people who live alone, with their
addresses, phone numbers and health conditions. So in Stoop, hiding it isn't
the app's job. The rule lives in Postgres as row level security, and every
request runs as the person who sent it:

- captains see their block's list (and record how each person agreed to be on it);
- a volunteer sees nobody until a round is open on their block;
- during a round, a volunteer sees only the neighbors they're the first knock for;
- a backup sees their neighbor only if the first knock is overdue or found
  nobody home, and nobody has reached them since; they can read the first
  volunteer's note, so they know what they're walking into;
- when the round ends, the rows disappear from volunteers' view again.

The gate is `private.my_open_pairs()` in
[`migrations/20261209090500_backup_gate.sql`](migrations/20261209090500_backup_gate.sql).
Notifications never carry a name or address, since they show on lock screens.

[`scripts/check-privacy.mjs`](scripts/check-privacy.mjs) proves it through the
same API the app uses. It signs up a captain, two volunteers, an outsider and a
signed-out visitor, and checks 31 things, from "nobody but the captain sees
anyone before a round" to "once someone reaches a neighbor, their backup can no
longer see them, their check-ins, or record one".

## How it's built

```
 browser (React, Vite, MapLibre)                    EventBridge Scheduler
   │  publishable key + user JWT                     every 6 h │   │ at each round's deadline
   ▼                                                           ▼   ▼
 Amplify Gen 3 ── static hosting                         Lambda "sentinel" (Node 22, arm64)
   │                                                      │  SigV4 → service_role
   └─ backend: managed Postgres 17, sign-in,  ◄───────────┘  Open-Meteo forecast
      Data API, row level security                           Web Push (VAPID)
```

- **Amplify Gen 3** hosts the single-page app and runs the backend: Postgres,
  email-and-password sign-in, and a PostgREST-compatible Data API. The browser
  only ever holds the publishable key and the user's own token, so every query
  goes through row level security.
- **Matching** happens in SQL (`public.open_round`): residents by heat-risk
  score, each to the nearest available volunteer (straight-line distance from
  where they start), with a fair share per volunteer and a separate backup.
- **The sentinel** (`functions/`) is the only server code. It opens forecast
  rounds as `service_role` (only that role may open a forecast round, so a
  captain can't fake one), sends Web Push alerts, schedules a one-time check at
  each round's deadline, and deletes demo blocks after three days. When the app
  asks it to send alerts, it first reads the round or check-in as the calling
  user, through row level security, before it does anything.
- The forecast rule (`src/lib/forecast.ts`) is shared: the browser shows
  today's verdict with the same code the sentinel uses to open the round.

## Running it locally

You need Node 22, Docker, and the AWS CLI v2 with Amplify Gen 3
(`aws amplifygen3`). No AWS account is needed for local work.

```bash
npm install
aws amplifygen3 local run            # starts Postgres, sign-in and the Data API, applies migrations, runs Vite
```

Open the URL it prints and press "Try a heat day in two minutes".

Checks:

```bash
npm run lint
npm test                             # forecast rule, board, heat guidance, risk, sentinel logic
aws amplifygen3 local db lint --schema public,private

# the privacy rule, end to end (prints the users it made; delete them after)
AMPLIFY_BACKEND_URL=http://localhost:3001 AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
  CHECK_PASSWORD="$(openssl rand -base64 18)" npm run check:privacy

# the sentinel against the local stack, with the real forecast
cd functions && npm ci && npm run build && CHECK_PASSWORD="$(openssl rand -base64 18)" node try-local.mjs
```

## Deploying

```bash
aws amplifygen3 deploy                                   # the preview environment
cd functions && ./deploy.sh preview https://<preview URL>
# then set VITE_NOTIFY_URL and VITE_VAPID_PUBLIC_KEY as it prints, and deploy again
```

## What it costs

Nothing, at block scale. The app is a static site on Amplify's free Basic plan,
whose database sleeps when idle. The sentinel wakes it four times a day, plus
once per round deadline; the function, the schedules and the push messages all
sit far inside the AWS free tier. Forecasts (Open-Meteo), map tiles
(OpenFreeMap) and Web Push are free.

## Layout

```
migrations/         schema, grants, row level security, matching and the drill (SQL)
src/lib/            forecast rule, board and report logic, heat guidance (pure, tested)
src/pages/          the app's screens
functions/          the sentinel: handler, push, CloudFormation template, deploy script
scripts/            the privacy check, and the icon generator
public/sw.js        the service worker that shows push alerts
```

## Not done yet

- SMS or voice for volunteers without a smartphone. Today a captain adds them
  as "no app" volunteers, calls them, and logs what they find.
- Doorstep questions in languages besides Spanish, and the app itself in
  anything but English.
- Importing a city's published cooling-center list. Captains type places in
  by hand for now.

Stoop helps neighbors check on each other. It is not an emergency service: if
someone is in danger, call your local emergency number first.

MIT licensed. See [LICENSE](LICENSE).
