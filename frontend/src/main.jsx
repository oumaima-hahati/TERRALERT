import { createRoot } from 'react-dom/client';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import { AppShell } from './components/layout/AppShell';
import { MapStateProvider } from './context/MapState';
import './style.css';
import './dashboard.css';
import './design-preview.css';

createRoot(document.getElementById('root')).render(
  <MapStateProvider>
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict><AppShell /></LazyMotion>
    </MotionConfig>
  </MapStateProvider>,
);
