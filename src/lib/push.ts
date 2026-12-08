import { backend } from './backend'

// Web Push, so a phone buzzes when a round opens or a neighbor is handed to
// you as their backup. Free, no app store: the browser's own push service.
// The scheduled sentinel (functions/) sends them; this file only subscribes.

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? ''
const NOTIFY_URL = (import.meta.env.VITE_NOTIFY_URL as string | undefined) ?? ''

export type PushState = 'on' | 'off' | 'denied' | 'unsupported' | 'unconfigured'

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (!VAPID_PUBLIC_KEY) return 'unconfigured'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'on' : 'off'
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (!VAPID_PUBLIC_KEY) return 'unconfigured'
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
  const json = sub.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('The browser returned an incomplete subscription.')
  // One row per device per person. Replace rather than update.
  await backend().from('push_subscriptions').delete().eq('endpoint', json.endpoint)
  const { error } = await backend()
    .from('push_subscriptions')
    .insert({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth_key: json.keys.auth })
  if (error) throw new Error(error.message)
  return 'on'
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await backend().from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

// Ask the sentinel to send the pushes that follow something a person just did:
// opening a round, or a check-in that needs someone (no answer, help, an
// emergency). It checks the caller's token against the database before
// sending anything. Best effort: the app works without it.
async function notify(body: Record<string, string>): Promise<boolean> {
  if (!NOTIFY_URL) return false
  try {
    const { data } = await backend().auth.getSession()
    const token = data?.session?.access_token
    if (!token) return false
    const res = await fetch(NOTIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
    return res.ok
  } catch (err) {
    console.warn('notify failed', err)
    return false
  }
}

export const notifyRoundOpened = (roundId: string) => notify({ action: 'round-opened', round_id: roundId })
export const notifyCheckin = (checkinId: string) => notify({ action: 'checkin-saved', checkin_id: checkinId })
