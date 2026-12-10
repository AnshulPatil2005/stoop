import { useCallback, useEffect, useRef, useState } from 'react'
import {
  backend,
  explain,
  type Assignment,
  type Block,
  type Checkin,
  type CoolPlace,
  type Member,
  type Progress,
  type Resident,
  type Round,
} from './backend'
import { isOpen } from './board'
import { useSession } from './sessionContext'

export type BlockData = {
  block: Block
  me: Member | null
  members: Member[]
  residents: Resident[] // only what row level security lets this person see
  places: CoolPlace[]
  rounds: Round[]
  current: Round | null
  assignments: Assignment[]
  checkins: Checkin[]
  progress: Progress | null
}

type State = { loading: boolean; error: string | null; data: BlockData | null; notFound: boolean }

// Everything a block page needs, in one round trip of parallel reads. While a
// round is open it polls (the backend has no realtime), and a clock ticks so
// "waiting" turns into "overdue" without a reload.
export function useBlock(blockId: string | undefined) {
  const { user } = useSession()
  const [state, setState] = useState<State>({ loading: true, error: null, data: null, notFound: false })
  const [now, setNow] = useState(() => new Date())
  const inFlight = useRef(false)

  const load = useCallback(async () => {
    if (!blockId || inFlight.current) return
    inFlight.current = true
    try {
      const db = backend()
      const [b, m, r, rd, pl] = await Promise.all([
        db.from('blocks').select('*').eq('id', blockId).maybeSingle(),
        db.from('members').select('*').eq('block_id', blockId).order('created_at'),
        db.from('residents').select('*').eq('block_id', blockId).order('full_name'),
        db.from('rounds').select('*').eq('block_id', blockId).order('opened_at', { ascending: false }).limit(30),
        db.from('cool_places').select('*').eq('block_id', blockId).order('name'),
      ])
      const err = b.error ?? m.error ?? r.error ?? rd.error ?? pl.error
      if (err) {
        setState((s) => ({ ...s, loading: false, error: explain(err, "Couldn't load this block.") }))
        return
      }
      if (!b.data) {
        setState({ loading: false, error: null, data: null, notFound: true })
        return
      }
      const rounds = (rd.data ?? []) as Round[]
      const t = new Date()
      const current = rounds.find((x) => isOpen(x, t)) ?? null
      let assignments: Assignment[] = []
      let checkins: Checkin[] = []
      let progress: Progress | null = null
      if (current) {
        const [a, c, p] = await Promise.all([
          db.from('assignments').select('*').eq('round_id', current.id),
          db.from('checkins').select('*').eq('round_id', current.id).order('at'),
          db.rpc('round_progress', { p_round: current.id }),
        ])
        assignments = (a.data ?? []) as Assignment[]
        checkins = (c.data ?? []) as Checkin[]
        const pr = p.data as Progress[] | Progress | null
        progress = Array.isArray(pr) ? (pr[0] ?? null) : pr
      }
      const members = (m.data ?? []) as Member[]
      setState({
        loading: false,
        error: null,
        notFound: false,
        data: {
          block: b.data as Block,
          me: members.find((x) => x.user_id === user?.id) ?? null,
          members,
          residents: (r.data ?? []) as Resident[],
          places: (pl.data ?? []) as CoolPlace[],
          rounds,
          current,
          assignments,
          checkins,
          progress,
        },
      })
      setNow(t)
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }))
    } finally {
      inFlight.current = false
    }
  }, [blockId, user?.id])

  useEffect(() => {
    void load()
  }, [load])

  const roundOpen = Boolean(state.data?.current)
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 5000)
    const poll = roundOpen ? setInterval(() => void load(), 8000) : null
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(tick)
      if (poll) clearInterval(poll)
      window.removeEventListener('focus', onFocus)
    }
  }, [roundOpen, load])

  return { ...state, now, reload: load }
}
