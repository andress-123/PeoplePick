import React from 'react'
import ReactDOM from 'react-dom/client'
import { inject } from '@vercel/analytics'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/inter/900.css'
import App from './App.jsx'
import './index.css'

// Analítica de Vercel: sin cookies, no hace falta banner de consentimiento.
inject()

// peoplepick.app/metricas → panel de métricas (solo admins), cargado aparte para no pesar en la web
const Metrics = React.lazy(() => import('./Metrics.jsx'))
const isMetrics = window.location.pathname.replace(/\/+$/, '') === '/metricas'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>{isMetrics ? <React.Suspense fallback={null}><Metrics /></React.Suspense> : <App />}</React.StrictMode>
)
