import { createClient } from '@aws-amplifygen3/backend-client-js'

// One client for the whole page. It is `anon` until someone signs in, then it
// sends their token with every call, so the database's row level security
// decides what each person can read. Nothing here can bypass that.

type Client = ReturnType<typeof createClient<any>>
let client: Client | undefined

export function backend(): Client {
  if (!client) {
    const url = import.meta.env.AMPLIFY_BACKEND_URL as string
    const key = import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY as string
    if (!url || !key) {
      throw new Error('This build has no backend configured (AMPLIFY_BACKEND_URL is empty).')
    }
    client = createClient(url, key)
  }
  return client
}

export type Block = {
  id: string
  name: string
  lat: number
  lon: number
  timezone: string
  units: 'C' | 'F'
  feels_like_threshold_c: number
  night_threshold_c: number
  check_by_hour: number
  emergency_number: string
  invite_code: string
  is_demo: boolean
  created_by: string
  created_at: string
}

export type Member = {
  id: string
  block_id: string
  user_id: string | null
  role: 'captain' | 'knocker'
  display_name: string
  phone: string | null
  home_lat: number | null
  home_lon: number | null
  available: boolean
  created_at: string
}

export type Resident = {
  id: string
  block_id: string
  full_name: string
  address: string
  lat: number
  lon: number
  phone: string | null
  contact_pref: 'knock' | 'call' | 'either'
  risk_factors: string[]
  access_notes: string | null
  emergency_contact: string | null
  consent_note: string
  language: 'en' | 'es' | null
  active: boolean
  created_at: string
}

export type CoolPlace = {
  id: string
  block_id: string
  name: string
  address: string
  lat: number
  lon: number
  hours: string | null
  note: string | null
  created_at: string
}

export type Round = {
  id: string
  block_id: string
  trigger: 'hot_day' | 'hot_night' | 'both' | 'manual' | 'drill'
  reason: string
  feels_like_max_c: number | null
  night_min_c: number | null
  opened_at: string
  check_by: string
  ends_at: string
  closed_at: string | null
  opened_by: string | null
}

export type Assignment = {
  id: string
  round_id: string
  block_id: string
  resident_id: string
  member_id: string
  rank: 1 | 2
  visible_from: string
  distance_m: number | null
}

export type Outcome = 'ok' | 'needs_help' | 'emergency' | 'no_answer'

export type Checkin = {
  id: string
  round_id: string
  block_id: string
  resident_id: string
  member_id: string | null
  recorded_by: string
  at: string
  received_at: string
  method: 'knock' | 'call'
  outcome: Outcome
  indoor_temp_c: number | null
  cooling: 'ac_working' | 'fan_only' | 'none' | null
  has_water: boolean | null
  warning_signs: string[]
  note: string | null
}

export type Progress = {
  total: number
  ok: number
  needs_help: number
  emergency: number
  no_answer: number
  waiting: number
  overdue: number
}

type ErrorLike = { code?: string; message?: string; status?: number } | null | undefined

// A plain sentence for a failed call. error.message is for the console.
export function explain(error: ErrorLike, fallback = 'Something went wrong. Try again.'): string {
  if (!error) return fallback
  if (error.status === 0) return "Can't reach Stoop's server. Check your connection and try again."
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'That email and password do not match.'
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
    case 'USER_ALREADY_EXISTS':
      return 'There is already an account with that email. Sign in instead.'
    case 'PASSWORD_TOO_SHORT':
      return 'Use a password of at least 10 characters.'
    case '42501':
      return error.message && !error.message.startsWith('permission denied')
        ? error.message
        : "You don't have permission to do that."
    case 'WRITE_CONFLICT':
      return "That change wasn't allowed. It may have been made already, or the round may have ended."
    case 'P0001':
    case 'P0002':
    case '22023':
      return error.message ?? fallback
    case 'DB_UNAVAILABLE':
      return 'The database is waking up. Try again in a few seconds.'
    default:
      console.warn('Stoop call failed', error)
      return fallback
  }
}
