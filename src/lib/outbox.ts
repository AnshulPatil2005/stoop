// Check-ins made without signal. A volunteer on the fourth floor with the
// elevator out still taps "Save"; the check-in waits on this phone, with the
// time it really happened, and goes out by itself when the connection is back.
// Only unsent check-ins are kept here, and each is removed once it's sent.

import { backend, explain, type Outcome } from './backend'
import { notifyCheckin } from './push'

export type CheckinRow = {
  round_id: string
  block_id: string
  resident_id: string
  member_id: string | null
  at: string
  method: 'knock' | 'call'
  outcome: Outcome
  indoor_temp_c: number | null
  cooling: string | null
  has_water: boolean | null
  warning_signs: string[]
  note: string | null
}

export type Queued = {
  key: string
  residentName: string
  row: CheckinRow
  // Set when the server refused it (the round ended, say), so it isn't retried.
  refused?: string
}

const KEY = 'stoop-outbox-v1'
const listeners = new Set<() => void>()

export function queued(): Queued[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function store(list: Queued[]) {
  if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
  else localStorage.removeItem(KEY)
  for (const f of listeners) f()
}

export function enqueue(residentName: string, row: CheckinRow) {
  store([...queued(), { key: crypto.randomUUID(), residentName, row }])
}

export function discard(key: string) {
  store(queued().filter((q) => q.key !== key))
}

export function onOutboxChange(f: () => void): () => void {
  listeners.add(f)
  window.addEventListener('storage', f)
  return () => {
    listeners.delete(f)
    window.removeEventListener('storage', f)
  }
}

// The client reports an unreachable server as status 0 rather than throwing.
export function isNetworkFailure(res: { status?: number }, online = true): boolean {
  return !online || res.status === 0
}

let flushing = false

// Sends what's waiting, oldest first. Stops at the first network failure.
export async function flush(): Promise<number> {
  if (flushing || !navigator.onLine) return 0
  flushing = true
  let sent = 0
  try {
    for (const q of queued()) {
      if (q.refused) continue
      const db = backend()
      // A send whose reply was lost may have arrived: look before sending again.
      const seen = await db
        .from('checkins')
        .select('id')
        .eq('round_id', q.row.round_id)
        .eq('resident_id', q.row.resident_id)
        .eq('at', q.row.at)
        .maybeSingle()
      if (isNetworkFailure(seen, navigator.onLine)) break
      if (seen.data) {
        discard(q.key)
        continue
      }
      const res = await db.from('checkins').insert(q.row).select('id').single()
      if (isNetworkFailure(res, navigator.onLine)) break
      if (res.error) {
        store(queued().map((x) => (x.key === q.key ? { ...x, refused: explain(res.error, "The server didn't accept it.") } : x)))
        continue
      }
      discard(q.key)
      sent++
      if (q.row.outcome !== 'ok' && res.data) void notifyCheckin((res.data as { id: string }).id)
    }
  } finally {
    flushing = false
  }
  return sent
}
