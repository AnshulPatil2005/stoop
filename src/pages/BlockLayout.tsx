import { NavLink, Outlet, useParams } from 'react-router-dom'
import { Page } from '../components/Shell'
import type { BlockCtx } from '../lib/blockContext'
import { useBlock } from '../lib/useBlock'

export default function BlockLayout() {
  const { blockId } = useParams()
  const state = useBlock(blockId)

  if (state.loading && !state.data) {
    return (
      <Page>
        <p className="muted">Loading the block…</p>
      </Page>
    )
  }
  if (state.notFound) {
    return (
      <Page>
        <h1>No such block</h1>
        <p>Either it doesn't exist or you're not on it. Ask your captain for the invite code.</p>
      </Page>
    )
  }
  if (!state.data) {
    return (
      <Page>
        <p className="error">{state.error ?? "Couldn't load the block."}</p>
        <button onClick={() => void state.reload()}>Try again</button>
      </Page>
    )
  }

  const { block, me } = state.data
  const isCaptain = me?.role === 'captain'
  const base = `/b/${block.id}`
  const ctx: BlockCtx = { ...state, data: state.data, isCaptain }

  return (
    <>
      {block.is_demo && (
        <div className="banner-demo">
          <div className="wrap">
            Demo block. Every neighbor, volunteer, address and phone number here is made up.
          </div>
        </div>
      )}
      <div className="blockbar">
        <div className="wrap">
          <strong>{block.name}</strong>
          <nav aria-label="Block">
            <NavLink end to={base} className={({ isActive }) => (isActive ? 'active' : '')}>
              Today
            </NavLink>
            {isCaptain && (
              <NavLink to={`${base}/neighbors`} className={({ isActive }) => (isActive ? 'active' : '')}>
                Neighbors
              </NavLink>
            )}
            <NavLink to={`${base}/places`} className={({ isActive }) => (isActive ? 'active' : '')}>
              Cool places
            </NavLink>
            <NavLink to={`${base}/people`} className={({ isActive }) => (isActive ? 'active' : '')}>
              {isCaptain ? 'Volunteers' : 'You'}
            </NavLink>
            {isCaptain && (
              <NavLink to={`${base}/settings`} className={({ isActive }) => (isActive ? 'active' : '')}>
                Settings
              </NavLink>
            )}
          </nav>
          {state.error && <span className="error small">{state.error}</span>}
        </div>
      </div>
      <Outlet context={ctx} />
    </>
  )
}
