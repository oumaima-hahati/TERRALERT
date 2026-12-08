import {initialLanguage,setUiLanguage} from '../../i18n/ui.mjs';
import {t} from '../../i18n/ui.mjs';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { rise, stage } from '../motion/transitions';
import { Moon, Sparkles, Sun, LayoutDashboard, Map, ChartNoAxesCombined, CloudSun, Box, Bell } from 'lucide-react';
import { studyArea } from '../../data/studyArea';
import { useStudyAreaData } from '../../hooks/useStudyAreaData';
import { Overview } from '../../pages/Overview';
import { Analytics } from '../../pages/Analytics';
import { Simulation } from '../../pages/Simulation';
import { useMapState } from '../../context/MapState';
import { mapLayers } from '../../data/mapLayers';
import { IconButton } from '../common/IconButton';
import { MapWorkspace } from '../map/MapWorkspace';
import { GeoAiPanel } from '../map/GeoAiPanel';
import { Alerts, Forecasts } from '../../pages/Monitoring';
import { useApiQuery } from '../../hooks/useApiQuery';
import { endpoints, readRecords } from '../../services/api';

const pages = [
  { id: 'overview', icon: LayoutDashboard, label: 'Overview' },
  { id: 'explore-map', icon: Map, label: 'Explore Map' },
  { id: 'analytics', icon: ChartNoAxesCombined, label: 'Analytics' },
  { id: 'forecasts', icon: CloudSun, label: 'Forecasts' },
  { id: 'simulation', icon: Box, label: '3D Simulation' },
  { id: 'alerts', icon: Bell, label: 'Alerts' },
];

function readRoute() {
  return pages.find(page => page.id === window.location.hash.slice(2).split('?')[0]) ?? pages[0];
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
  const reduced = useReducedMotion();
  const page = useSyncExternalStore(subscribeToRoute, readRoute);
  const isOverview = page.id === 'overview';
  const isExplore = page.id === 'explore-map';
  const isSimulation = page.id === 'simulation';
  const [theme, setTheme] = useState(initialTheme);
  const [language,setLanguage]=useState(initialLanguage);
  setUiLanguage(language);
  useLayoutEffect(()=>{document.documentElement.lang=language;try{localStorage.setItem('terralert-language',language)}catch{}},[language]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const data = useStudyAreaData();
  const { state, setState } = useMapState();
  useEffect(() => {
    if (['light','dark'].includes(state.geoAiTheme?.value)) setTheme(state.geoAiTheme.value);
  }, [state.geoAiTheme]);
  const selected = data.entries.find(entry => entry.code === state.selectedCommuneCode);
  const official = useApiQuery(endpoints.monitoringCommunes, { read: readRecords });
  const locations = official.data?.data ?? data.entries;
  const location = locations.find(entry => entry.code === state.selectedCommuneCode)
    ?? locations.find(entry => entry.name === 'Médina') ?? locations[0];
  const locationProps = { entries: locations, code: location?.code ?? '', onChange: selectLocation,
    selectedCode: state.selectedCommuneCode, inspect, openAssistant: () => setAssistantOpen(true) };

  function selectLocation(code) {
    setState(current => ({ ...current, selectedCommuneCode: code }));
  }

  function inspect(code, route) {
    if (code) selectLocation(code);
    window.location.hash = '/'+ route;
  }

  function closeAssistant() {
    setAssistantOpen(false);
    document.getElementById('open-geoai-header')?.focus();
  }

  useEffect(() => {
    if (isExplore || !assistantOpen) return;
    function closeOnEscape(event) {
      if (event.key === 'Escape') closeAssistant();
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isExplore, assistantOpen]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('terralert-theme', theme); } catch { /* optional preference */ }
  }, [theme]);

  useLayoutEffect(() => { window.scrollTo(0, 0); }, [page.id]);

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>{t("Skip to content")}</a>
      <header className="app-header">
        <div className="header-content">
          <Wordmark />
          <nav className="top-nav" aria-label={t("Tangier dashboard navigation")}>
            {pages.map(({ id, label, icon: NavIcon }) => (
              <a key={id} href={'#/' + id} aria-current={page.id === id ? 'page' : undefined}><NavIcon size={16} aria-hidden="true"/><span>{t(label)}</span></a>
            ))}
          </nav>
          <div className="header-actions">
            <span className="header-scope" title={t(studyArea.label)}>{t(studyArea.name)}</span>
            <div className="language-switch" role="group" aria-label="Language / Langue"><button type="button" aria-pressed={language==='en'} onClick={()=>setLanguage('en')}>EN</button><span aria-hidden="true">/</span><button type="button" aria-pressed={language==='fr'} onClick={()=>setLanguage('fr')}>FR</button></div>
            <IconButton icon={theme === 'dark' ? Sun : Moon} label={t(theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')}
              onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')} />
            <IconButton icon={Sparkles} id="open-geoai-header" label={t("Open GeoAI")} aria-controls="geoai-panel"
              aria-expanded={assistantOpen} onClick={() => setAssistantOpen(current => !current)} />
          </div>
        </div>
      </header>
      <main className={isOverview ? 'overview-layout' : isExplore ? 'explore-layout' : isSimulation ? 'simulation-layout' : 'monitor-layout'}
        id="main-content" tabIndex={-1}>
        {isOverview && <Overview entries={locations} code={state.selectedCommuneCode} name={location?.name}
          onChange={selectLocation} inspect={inspect} />}
        {isSimulation && <Simulation />}
        {!isOverview && !isExplore && !isSimulation && (
          <m.section key={page.id} variants={stage} initial={reduced ? false : "initial"} animate="enter" aria-labelledby="page-title">
            <m.header variants={rise} className="page-masthead">
              <p className="eyebrow">{t(studyArea.label)}</p>
              <h1 id="page-title">{t(page.label)}</h1>
              <p className="masthead-description">{t({
                analytics: 'Explore past weather, compare communes and understand hazard patterns.',
                forecasts: 'See upcoming weather and possible natural hazards across the 11 communes.',
                simulation: 'Explore flood mechanisms through an interactive 3D environment in Dar Chaoui.',
                alerts: 'Review qualifying hazard forecasts and monitoring status.',
              }[page.id])}</p>
            </m.header>
            {page.id === 'analytics' && <Analytics {...locationProps} />}
            {page.id === 'forecasts' && <Forecasts {...locationProps} mapEntries={data.entries} boundaryFeed={data.datasets.communes} />}
            {page.id === 'alerts' && <Alerts {...locationProps} />}
          </m.section>
        )}
        <MapWorkspace visible={isOverview || isExplore} expanded={isExplore} data={data} location={location} locations={locations}
          assistantOpen={assistantOpen} setAssistantOpen={setAssistantOpen} />
      </main>
      {!isExplore && <div className="global-geoai">
        <AnimatePresence>{assistantOpen &&
          <GeoAiPanel boundaryEntries={data.entries} entry={selected ?? location} entries={locations} activeLayers={mapLayers.filter(layer => state.layers[layer.id])}
            onClose={closeAssistant} />}
        </AnimatePresence>
      </div>}
      {!isExplore && !isSimulation && <footer className="app-footer">
        <span>FAIDA Amrou · HAHATI Oumaima · MAHMOUD Rayane</span>
        <span>{t("For emergency warnings, follow official channels.")}</span>
      </footer>}
    </>
  );
}
