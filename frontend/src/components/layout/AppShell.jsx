import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Moon, Sparkles, Sun } from 'lucide-react';
import { studyArea } from '../../data/studyArea';
import { useStudyAreaData } from '../../hooks/useStudyAreaData';
import { Overview, OverviewCoverage } from '../../pages/Overview';
import { IconButton } from '../common/IconButton';
import { MapWorkspace } from '../map/MapWorkspace';

const pages = [
  { id: 'overview', label: 'Overview' },
  { id: 'explore-map', label: 'Explore Map' },
  { id: 'analytics', label: 'Analytics', summary: 'Historical comparisons for the monitored communes of Tangier are planned for this view.' },
  { id: 'forecasts', label: 'Forecasts', summary: 'Weather and hazard forecast timelines for the monitored communes of Tangier are planned for this view.' },
  { id: 'alerts', label: 'Alerts', summary: 'Pipeline status and research alert candidates for Tangier are planned for this view.' },
  { id: 'methodology', label: 'Methodology', summary: 'Data sources, model documentation, and validation status for the Tangier monitoring project are planned for this view.' },
];

function readRoute() {
  return pages.find(page => page.id === window.location.hash.slice(2)) ?? pages[0];
}

function subscribeToRoute(listener) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function initialTheme() {
  try {
    const stored = localStorage.getItem('terralert-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // System theme remains available when storage is restricted.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function Wordmark() {
  return (
    <a className="wordmark" href="#/overview" aria-label="TERRALERT Tangier overview">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true"
        stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 15.5 14 8l12 7.5-12 7.7L2 15.5Z" />
        <path d="M7 12.5 14 3.8l7 8.7M14 8v7.4m-6.5 3.7L14 15.4l6.5 3.7" />
      </svg>
      TERRALERT
    </a>
  );
}

export function AppShell() {
  const page = useSyncExternalStore(subscribeToRoute, readRoute);
  const isOverview = page.id === 'overview';
  const isExplore = page.id === 'explore-map';
  const [theme, setTheme] = useState(initialTheme);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const data = useStudyAreaData();

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('terralert-theme', theme); } catch { /* optional preference */ }
  }, [theme]);

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>Skip to content</a>
      <header className="app-header">
        <div className="header-content">
          <Wordmark />
          <nav className="top-nav" aria-label="Tangier dashboard navigation">
            {pages.map(({ id, label }) => (
              <a key={id} href={'#/' + id} aria-current={page.id === id ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
          <div className="header-actions">
            <span className="header-scope" title={studyArea.label}>{studyArea.name}</span>
            <IconButton icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')} />
            <IconButton icon={Sparkles} id="open-geoai-header" label="Open GeoAI" aria-controls="geoai-panel"
              aria-expanded={isExplore && assistantOpen} onClick={() => {
                setAssistantOpen(!isExplore || !assistantOpen);
                if (!isExplore) window.location.hash = '/explore-map';
              }} />
          </div>
        </div>
      </header>
      <main className={isOverview ? 'overview-layout' : isExplore ? 'explore-layout' : 'placeholder-layout'}
        id="main-content" tabIndex={-1}>
        {isOverview && <Overview />}
        {page.summary && (
          <section aria-labelledby="page-title">
            <p className="eyebrow">{studyArea.label}</p>
            <h1 id="page-title">{page.label}</h1><p className="muted">{page.summary}</p>
          </section>
        )}
        <MapWorkspace visible={isOverview || isExplore} expanded={isExplore} data={data}
          assistantOpen={assistantOpen} setAssistantOpen={setAssistantOpen} />
        {isOverview && <OverviewCoverage datasets={data.datasets} />}
      </main>
      {!isExplore && <footer className="app-footer">
        <span>{studyArea.label}</span>
        <span>Research platform · Use official channels for emergency warnings.</span>
      </footer>}
    </>
  );
}
