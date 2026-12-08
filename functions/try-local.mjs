// Runs the bundled sentinel against the local stack, end to end, with the real
// forecast. Build first (npm run build), then from this folder:
//
//   CHECK_PASSWORD="$(openssl rand -base64 18)" node try-local.mjs
//
// It makes a block in Darwin (summer, and morning there while it is evening in
// the Americas), so the forecast will likely open a round. Adjust BLOCK below
// to a place where it is currently 05:00-11:00 and hot if it doesn't.
// It deletes its block at the end; delete the printed users afterwards with
//   aws amplifygen3 local backend user delete --email <email> --yes

process.env.AMPLIFY_BACKEND_URL ??= 'http://localhost:3001'
process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ??= 'hpk_v1.local'
process.env.APP_URL ??= 'http://localhost:5173'
process.env.AWS_REGION ??= 'us-east-1'

const { createClientFromEnv } = await import('@aws-amplifygen3/backend-client-js')
const { handler } = (await import('./dist/index.js')).default

const BLOCK = { name: 'Sentinel check, Darwin', lat: -12.4634, lon: 130.8456, timezone: 'Australia/Darwin' }
const password = process.env.CHECK_PASSWORD
if (!password || password.length < 10) throw new Error('Set CHECK_PASSWORD (10+ characters)')

const run = Date.now()
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.code ?? ''} ${error.message}`)
  return data
}
async function user(tag) {
  const c = createClientFromEnv()
  const email = `sentinel-${tag}-${run}@example.com`
  console.log('test user:', email)
  must(await c.auth.signUp.email({ email, password, name: tag }), `sign up ${tag}`)
  must(await c.auth.signIn.email({ email, password }), `sign in ${tag}`)
  const session = must(await c.auth.getSession(), 'session').session
  return { c, id: session.user.id, token: session.access_token }
}
const post = (token, body) =>
  handler({ requestContext: { http: { method: 'POST' } }, headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) })

const cap = await user('captain')
const vol = await user('volunteer')
let blockId
try {
  const block = must(await cap.c.from('blocks').insert(BLOCK).select('id, invite_code').single(), 'block')
  blockId = block.id
  must(await cap.c.from('members').insert({ block_id: blockId, user_id: cap.id, role: 'captain', display_name: 'Cap', available: false }), 'captain')
  must(await vol.c.rpc('join_block', { p_code: block.invite_code, p_display_name: 'Vol' }), 'join')
  must(
    await cap.c.from('residents').insert([
      { block_id: blockId, full_name: 'A Neighbor', address: '1 A St', lat: BLOCK.lat + 0.001, lon: BLOCK.lon, risk_factors: ['lives_alone'], consent_note: 'test' },
      { block_id: blockId, full_name: 'B Neighbor', address: '2 B St', lat: BLOCK.lat - 0.001, lon: BLOCK.lon, risk_factors: [], consent_note: 'test' },
    ]),
    'residents',
  )

  // 1. The scheduled run judges the forecast and opens the round.
  const first = await handler({ action: 'sentinel' })
  console.log('sentinel:', JSON.stringify(first))
  check('sentinel checked the block in its morning', first.checked >= 1)
  check('sentinel opened a round from the forecast', first.opened.includes(blockId), 'if not, it may simply not be hot enough there today')
  const [round] = must(await cap.c.from('rounds').select('*').eq('block_id', blockId), 'round')
  if (!round) throw new Error('no round to go on with')
  check('the round says the forecast opened it', ['hot_day', 'hot_night', 'both'].includes(round.trigger) && round.opened_by === null, round.reason)
  check('the round is marked as announced', !!round.notified_at)
  check('the volunteer can now see their neighbor', (must(await vol.c.from('residents').select('id'), 'vol sees')).length >= 1)

  const again = await handler({ action: 'sentinel' })
  check('a second run leaves the open round alone', !again.opened.includes(blockId) && again.errors.length === 0, JSON.stringify(again.errors))

  // 2. From the app: only a captain may ask for a round's alerts.
  const byVol = await post(vol.token, { action: 'round-opened', round_id: round.id })
  check('a volunteer cannot trigger round alerts', byVol.statusCode === 403, String(byVol.statusCode))
  const byCap = await post(cap.token, { action: 'round-opened', round_id: round.id })
  check('a captain can, and a repeat sends nothing', byCap.statusCode === 200 && JSON.parse(byCap.body).sent === 0, byCap.body)
  const forged = await post(`x.${Buffer.from(JSON.stringify({ sub: cap.id, exp: 4e9 })).toString('base64url')}.y`, { action: 'round-opened', round_id: round.id })
  check('a forged token gets nothing', forged.statusCode !== 200, String(forged.statusCode))

  // 3. A check-in that needs someone.
  const [mine] = must(await vol.c.from('assignments').select('resident_id').eq('round_id', round.id).eq('rank', 1), 'vol assignment')
  const checkin = must(
    await vol.c.from('checkins').insert({ round_id: round.id, block_id: blockId, resident_id: mine.resident_id, member_id: (must(await vol.c.from('members').select('id').eq('block_id', blockId).eq('user_id', vol.id).single(), 'vol member')).id, outcome: 'no_answer' }).select('id').single(),
    'no answer',
  )
  const saved = await post(vol.token, { action: 'checkin-saved', checkin_id: checkin.id })
  check('the volunteer can report their own check-in', saved.statusCode === 200, saved.body)
  const notTheirs = await post(cap.token, { action: 'checkin-saved', checkin_id: checkin.id })
  check("the captain can't report someone else's", notTheirs.statusCode === 404, String(notTheirs.statusCode))

  // 4. The deadline.
  const esc = await handler({ action: 'escalate', round_id: round.id })
  check('escalation counts the neighbors nobody has reached', esc.missing === 2, JSON.stringify(esc))
  const [after] = must(await cap.c.from('rounds').select('escalated_at').eq('id', round.id), 'round after')
  check('and marks the round escalated', !!after.escalated_at)

  must(await cap.c.rpc('close_round', { p_round: round.id }), 'close')
  const closed = await handler({ action: 'escalate', round_id: round.id })
  check('escalating a closed round does nothing', closed.skipped === 'round over')
} finally {
  if (blockId) await cap.c.from('blocks').delete().eq('id', blockId)
}
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exitCode = failed ? 1 : 0
