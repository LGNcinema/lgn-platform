import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import AdminApp from './admin/AdminApp.tsx'
import { PreviewFrame } from './admin/PreviewFrame.tsx'
import { startClientDetection } from './client'
import { prefetchForPage } from './prefetch'
import { SiteGate } from './components/chrome/SiteGate'

// The public site picks its phone or desktop layout by width (client.ts). The
// admin, and its preview iframe, are desktop-only.
if (window.location.pathname.startsWith('/admin')) document.documentElement.dataset.client = 'desktop'
else startClientDetection()

// Ask for the opening page's text now, in parallel with React's first draw.
prefetchForPage(window.location)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* Internal admin portal. Everything else is the public site, unchanged. */}
        {/* The admin Preview tab's iframe; empty unless that tab posts it a story. */}
        <Route path="/admin/preview-frame" element={<PreviewFrame />} />
        <Route path="/admin/*" element={<AdminApp />} />
        {/* Until the public launch, the site behind one password (SiteGate). */}
        <Route path="*" element={<SiteGate><App /></SiteGate>} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
