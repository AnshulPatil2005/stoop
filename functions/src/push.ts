// Web Push, with the VAPID private key read once from SSM Parameter Store.

import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { sendNotification, setVapidDetails } from 'web-push'

export type Message = { title: string; body: string; tag: string; url: string; urgent?: boolean }

type Db = {
  from: (table: string) => any // eslint-disable-line @typescript-eslint/no-explicit-any
}

let ready: Promise<void> | null = null

function setUp(): Promise<void> {
  ready ??= (async () => {
    const ssm = new SSMClient({})
    const out = await ssm.send(new GetParameterCommand({ Name: process.env.VAPID_PRIVATE_KEY_PARAM!, WithDecryption: true }))
    setVapidDetails(process.env.APP_URL!, process.env.VAPID_PUBLIC_KEY!, out.Parameter!.Value!)
  })()
  return ready
}

type Subscription = { id: string; endpoint: string; p256dh: string; auth_key: string }

// Sends one message to every device the given users turned alerts on for.
// Returns how many were delivered; drops subscriptions the push service says
// are gone.
export async function pushToUsers(db: Db, userIds: string[], msg: Message): Promise<number> {
  if (userIds.length === 0) return 0
  const { data, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth_key').in('user_id', userIds)
  if (error) throw new Error(`push_subscriptions: ${error.message}`)
  if (!data?.length) return 0
  await setUp()
  let delivered = 0
  await Promise.all(
    ((data ?? []) as Subscription[]).map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, JSON.stringify(msg), {
          TTL: 3 * 3600,
          urgency: msg.urgent ? 'high' : 'normal',
          topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32),
        })
        delivered++
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('id', s.id)
        else console.warn('push failed', status, (e as Error).message)
      }
    }),
  )
  return delivered
}
