import { useSyncExternalStore } from 'react';
import { StudyAreaMap } from '../map/StudyAreaMap';
import { Overview } from '../../pages/Overview';

const pages = [
  { id: 'overview', label: 'Overview' },
  { id: 'explore-map', label: 'Explore Map' },
  { id: 'analytics', label: 'Analytics', summary: 'Commune comparisons and historical datasets are planned for this view.' },
  { id: 'forecasts', label: 'Forecasts', summary: 'Commune weather forecasts and forecast timelines are planned for this view.' },
  { id: 'alerts', label: 'Alerts', summary: 'Active and historical research alerts are planned for this view.' },
  { id: 'methodology', label: 'Methodology', summary: 'Project data sources, model documentation, and validation status are planned for this view.' },
];

function readRoute() {
  return pages.find((page) => page.id === window.location.hash.slice(2)) ?? pages[0];
}

function subscribeToRoute(listener) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function AppShell() {
  const page = useSyncExternalStore(subscribeToRoute, readRoute);
  const isOverview = page.id === 'overview';
  const isExplore = page.id === 'explore-map';

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>Skip to content</a>
      <header className="app-header">
        <div className="header-content">
          <a className="wordmark" href="#/overview" aria-label="TERRALERT overview">TERRALERT</a>
          <nav className="top-nav" aria-label="Main navigation">
            {pages.map(({ id, label }) => (
              <a key={id} href={`#/${id}`} aria-current={page.id === id ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
        </div>
      </header>
      <main id="main-content" className="workspace" tabIndex={-1}>
        {isOverview && <Overview />}
        {isExplore && (
          <div className="page-intro">
            <h1>Explore Map</h1>
            <p>Explore commune boundaries, territorial indicators, and the river network.</p>
          </div>
        )}
        {page.summary && (
          <div className="page-intro">
            <h1>{page.label}</h1>
            <p>{page.summary}</p>
          </div>
        )}
        <StudyAreaMap visible={isOverview || isExplore} expanded={isExplore} />
      </main>
      <footer className="app-footer">TERRALERT is an academic research prototype. Use official emergency channels for warnings.</footer>
    </>
  );
}
