import { createRoot } from 'react-dom/client';
import { AppShell } from './components/layout/AppShell';
import { MapStateProvider } from './context/MapState';
import './style.css';

createRoot(document.getElementById('root')).render(
  <MapStateProvider>
    <AppShell />
  </MapStateProvider>,
);
