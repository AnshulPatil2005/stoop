// The sentinel's decisions, kept free of I/O so they can be tested.

export type Assignment = { resident_id: string; member_id: string; rank: number }
export type Checkin = { resident_id: string; member_id: string | null; outcome: string; at: string }

export function localParts(timezone: string, at = new Date()): { hour: number; date: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { hour: Number(get('hour')), date: `${get('year')}-${get('month')}-${get('day')}` }
}

// The sentinel runs every 6 hours, so exactly one run lands in each block's
// local 05:00 to 11:00 window: that is when a block's day is judged.
export function inMorningWindow(timezone: string, at = new Date()): boolean {
  const { hour } = localParts(timezone, at)
  return hour >= 5 && hour < 11
}

// Neighbors in a round nobody has reached: no check-in yet, or the latest one
// found nobody home.
export function unreached(assignments: Assignment[], checkins: Checkin[], now = new Date()): string[] {
  const latest = new Map<string, Checkin>()
  for (const c of checkins) {
    if (new Date(c.at) > now) continue
    const prev = latest.get(c.resident_id)
    if (!prev || new Date(prev.at) < new Date(c.at)) latest.set(c.resident_id, c)
  }
  const residents = new Set(assignments.map((a) => a.resident_id))
  return [...residents].filter((id) => {
    const l = latest.get(id)
    return !l || l.outcome === 'no_answer'
  })
}

// A cheap look at a token before anything reaches the database. The real
// check is the backend accepting it on the query that follows.
export function claims(jwt: string, now = Date.now()): { sub: string; exp: number } | null {
  const parts = jwt.split('.')
  if (parts.length !== 3) return null
  try {
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    if (typeof c.sub !== 'string' || typeof c.exp !== 'number' || c.exp * 1000 < now) return null
    return { sub: c.sub, exp: c.exp }
  } catch {
    return null
  }
}
