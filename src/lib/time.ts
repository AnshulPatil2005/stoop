// Times are shown in the block's own time zone, whatever the phone's is.

export function clock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
}

export function dayAndClock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function longDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(
    new Date(iso),
  )
}

export function shortDay(ymd: string): string {
  // ymd is already a calendar date in the block's zone; don't shift it.
  const [y, m, d] = ymd.split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
}

export function minutesText(min: number): string {
  if (min < 1) return 'under a minute'
  if (min < 60) return `${Math.round(min)} min`
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return m ? `${h} h ${m} min` : `${h} h`
}

export function relative(iso: string, now: Date): string {
  const diffMin = (new Date(iso).getTime() - now.getTime()) / 60000
  const abs = Math.abs(diffMin)
  if (abs < 1) return diffMin >= 0 ? 'in under a minute' : 'just now'
  return diffMin > 0 ? `in ${minutesText(abs)}` : `${minutesText(abs)} ago`
}

export function hourLabel(h: number): string {
  const d = new Date(Date.UTC(2000, 0, 1, h))
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' }).format(d)
}
