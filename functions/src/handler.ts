// The sentinel: the one piece of Stoop that runs on a server.
//
//   { action: 'sentinel' }            every 6 hours, from EventBridge Scheduler
//   { action: 'escalate', round_id }  once, at a round's deadline
//   POST { action: 'round-opened', round_id }    from the app, with the user's token
//   POST { action: 'checkin-saved', checkin_id } from the app, with the user's token
//
// It talks to the database as service_role (signed with this function's AWS
// role), so everything a user asks it to do is first checked by reading the
// same rows as that user, through row level security.

import { createClient } from '@aws-amplifygen3/backend-client-js'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'
import { CreateScheduleCommand, SchedulerClient } from '@aws-sdk/client-scheduler'
import { forecastUrl, judgeDay, parseOutlook, type Units } from '../../src/lib/forecast'
import { claims, inMorningWindow, localParts, unreached, type Assignment, type Checkin } from './logic'
import { pushToUsers, type Message } from './push'

const BACKEND_URL = must('AMPLIFY_BACKEND_URL')
const PUBLISHABLE_KEY = must('AMPLIFY_BACKEND_PUBLISHABLE_KEY')
const APP_URL = must('APP_URL').replace(/\/$/, '')

function must(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set`)
  return v
}

const service = createClient(BACKEND_URL, { awsCredentialsProvider: fromNodeProviderChain() })
const scheduler = new SchedulerClient({})

type Db = typeof service
type Row = Record<string, unknown>

function asUser(jwt: string): Db {
  return createClient(BACKEND_URL, PUBLISHABLE_KEY, { webTokenProvider: () => jwt }) as Db
}

async function rows<T = Row>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const { data, error } = await q
  if (error) throw new Error(`${what}: ${error.message}`)
  return (data ?? []) as T[]
}

// ---------------------------------------------------------------------------
// Entry point

type HttpEvent = {
  requestContext?: { http?: { method: string } }
  headers?: Record<string, string | undefined>
  body?: string
  isBase64Encoded?: boolean
}
type ScheduledEvent = { action: 'sentinel' } | { action: 'escalate'; round_id: string }

export async function handler(event: HttpEvent | ScheduledEvent) {
  if ('action' in event) {
    if (event.action === 'sentinel') return sentinel()
    if (event.action === 'escalate') return escalate(event.round_id)
  }
  return http(event as HttpEvent)
}

// ---------------------------------------------------------------------------
// Scheduled: check every block's forecast in its morning

type Block = {
  id: string
  name: string
  lat: number
  lon: number
  timezone: string
  units: Units
  feels_like_threshold_c: number
  night_threshold_c: number
  is_demo: boolean
  created_at: string
}

async function sentinel() {
  const report = { checked: 0, opened: [] as string[], skipped: 0, demoDeleted: 0, errors: [] as string[] }

  const blocks = await rows<Block>(service.from('blocks').select('*').eq('is_demo', false), 'blocks')
  for (const block of blocks) {
    if (!inMorningWindow(block.timezone)) {
      report.skipped++
      continue
    }
    report.checked++
    try {
      const res = await fetch(forecastUrl(block.lat, block.lon))
      if (!res.ok) throw new Error(`forecast ${res.status}`)
      const outlook = parseOutlook((await res.json()) as Parameters<typeof parseOutlook>[0], localParts(block.timezone).date)
      const verdict = judgeDay(
        outlook.today,
        { feelsLikeThresholdC: Number(block.feels_like_threshold_c), nightThresholdC: Number(block.night_threshold_c) },
        block.units,
      )
      if (!verdict.open) continue
      const { data: roundId, error } = await service.rpc('open_round', {
        p_block: block.id,
        p_trigger: verdict.trigger,
        p_reason: verdict.reason,
        p_feels_like_max_c: outlook.today?.feelsLikeMaxC ?? null,
        p_night_min_c: outlook.today?.tempMinC ?? null,
      })
      if (error) {
        // P0001: a round is already open on this block. Nothing to do.
        if ((error as { code?: string }).code !== 'P0001') throw new Error(error.message)
        continue
      }
      report.opened.push(block.id)
      await announceRound(roundId as string)
    } catch (e) {
      report.errors.push(`${block.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // Demo blocks are for trying Stoop, not for keeping.
  const cutoff = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString()
  const deleted = await rows(
    service.from('blocks').delete().eq('is_demo', true).lt('created_at', cutoff).select('id'),
    'delete old demo blocks',
  )
  report.demoDeleted = deleted.length

  console.log(JSON.stringify({ sentinel: report }))
  return report
}

// ---------------------------------------------------------------------------
// A round opened: tell each first knock, and set the alarm for the deadline

type Round = {
  id: string
  block_id: string
  trigger: string
  check_by: string
  ends_at: string
  closed_at: string | null
  notified_at: string | null
}
type Member = { id: string; user_id: string | null; role: 'captain' | 'knocker' }

async function announceRound(roundId: string) {
  const [round] = await rows<Round>(service.from('rounds').select('*').eq('id', roundId), 'round')
  if (!round || round.closed_at || round.notified_at) return { sent: 0 }

  const members = await rows<Member>(service.from('members').select('id, user_id, role').eq('block_id', round.block_id), 'members')
  const assignments = await rows<Assignment>(
    service.from('assignments').select('resident_id, member_id, rank').eq('round_id', roundId).eq('rank', 1),
    'assignments',
  )
  const firstKnocks = new Map<string, number>()
  for (const a of assignments) firstKnocks.set(a.member_id, (firstKnocks.get(a.member_id) ?? 0) + 1)

  const url = `${APP_URL}/b/${round.block_id}`
  const deadline = new Date(round.check_by)
  let sent = 0
  for (const m of members) {
    if (!m.user_id) continue
    const count = firstKnocks.get(m.id) ?? 0
    // Names and addresses never go in a notification: it shows on a lock screen.
    const msg: Message | null =
      count > 0
        ? {
            title: round.trigger === 'drill' ? 'Drill: a heat round is open' : 'Heat round: time to knock',
            body: `You have ${count} neighbor${count === 1 ? '' : 's'} to check on. Open Stoop to see who.`,
            tag: `round-${round.id}`,
            url,
            urgent: true,
          }
        : m.role === 'captain'
          ? {
              title: round.trigger === 'drill' ? 'Drill: a heat round is open' : 'A heat round is open on your block',
              body: 'Volunteers have been sent their neighbors. Watch the board.',
              tag: `round-${round.id}`,
              url,
            }
          : null
    if (msg) sent += await pushToUsers(service, [m.user_id], msg)
  }

  await service.from('rounds').update({ notified_at: new Date().toISOString() }).eq('id', round.id)
  await scheduleEscalation(round.id, deadline)
  return { sent }
}

async function scheduleEscalation(roundId: string, at: Date) {
  if (!process.env.SCHEDULE_GROUP) {
    console.log(JSON.stringify({ skipped: 'no schedule group set', round: roundId }))
    return
  }
  const when = new Date(Math.max(at.getTime(), Date.now() + 60_000))
  const stamp = when.toISOString().slice(0, 19) // at(yyyy-mm-ddThh:mm:ss), UTC
  try {
    await scheduler.send(
      new CreateScheduleCommand({
        Name: `escalate-${roundId}`,
        GroupName: must('SCHEDULE_GROUP'),
        ScheduleExpression: `at(${stamp})`,
        ScheduleExpressionTimezone: 'UTC',
        FlexibleTimeWindow: { Mode: 'OFF' },
        ActionAfterCompletion: 'DELETE',
        Target: {
          Arn: must('SELF_ARN'),
          RoleArn: must('SCHEDULER_ROLE_ARN'),
          Input: JSON.stringify({ action: 'escalate', round_id: roundId }),
        },
      }),
    )
  } catch (e) {
    if ((e as { name?: string }).name !== 'ConflictException') throw e
  }
}

// ---------------------------------------------------------------------------
// The deadline: anyone not yet reached goes to their backup and the captains

async function escalate(roundId: string) {
  const [round] = await rows<Round>(service.from('rounds').select('*').eq('id', roundId), 'round')
  const now = new Date()
  if (!round || round.closed_at || new Date(round.ends_at) <= now) return { skipped: 'round over' }

  const [members, assignments, checkins] = await Promise.all([
    rows<Member>(service.from('members').select('id, user_id, role').eq('block_id', round.block_id), 'members'),
    rows<Assignment>(service.from('assignments').select('resident_id, member_id, rank').eq('round_id', roundId), 'assignments'),
    rows<Checkin>(service.from('checkins').select('resident_id, member_id, outcome, at').eq('round_id', roundId), 'checkins'),
  ])
  const missing = unreached(assignments, checkins, now)
  const userOf = new Map(members.map((m) => [m.id, m.user_id]))
  const url = `${APP_URL}/b/${round.block_id}`

  const backupCounts = new Map<string, number>()
  for (const a of assignments) {
    if (a.rank !== 2 || !missing.includes(a.resident_id)) continue
    const user = userOf.get(a.member_id)
    if (user) backupCounts.set(user, (backupCounts.get(user) ?? 0) + 1)
  }
  let sent = 0
  for (const [user, n] of backupCounts) {
    sent += await pushToUsers(service, [user], {
      title: "You're needed as a backup",
      body: `${n} neighbor${n === 1 ? " hasn't" : "s haven't"} been reached. Open Stoop to see who, and please go now.`,
      tag: `escalate-${round.id}`,
      url,
      urgent: true,
    })
  }
  const captains = members.filter((m) => m.role === 'captain' && m.user_id).map((m) => m.user_id!)
  if (missing.length > 0) {
    sent += await pushToUsers(service, captains, {
      title: 'Deadline passed',
      body: `${missing.length} neighbor${missing.length === 1 ? ' is' : 's are'} not reached yet. Backups have been called.`,
      tag: `escalate-${round.id}`,
      url,
      urgent: true,
    })
  }
  await service.from('rounds').update({ escalated_at: now.toISOString() }).eq('id', round.id)
  const result = { round: round.id, missing: missing.length, sent }
  console.log(JSON.stringify({ escalate: result }))
  return result
}

// ---------------------------------------------------------------------------
// From the app

function reply(status: number, body: unknown) {
  return { statusCode: status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
}

async function http(event: HttpEvent) {
  if (event.requestContext?.http?.method !== 'POST') return reply(405, { error: 'POST only' })
  const auth = event.headers?.authorization ?? event.headers?.Authorization ?? ''
  const jwt = auth.replace(/^Bearer\s+/i, '')
  const who = claims(jwt)
  if (!who) return reply(401, { error: 'sign in again' })

  let body: { action?: string; round_id?: string; checkin_id?: string }
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : (event.body ?? '{}')
    body = JSON.parse(raw)
  } catch {
    return reply(400, { error: 'bad body' })
  }
  const user = asUser(jwt)

  if (body.action === 'round-opened' && body.round_id) {
    // Only a captain of the round's block may ask, and only for a fresh round.
    const { data: round } = await user.from('rounds').select('id, block_id, opened_at').eq('id', body.round_id).maybeSingle()
    if (!round) return reply(404, { error: 'no such round' })
    const { data: me } = await user
      .from('members')
      .select('role')
      .eq('block_id', (round as Row).block_id as string)
      .eq('user_id', who.sub)
      .maybeSingle()
    if ((me as Row | null)?.role !== 'captain') return reply(403, { error: 'captains only' })
    if (Date.now() - new Date((round as Row).opened_at as string).getTime() > 15 * 60_000) return reply(409, { error: 'too old' })
    return reply(200, await announceRound(body.round_id))
  }

  if (body.action === 'checkin-saved' && body.checkin_id) {
    // The caller must have recorded it themselves, in the last few minutes.
    const { data: c } = await user
      .from('checkins')
      .select('id, round_id, block_id, resident_id, member_id, outcome, at, recorded_by')
      .eq('id', body.checkin_id)
      .maybeSingle()
    const checkin = c as (Checkin & { round_id: string; block_id: string; recorded_by: string }) | null
    if (!checkin || checkin.recorded_by !== who.sub) return reply(404, { error: 'no such check-in' })
    if (Date.now() - new Date(checkin.at).getTime() > 10 * 60_000) return reply(409, { error: 'too old' })
    return reply(200, await checkinSaved(checkin))
  }

  return reply(400, { error: 'unknown action' })
}

async function checkinSaved(c: Checkin & { round_id: string; block_id: string }) {
  if (c.outcome === 'ok') return { sent: 0 }
  const members = await rows<Member>(service.from('members').select('id, user_id, role').eq('block_id', c.block_id), 'members')
  const captains = members.filter((m) => m.role === 'captain' && m.user_id).map((m) => m.user_id!)
  const url = `${APP_URL}/b/${c.block_id}`
  let sent = 0

  if (c.outcome === 'no_answer') {
    const [backup] = await rows<Assignment>(
      service
        .from('assignments')
        .select('resident_id, member_id, rank')
        .eq('round_id', c.round_id)
        .eq('resident_id', c.resident_id)
        .eq('rank', 2),
      'backup',
    )
    const backupUser = backup ? members.find((m) => m.id === backup.member_id)?.user_id : null
    if (backupUser && backup.member_id !== c.member_id) {
      sent += await pushToUsers(service, [backupUser], {
        title: "You're needed as a backup",
        body: 'A first knock found nobody home. Open Stoop to see who, and please go now.',
        tag: `backup-${c.round_id}-${c.resident_id}`,
        url,
        urgent: true,
      })
    }
    return { sent }
  }

  const emergency = c.outcome === 'emergency'
  sent += await pushToUsers(service, captains, {
    title: emergency ? 'Emergency on your block' : 'A neighbor needs help',
    body: emergency
      ? 'A volunteer marked a check-in as an emergency. Open Stoop.'
      : 'A volunteer says a neighbor needs something. Open Stoop to see what.',
    tag: `checkin-${c.round_id}-${c.resident_id}`,
    url,
    urgent: emergency,
  })
  return { sent }
}
