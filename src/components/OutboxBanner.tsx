import { discard, flush } from '../lib/outbox'
import { useSession } from '../lib/sessionContext'
import { useFlushWhileWaiting, useQueued } from '../lib/useOutbox'

export default function OutboxBanner() {
  const { user } = useSession()
  const list = useQueued()
  const waiting = list.filter((q) => !q.refused)
  const refused = list.filter((q) => q.refused)
  useFlushWhileWaiting(Boolean(user), waiting.length > 0)

  if (list.length === 0) return null
  return (
    <div className="outbox" role="status">
      <div className="wrap">
        {waiting.length > 0 && (
          <p>
            {waiting.length === 1
              ? `Your check-in for ${waiting[0].residentName} is saved on this phone`
              : `${waiting.length} check-ins are saved on this phone`}{' '}
            and will be sent when there's signal.{' '}
            <button className="link" onClick={() => void flush()}>
              Try now
            </button>
          </p>
        )}
        {refused.map((q) => (
          <p key={q.key} className="error">
            The check-in for {q.residentName} couldn't be sent: {q.refused}{' '}
            <button className="link" onClick={() => discard(q.key)}>
              Dismiss
            </button>
          </p>
        ))}
      </div>
    </div>
  )
}
