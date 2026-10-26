import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { AuthProvider } from './lib/auth'
import { ThemeProvider } from './lib/theme'
import ErrorBoundary from './components/ErrorBoundary'
import { installGlobalCrashLog } from './lib/crashLog'

installGlobalCrashLog()

// ErrorBoundary is outermost on purpose: a crash in the theme or auth
// providers would otherwise still blank the app.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
)
