import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/gabarito'
import '@fontsource-variable/shantell-sans'
import './styles.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Installable shell; the game itself still needs a connection.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
