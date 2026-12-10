import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './styles.css'
import { SessionProvider } from './lib/session'
import Shell, { RequireSignIn } from './components/Shell'
import Landing from './pages/Landing'
import SignIn from './pages/SignIn'
import Blocks from './pages/Blocks'
import Join from './pages/Join'
import BlockLayout from './pages/BlockLayout'
import Today from './pages/Today'
import Knock from './pages/Knock'
import Neighbors from './pages/Neighbors'
import NeighborForm from './pages/NeighborForm'
import Places from './pages/Places'
import PlaceForm from './pages/PlaceForm'
import People from './pages/People'
import Report from './pages/Report'
import Settings from './pages/Settings'
import Privacy from './pages/Privacy'
import NotFound from './pages/NotFound'

if ('serviceWorker' in navigator) {
  // Only for push. Registered early so a tapped notification can open the app.
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Landing />} />
            <Route path="signin" element={<SignIn />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="join/:code" element={<Join />} />
            <Route element={<RequireSignIn />}>
              <Route path="blocks" element={<Blocks />} />
              <Route path="b/:blockId" element={<BlockLayout />}>
                <Route index element={<Today />} />
                <Route path="knock/:residentId" element={<Knock />} />
                <Route path="neighbors" element={<Neighbors />} />
                <Route path="neighbors/new" element={<NeighborForm />} />
                <Route path="neighbors/:residentId" element={<NeighborForm />} />
                <Route path="places" element={<Places />} />
                <Route path="places/new" element={<PlaceForm />} />
                <Route path="places/:placeId" element={<PlaceForm />} />
                <Route path="people" element={<People />} />
                <Route path="rounds/:roundId" element={<Report />} />
                <Route path="settings" element={<Settings />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  </StrictMode>,
)
