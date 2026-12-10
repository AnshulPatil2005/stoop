import type { Assignment, Checkin, Outcome, Resident, Round } from './backend'

// Where each neighbor stands in a round. Pure functions, so the captain's
// board, the knocker's list and the after-action report agree, and so they
// can be tested without a backend.

export type Status = Outcome | 'waiting' | 'overdue' | 'unassigned'

export type Row = {
  resident: Resident
  status: Status
  latest: Checkin | null
  firstContact: Checkin | null // first check-in that reached them (not "no answer")
  primary: Assignment | null
  backup: Assignment | null
  noAnswerSeen: boolean // some knock found nobody home
  checkins: Checkin[] // this round's, oldest first, up to now
}

// Mirrors the database's gate for a backup (private.my_open_pairs): they see
// their neighbor while nobody has reached them and the first knock is overdue
// or found nobody home, and keep seeing them once they've checked in.
export function backupIsOpen(row: Row, now: Date): boolean {
  const backup = row.backup
  if (!backup) return false
  if (row.checkins.some((c) => c.member_id === backup.member_id)) return true
  if (row.latest) return row.latest.outcome === 'no_answer'
  return now >= new Date(backup.visible_from)
}

// Most urgent first. A captain reads the board top-down.
const URGENCY: Record<Status, number> = {
  emergency: 0,
  no_answer: 1,
  overdue: 2,
  needs_help: 3,
  unassigned: 4,
  waiting: 5,
  ok: 6,
}

export const STATUS_TEXT: Record<Status, string> = {
  emergency: 'Emergency',
  no_answer: 'No answer',
  overdue: 'Overdue',
  needs_help: 'Needs help',
  unassigned: 'Nobody assigned',
  waiting: 'Waiting',
  ok: 'Reached, OK',
}

export function isOpen(round: Pick<Round, 'closed_at' | 'ends_at'>, now: Date): boolean {
  return !round.closed_at && now < new Date(round.ends_at)
}

export function isUrgent(s: Status): boolean {
  return s === 'emergency' || s === 'no_answer' || s === 'overdue'
}

export function buildBoard(
  round: Round,
  residents: Resident[],
  assignments: Assignment[],
  checkins: Checkin[],
  now: Date,
): Row[] {
  const byResident = new Map<string, Checkin[]>()
  for (const c of checkins) {
    if (c.round_id !== round.id || new Date(c.at) > now) continue
    const list = byResident.get(c.resident_id) ?? []
    list.push(c)
    byResident.set(c.resident_id, list)
  }
  const assigned = new Map<string, { primary: Assignment | null; backup: Assignment | null }>()
  for (const a of assignments) {
    if (a.round_id !== round.id) continue
    const slot = assigned.get(a.resident_id) ?? { primary: null, backup: null }
    if (a.rank === 1) slot.primary = a
    else slot.backup = a
    assigned.set(a.resident_id, slot)
  }
  const pastDeadline = now >= new Date(round.check_by)

  const rows: Row[] = residents
    .filter((r) => r.active || byResident.has(r.id) || assigned.has(r.id))
    .map((resident) => {
      const list = (byResident.get(resident.id) ?? []).sort((a, b) => a.at.localeCompare(b.at))
      const latest = list.at(-1) ?? null
      const firstContact = list.find((c) => c.outcome !== 'no_answer') ?? null
      const slot = assigned.get(resident.id) ?? { primary: null, backup: null }
      let status: Status
      if (latest) status = latest.outcome
      else if (!slot.primary) status = 'unassigned'
      else status = pastDeadline ? 'overdue' : 'waiting'
      return {
        resident,
        status,
        latest,
        firstContact,
        primary: slot.primary,
        backup: slot.backup,
        noAnswerSeen: list.some((c) => c.outcome === 'no_answer'),
        checkins: list,
      }
    })

  return rows.sort(
    (a, b) => URGENCY[a.status] - URGENCY[b.status] || a.resident.full_name.localeCompare(b.resident.full_name),
  )
}

export type RoundSummary = {
  total: number
  reached: number
  needHelp: number
  emergencies: number
  stillMissing: number
  medianMinutesToContact: number | null
  slowestMinutesToContact: number | null
  reachedByDeadline: number
  indoorReadings: number
  hottestIndoorC: number | null
  hottestIndoorName: string | null
}

export function summarize(round: Round, rows: Row[]): RoundSummary {
  const opened = new Date(round.opened_at).getTime()
  const deadline = new Date(round.check_by).getTime()
  const minutes: number[] = []
  let reachedByDeadline = 0
  let hottest: { c: number; name: string } | null = null
  let readings = 0
  for (const row of rows) {
    if (row.firstContact) {
      const t = new Date(row.firstContact.at).getTime()
      minutes.push((t - opened) / 60000)
      if (t <= deadline) reachedByDeadline++
    }
    if (row.latest?.indoor_temp_c != null) {
      readings++
      const c = Number(row.latest.indoor_temp_c)
      if (!hottest || c > hottest.c) hottest = { c, name: row.resident.full_name }
    }
  }
  minutes.sort((a, b) => a - b)
  const median =
    minutes.length === 0
      ? null
      : minutes.length % 2
        ? minutes[(minutes.length - 1) / 2]
        : (minutes[minutes.length / 2 - 1] + minutes[minutes.length / 2]) / 2
  return {
    total: rows.length,
    reached: rows.filter((r) => r.firstContact).length,
    needHelp: rows.filter((r) => r.status === 'needs_help').length,
    emergencies: rows.filter((r) => r.status === 'emergency').length,
    stillMissing: rows.filter((r) => !r.firstContact).length,
    medianMinutesToContact: median,
    slowestMinutesToContact: minutes.length ? minutes[minutes.length - 1] : null,
    reachedByDeadline,
    indoorReadings: readings,
    hottestIndoorC: hottest?.c ?? null,
    hottestIndoorName: hottest?.name ?? null,
  }
}

// A check-in made with no signal reaches the server later than it happened.
// Returns how many minutes late, when it's enough to mention.
export function sentLateMinutes(c: Pick<Checkin, 'at' | 'received_at'>): number | null {
  if (!c.received_at) return null
  const minutes = (new Date(c.received_at).getTime() - new Date(c.at).getTime()) / 60000
  return minutes >= 2 ? Math.round(minutes) : null
}
