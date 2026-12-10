import { describe, expect, it } from 'vitest'
import type { Assignment, Checkin, Resident, Round } from './backend'
import { backupIsOpen, buildBoard, isOpen, sentLateMinutes, summarize } from './board'

const T0 = new Date('2027-07-01T14:00:00Z')
const min = (m: number) => new Date(T0.getTime() + m * 60000)
const iso = (m: number) => min(m).toISOString()

const round: Round = {
  id: 'r1',
  block_id: 'b1',
  trigger: 'hot_day',
  reason: 'Feels like 43°C',
  feels_like_max_c: 43,
  night_min_c: 28,
  opened_at: iso(0),
  check_by: iso(120),
  ends_at: iso(600),
  closed_at: null,
  opened_by: null,
}

function resident(id: string, name: string): Resident {
  return {
    id,
    block_id: 'b1',
    full_name: name,
    address: `${id} Main St`,
    lat: 0,
    lon: 0,
    phone: null,
    contact_pref: 'knock',
    risk_factors: [],
    access_notes: null,
    emergency_contact: null,
    consent_note: 'yes',
    language: null,
    active: true,
    created_at: iso(-1000),
  }
}

function assign(resident_id: string, member_id: string, rank: 1 | 2): Assignment {
  return {
    id: `${resident_id}-${rank}`,
    round_id: 'r1',
    block_id: 'b1',
    resident_id,
    member_id,
    rank,
    visible_from: rank === 1 ? iso(0) : iso(120),
    distance_m: 50,
  }
}

function checkin(resident_id: string, at: number, outcome: Checkin['outcome'], indoor: number | null = null): Checkin {
  return {
    id: `${resident_id}-${at}`,
    round_id: 'r1',
    block_id: 'b1',
    resident_id,
    member_id: 'm1',
    recorded_by: 'u1',
    at: iso(at),
    received_at: iso(at),
    method: 'knock',
    outcome,
    indoor_temp_c: indoor,
    cooling: null,
    has_water: null,
    warning_signs: [],
    note: null,
  }
}

const residents = [resident('a', 'Ada'), resident('b', 'Ben'), resident('c', 'Cy'), resident('d', 'Di')]
const assignments = [assign('a', 'm1', 1), assign('a', 'm2', 2), assign('b', 'm2', 1), assign('b', 'm1', 2), assign('c', 'm1', 1)]

describe('buildBoard', () => {
  it('puts the most urgent first and marks late knocks overdue', () => {
    const rows = buildBoard(round, residents, assignments, [checkin('a', 20, 'ok')], min(130))
    expect(rows.map((r) => [r.resident.full_name, r.status])).toEqual([
      ['Ben', 'overdue'],
      ['Cy', 'overdue'],
      ['Di', 'unassigned'],
      ['Ada', 'ok'],
    ])
  })

  it('shows waiting before the deadline', () => {
    const rows = buildBoard(round, residents, assignments, [], min(60))
    expect(rows.find((r) => r.resident.id === 'b')?.status).toBe('waiting')
  })

  it('ignores check-ins whose time has not come yet (the drill replays them)', () => {
    const rows = buildBoard(round, residents, assignments, [checkin('a', 90, 'ok')], min(60))
    expect(rows.find((r) => r.resident.id === 'a')?.status).toBe('waiting')
  })

  it('a later knock after "no answer" counts as reached', () => {
    const rows = buildBoard(round, residents, assignments, [checkin('b', 30, 'no_answer'), checkin('b', 45, 'ok')], min(60))
    const ben = rows.find((r) => r.resident.id === 'b')!
    expect(ben.status).toBe('ok')
    expect(ben.firstContact?.at).toBe(iso(45))
    expect(ben.noAnswerSeen).toBe(true)
  })
})

describe('backupIsOpen mirrors the database gate', () => {
  it('opens on no answer before the deadline', () => {
    const [ben] = buildBoard(round, [residents[1]], assignments, [{ ...checkin('b', 30, 'no_answer'), member_id: 'm2' }], min(40))
    expect(backupIsOpen(ben, min(40))).toBe(true)
  })
  it('stays shut while the first knock is still on time', () => {
    const [ben] = buildBoard(round, [residents[1]], assignments, [], min(40))
    expect(backupIsOpen(ben, min(40))).toBe(false)
  })
  it('opens at the deadline', () => {
    const [ben] = buildBoard(round, [residents[1]], assignments, [], min(120))
    expect(backupIsOpen(ben, min(120))).toBe(true)
  })
  it('shuts again once someone else reaches them', () => {
    // Ben's first knock is m2, his backup m1
    const checks = [{ ...checkin('b', 30, 'no_answer'), member_id: 'm2' }, { ...checkin('b', 50, 'ok'), member_id: 'm2' }]
    const [ben] = buildBoard(round, [residents[1]], assignments, checks, min(130))
    expect(backupIsOpen(ben, min(130))).toBe(false)
  })
  it('stays open for a backup who has checked in themselves', () => {
    const checks = [{ ...checkin('b', 30, 'no_answer'), member_id: 'm2' }, checkin('b', 50, 'ok')]
    const [ben] = buildBoard(round, [residents[1]], assignments, checks, min(60))
    expect(backupIsOpen(ben, min(60))).toBe(true)
  })
})

describe('isOpen', () => {
  it('is open until it ends or is closed', () => {
    expect(isOpen(round, min(10))).toBe(true)
    expect(isOpen(round, min(600))).toBe(false)
    expect(isOpen({ ...round, closed_at: iso(30) }, min(10))).toBe(false)
  })
})

describe('summarize', () => {
  it('reports reach, timing and indoor heat', () => {
    const checks = [checkin('a', 20, 'ok', 27), checkin('b', 30, 'no_answer'), checkin('b', 150, 'needs_help', 33.5), checkin('c', 40, 'ok')]
    const rows = buildBoard(round, residents, assignments, checks, min(200))
    const s = summarize(round, rows)
    expect(s).toMatchObject({
      total: 4,
      reached: 3,
      needHelp: 1,
      stillMissing: 1,
      reachedByDeadline: 2,
      medianMinutesToContact: 40,
      slowestMinutesToContact: 150,
      indoorReadings: 2,
      hottestIndoorC: 33.5,
      hottestIndoorName: 'Ben',
    })
  })
})

describe('sentLateMinutes', () => {
  it('says nothing for a check-in sent as it happened', () => {
    expect(sentLateMinutes({ at: '2026-07-01T10:00:00Z', received_at: '2026-07-01T10:00:01Z' })).toBeNull()
  })

  it('counts the minutes a check-in waited for signal', () => {
    expect(sentLateMinutes({ at: '2026-07-01T10:00:00Z', received_at: '2026-07-01T10:14:20Z' })).toBe(14)
  })

  it('ignores drill check-ins written ahead of their time', () => {
    expect(sentLateMinutes({ at: '2026-07-01T10:05:00Z', received_at: '2026-07-01T10:00:00Z' })).toBeNull()
  })
})
