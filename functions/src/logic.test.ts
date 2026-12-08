import { describe, expect, it } from 'vitest'
import { claims, inMorningWindow, localParts, unreached } from './logic'

describe('morning window', () => {
  it("reads the block's own clock", () => {
    // 15:00 UTC is 08:00 in Phoenix (no daylight saving) and 20:30 in Delhi
    const at = new Date('2027-07-01T15:00:00Z')
    expect(localParts('America/Phoenix', at)).toEqual({ hour: 8, date: '2027-07-01' })
    expect(inMorningWindow('America/Phoenix', at)).toBe(true)
    expect(inMorningWindow('Asia/Kolkata', at)).toBe(false)
  })

  it('catches every time zone exactly once a day on a 6-hour schedule', () => {
    const zones = ['America/Phoenix', 'America/New_York', 'Europe/Madrid', 'Asia/Kolkata', 'Australia/Adelaide', 'Pacific/Auckland']
    for (const zone of zones) {
      const runs = [0, 6, 12, 18].map((h) => new Date(`2027-07-01T${String(h).padStart(2, '0')}:00:00Z`))
      expect(runs.filter((r) => inMorningWindow(zone, r))).toHaveLength(1)
    }
  })
})

describe('unreached', () => {
  const assignments = [
    { resident_id: 'a', member_id: 'm1', rank: 1 },
    { resident_id: 'a', member_id: 'm2', rank: 2 },
    { resident_id: 'b', member_id: 'm2', rank: 1 },
    { resident_id: 'c', member_id: 'm1', rank: 1 },
  ]
  const now = new Date('2027-07-01T18:00:00Z')
  it('counts no check-in and a latest "no answer" as unreached', () => {
    const checkins = [
      { resident_id: 'a', member_id: 'm1', outcome: 'no_answer', at: '2027-07-01T16:00:00Z' },
      { resident_id: 'b', member_id: 'm2', outcome: 'no_answer', at: '2027-07-01T16:00:00Z' },
      { resident_id: 'b', member_id: 'm2', outcome: 'ok', at: '2027-07-01T16:30:00Z' },
    ]
    expect(unreached(assignments, checkins, now).sort()).toEqual(['a', 'c'])
  })
  it('ignores check-ins whose time has not come (drill rows)', () => {
    const checkins = [{ resident_id: 'c', member_id: 'm1', outcome: 'ok', at: '2027-07-01T19:00:00Z' }]
    expect(unreached(assignments, checkins, now)).toContain('c')
  })
})

describe('claims', () => {
  const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`
  it('reads a live token', () => {
    expect(claims(jwt({ sub: 'u1', exp: 2_000_000_000 }), 1_900_000_000_000)).toEqual({ sub: 'u1', exp: 2_000_000_000 })
  })
  it('refuses expired, malformed or keyless tokens', () => {
    expect(claims(jwt({ sub: 'u1', exp: 1 }))).toBeNull()
    expect(claims('hpk_v1.local')).toBeNull()
    expect(claims(jwt({ exp: 2_000_000_000 }))).toBeNull()
  })
})
