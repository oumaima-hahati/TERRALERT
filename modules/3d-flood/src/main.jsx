import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)


// TERRALERT_THEME_SYNC
function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
  }
}

try {
  applyTheme(localStorage.getItem('terralert-theme') || 'dark');
} catch {
  applyTheme('dark');
}

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;
  if (event.source !== window.parent) return;
  if (event.data?.type === 'terralert-theme') {
    applyTheme(event.data.theme);
  }
});
