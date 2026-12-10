import { useEffect, useState } from 'react'
import { flush, onOutboxChange, queued, type Queued } from './outbox'

// The check-ins waiting on this phone, kept current as they're added or sent.
export function useQueued(): Queued[] {
  const [list, setList] = useState(queued)
  useEffect(() => onOutboxChange(() => setList(queued())), [])
  return list
}

// While anything is waiting: try at once, whenever the browser says it's back
// online, and every 15 seconds (phones often say "online" with no real signal).
export function useFlushWhileWaiting(enabled: boolean, waiting: boolean) {
  useEffect(() => {
    if (!enabled || !waiting) return
    const go = () => void flush()
    go()
    window.addEventListener('online', go)
    const t = setInterval(go, 15000)
    return () => {
      window.removeEventListener('online', go)
      clearInterval(t)
    }
  }, [enabled, waiting])
}
