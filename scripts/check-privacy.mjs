// End-to-end check of Stoop's privacy rule, as real users through the Data API
// (SQL can't stand in for a user: it logs in as an admin that bypasses RLS).
//
//   A neighbor's name and address are visible to a knocker only while a round
//   is open, only if they are assigned, and to a backup only while nobody has
//   reached them and the first knock is overdue or unanswered. Closing the
//   round hides them again.
//
// Run it against the local stack or a preview deployment, never production:
//   AMPLIFY_BACKEND_URL=http://localhost:3001 AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
//   CHECK_PASSWORD="$(openssl rand -base64 18)" node scripts/check-privacy.mjs
//
// It signs up four throwaway users and prints their emails; it deletes its
// block (and with it every row it made) at the end, pass or fail. Delete the
// users afterwards: aws amplifygen3 local backend user delete --email <email> --yes

import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js'

const password = process.env.CHECK_PASSWORD
if (!password || password.length < 10) {
  console.error('Set CHECK_PASSWORD to a throwaway password of 10+ characters.')
  process.exit(2)
}

const run = Date.now()
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
function must({ data, error }, what) {
  if (error) throw new Error(`${what}: ${error.code ?? ''} ${error.message}`)
  return data
}

async function user(tag) {
  const backend = createClientFromEnv() // in Node each client is its own session
  const email = `privacy-${tag}-${run}@example.com`
  console.log('test user:', email)
  must(await backend.auth.signUp.email({ email, password, name: tag }), `sign up ${tag}`)
  must(await backend.auth.signIn.email({ email, password }), `sign in ${tag}`)
  return backend
}

async function visibleResidents(client) {
  const { data, error } = await client.from('residents').select('id, full_name')
  if (error) return { names: [], error }
  return { names: data.map((r) => r.full_name).sort(), error: null }
}

const captain = await user('captain')
const k1 = await user('knocker1')
const k2 = await user('knocker2')
const outsider = await user('outsider')
const anon = createClientFromEnv()

let blockId
try {
  // A captain sets up a block with two neighbors, one at each end of the street.
  const block = must(
    await captain
      .from('blocks')
      .insert({ name: `Privacy check ${run}`, lat: 40.0, lon: -75.0, timezone: 'America/New_York' })
      .select('id, invite_code')
      .single(),
    'create block',
  )
  blockId = block.id
  const capUser = must(await captain.auth.getSession(), 'session').session.user
  must(
    await captain.from('members').insert({
      block_id: blockId, user_id: capUser.id, role: 'captain', display_name: 'Captain', available: false,
    }),
    'captain membership',
  )
  must(
    await captain.from('residents').insert([
      { block_id: blockId, full_name: 'North Neighbor', address: '1 North St', lat: 40.002, lon: -75.0,
        risk_factors: ['lives_alone', 'age_75_plus'], consent_note: 'test row' },
      { block_id: blockId, full_name: 'South Neighbor', address: '1 South St', lat: 39.998, lon: -75.0,
        risk_factors: ['no_cooling'], consent_note: 'test row' },
    ]),
    'add residents',
  )

  // Two knockers join with the invite code and say roughly where they live.
  for (const [k, lat, name] of [[k1, 40.0021, 'K1'], [k2, 39.9979, 'K2']]) {
    must(await k.rpc('join_block', { p_code: block.invite_code, p_display_name: name }), `join ${name}`)
    const uid = must(await k.auth.getSession(), 'session').session.user.id
    must(
      await k.from('members').update({ home_lat: lat, home_lon: -75.0 }).eq('block_id', blockId).eq('user_id', uid).select(),
      `home ${name}`,
    )
  }

  // 1. No round: nobody but the captain sees anyone.
  check('captain sees both neighbors', (await visibleResidents(captain)).names.length === 2)
  check('knocker 1 sees nobody before a round', (await visibleResidents(k1)).names.length === 0)
  check('knocker 2 sees nobody before a round', (await visibleResidents(k2)).names.length === 0)
  check('outsider sees nobody', (await visibleResidents(outsider)).names.length === 0)
  const anonRead = await visibleResidents(anon)
  check('signed-out visitor sees nobody', anonRead.names.length === 0, anonRead.error?.code ?? 'empty')

  // 2. Only the forecast opens forecast rounds; knockers can't open any.
  const fake = await captain.rpc('open_round', { p_block: blockId, p_trigger: 'hot_day', p_reason: 'faked forecast' })
  check('captain cannot fake a forecast round', !!fake.error, fake.error?.code)
  const byKnocker = await k1.rpc('open_round', { p_block: blockId, p_trigger: 'manual', p_reason: 'not mine to open' })
  check('knocker cannot open a round', !!byKnocker.error, byKnocker.error?.code)
  const drill = await captain.rpc('open_round', { p_block: blockId, p_trigger: 'drill', p_reason: 'drill on a real block' })
  check('drills are refused on a real block', !!drill.error, drill.error?.code)

  // 3. The captain declares a round (a power cut in a heat wave, say).
  const roundId = must(
    await captain.rpc('open_round', { p_block: blockId, p_trigger: 'manual', p_reason: 'Power cut on the block, 95°F' }),
    'open round',
  )
  check('knocker 1 sees only their own neighbor', JSON.stringify((await visibleResidents(k1)).names) === '["North Neighbor"]')
  check('knocker 2 sees only their own neighbor', JSON.stringify((await visibleResidents(k2)).names) === '["South Neighbor"]')
  check('outsider still sees nobody', (await visibleResidents(outsider)).names.length === 0)

  const k1Assignments = must(await k1.from('assignments').select('resident_id, rank').eq('round_id', roundId), 'k1 assignments')
  check('knocker 1 is first knock for one and backup for the other',
    k1Assignments.length === 2 && k1Assignments.some((a) => a.rank === 1) && k1Assignments.some((a) => a.rank === 2))

  // 4. Knocker 1 can't record a check-in for a neighbor the gate hides.
  const south = must(await captain.from('residents').select('id').eq('full_name', 'South Neighbor').single(), 'south id')
  const north = must(await captain.from('residents').select('id').eq('full_name', 'North Neighbor').single(), 'north id')
  const k1Member = must(await k1.from('members').select('id').eq('block_id', blockId).neq('role', 'captain').single(), 'k1 member')
  const k2Member = must(await k2.from('members').select('id').eq('block_id', blockId).neq('role', 'captain').single(), 'k2 member')
  const early = await k1.from('checkins').insert({
    round_id: roundId, block_id: blockId, resident_id: south.id, member_id: k1Member.id, outcome: 'ok',
  })
  check('backup cannot check in before the first knock fails', !!early.error, early.error?.code)
  const outsiderWrite = await outsider.from('checkins').insert({
    round_id: roundId, block_id: blockId, resident_id: north.id, outcome: 'ok',
  })
  check('outsider cannot record a check-in', !!outsiderWrite.error, outsiderWrite.error?.code)

  // 5. Knocker 2 finds nobody home. The backup's view opens at once.
  must(
    await k2.from('checkins').insert({
      round_id: roundId, block_id: blockId, resident_id: south.id, member_id: k2Member.id, outcome: 'no_answer',
    }),
    'k2 no answer',
  )
  check('no answer opens the neighbor to the backup',
    JSON.stringify((await visibleResidents(k1)).names) === '["North Neighbor","South Neighbor"]')
  const handoff = must(await k1.from('checkins').select('outcome').eq('resident_id', south.id), 'k1 reads handoff')
  check("backup can read the first knock's check-in on that neighbor", handoff.some((c) => c.outcome === 'no_answer'))
  const backupCheckin = await k1.from('checkins').insert({
    round_id: roundId, block_id: blockId, resident_id: south.id, member_id: k1Member.id, outcome: 'ok', indoor_temp_c: 29.5,
  })
  check('backup can now record the check-in', !backupCheckin.error, backupCheckin.error?.code)

  // Knockers see counts for the whole street, not the rows behind them.
  const progress = must(await k1.rpc('round_progress', { p_round: roundId }), 'progress')
  const p = Array.isArray(progress) ? progress[0] : progress
  check('knockers see street-wide counts', p?.total === 2 && p?.ok === 1 && p?.waiting === 1, JSON.stringify(p))

  // 6. Knocker 1 finds nobody at North, then gets through on a second try.
  //    Knocker 2, North's backup, sees North only in between.
  must(
    await k1.from('checkins').insert({
      round_id: roundId, block_id: blockId, resident_id: north.id, member_id: k1Member.id, outcome: 'no_answer',
    }),
    'k1 no answer at north',
  )
  check('no answer opens North to its backup',
    JSON.stringify((await visibleResidents(k2)).names) === '["North Neighbor","South Neighbor"]')
  must(
    await k1.from('checkins').insert({
      round_id: roundId, block_id: blockId, resident_id: north.id, member_id: k1Member.id, outcome: 'ok',
    }),
    'k1 reaches north',
  )
  check('once someone reaches a neighbor, their backup no longer sees them',
    JSON.stringify((await visibleResidents(k2)).names) === '["South Neighbor"]')
  const northNotes = must(await k2.from('checkins').select('id').eq('resident_id', north.id), 'k2 reads north')
  check("that backup can't read the neighbor's check-ins either", northNotes.length === 0)
  const lateBackup = await k2.from('checkins').insert({
    round_id: roundId, block_id: blockId, resident_id: north.id, member_id: k2Member.id, outcome: 'ok',
  })
  check('nor record one', !!lateBackup.error, lateBackup.error?.code)
  const outsiderProgress = must(await outsider.rpc('round_progress', { p_round: roundId }), 'outsider progress')
  const op = Array.isArray(outsiderProgress) ? outsiderProgress[0] : outsiderProgress
  check('outsider gets no counts', !op || op.total === 0)

  // 7. Knocker 1 can't promote themselves.
  const promote = await k1.from('members').update({ role: 'captain' }).eq('id', k1Member.id).select()
  check('knocker cannot make themselves captain', !!promote.error, promote.error?.code)

  // 8. The captain ends the round. The gate shuts.
  must(await captain.rpc('close_round', { p_round: roundId }), 'close round')
  check('knocker 1 sees nobody after the round', (await visibleResidents(k1)).names.length === 0)
  check('knocker 2 sees nobody after the round', (await visibleResidents(k2)).names.length === 0)
  check('captain still sees both', (await visibleResidents(captain)).names.length === 2)

  // 9. Places to cool off are public places: every member reads the list, only
  // captains change it, and nobody off the block sees it.
  must(
    await captain.from('cool_places').insert({ block_id: blockId, name: 'Library', address: '2 Main St', lat: 40.0, lon: -75.001 }),
    'add a place',
  )
  const placesFor = async (c) => (await c.from('cool_places').select('name').eq('block_id', blockId)).data ?? []
  check('a knocker reads the places list outside a round', (await placesFor(k1)).length === 1)
  check('an outsider sees no places', (await placesFor(outsider)).length === 0)
  const knockerPlace = await k1.from('cool_places').insert({ block_id: blockId, name: 'Mine', address: 'x st', lat: 40, lon: -75 })
  check('a knocker cannot add a place', !!knockerPlace.error, knockerPlace.error?.code)
  const knockerEdit = await k1.from('cool_places').update({ name: 'Renamed' }).eq('block_id', blockId).select()
  check('a knocker cannot change a place', !!knockerEdit.error || knockerEdit.data.length === 0)
} finally {
  if (blockId) {
    const del = await captain.from('blocks').delete().eq('id', blockId).select('id')
    if (del.error || del.data.length !== 1) console.error('could not delete the test block', blockId, del.error)
  }
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exitCode = failed ? 1 : 0
