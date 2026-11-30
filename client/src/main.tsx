import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { i18nReady } from './i18n';
import './index.css';
import App from './App';
import { registerServiceWorker } from './lib/pwa';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ChatProvider } from './components/chat/Chat';
import { LiveEventsConnection } from './hooks/useLiveEvents';

void i18nReady.finally(() =>
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <LiveEventsConnection />
            <ChatProvider>
              <App />
            </ChatProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
  ),
);

void registerServiceWorker();

// Start geklappt: Sperre gegen Neulade-Schleifen bei fehlenden Teil-Dateien zurücksetzen
setTimeout(() => {
  try {
    sessionStorage.removeItem('zb-chunk-reload');
  } catch {
    /* egal */
  }
}, 10_000);
