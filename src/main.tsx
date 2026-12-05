import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { autoSync } from './sync'
import { startLernzeit } from './lernzeit'
import { registerSW } from 'virtual:pwa-register'

autoSync()
startLernzeit()

// Neue Version sofort übernehmen: Sonst bleibt die App auf dem Handy-Startbildschirm tagelang auf dem alten Stand.
// Beim Öffnen/Zurückholen und stündlich nachsehen; gibt es eine neue Version, lädt die Seite einmal neu.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return
    const pruefen = () => { if (navigator.onLine) void reg.update().catch(() => {}) }
    setInterval(pruefen, 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pruefen() })
  },
})

// HashRouter, weil GitHub Pages keine SPA-Rewrites kann.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
)
