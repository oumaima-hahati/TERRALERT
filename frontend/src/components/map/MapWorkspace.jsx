import {useApiQuery} from '../../hooks/useApiQuery';
import {useViewContext} from '../../geoai/useViewContext';
import {floodClass,verifiedMap} from './flood-display.mjs';
import {t} from '../../i18n/ui.mjs';
import { MapDatePicker } from './MapDatePicker';
import { useImpactAssessment } from '../impact/ImpactPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { rise } from '../motion/transitions';
import { Focus, Layers, LocateFixed, Map, Minus, Plus, Sparkles, Waves } from 'lucide-react';
import { useMapState } from '../../context/MapState';
import { basemaps, historicalProfiles, mapLayers } from '../../data/mapLayers';
import { studyArea } from '../../data/studyArea';
import { IconButton } from '../common/IconButton';
import { LayerStatus } from '../common/LayerStatus';
import { CommuneInspector } from './CommuneInspector';
import { CommuneSearch } from './CommuneSearch';
import { GeoAiPanel } from './GeoAiPanel';
import { LayerManager, MapLegend } from './LayerManager';
import { fitMap, StudyAreaMap } from './StudyAreaMap';
import { FloodControls, FloodLegend, useFloodForecast } from './FloodForecast';
import { nextCommuneCode } from './flood-display.mjs';

const compact = '(max-width: 759px)';
const singlePanel = '(max-width: 1199px)';


function formatMapDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return `${day}-${month}-${year}`;
}

function parseMapDate(value) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim());

  if (!match) return null;

  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);

  if (!Number.isFinite(date.getTime())) return null;
  if (date.toISOString().slice(0, 10) !== iso) return null;

  return iso;
}

export function MapWorkspace({ visible, expanded, data, location, locations, assistantOpen, setAssistantOpen }) {
  const { state, setState } = useMapState();
  const { datasets, entries } = data;
  const { communes, rivers } = datasets;
  const map = useRef(null);
  const [floodOpen, setFloodOpen] = useState(false);
  useEffect(() => {
    setState(current => current.dashboardFloodOpen === floodOpen ? current : { ...current, dashboardFloodOpen: floodOpen });
  }, [floodOpen, setState]);
  useEffect(() => {
    if (typeof state.geoAiFlood?.value === 'boolean') setFloodOpen(state.geoAiFlood.value);
  }, [state.geoAiFlood]);
  const [floodLayer, setFloodLayer] = useState('hazard');
  const [hcpHazard,setHcpHazard]=useState('');
  const showFloodGrid = false;
  const flood = useFloodForecast(visible && expanded && floodOpen, 'grid');
  const contextCommuneForecast=useApiQuery('/flood/forecast/map',{enabled:visible&&expanded&&floodOpen&&Boolean(flood.time&&flood.meta?.run_id),query:{level:'commune',valid_at:flood.time,run_id:flood.meta?.run_id},pollMs:60000});
  const contextFlood=verifiedMap(contextCommuneForecast.data,flood.meta,'commune',flood.time);
  useViewContext('mapForecast',visible&&expanded&&floodOpen?{time:flood.time,hazard:'flood',freshness:contextFlood?.freshness,layer:floodLayer,rows:(contextFlood?.features||[]).filter(f=>f.properties?.commune_code).map(f=>({code:f.properties.commune_code,name:entries.find(e=>e.code===f.properties.commune_code)?.name||f.properties.commune_code,label:floodClass(f.properties.hazard_display_status)[0]}))}:null);
  const handledFocus = useRef(0);
  const [completedFocus, setCompletedFocus] = useState(null);
  const reduced = useReducedMotion();
  const [layersOpen, setLayersOpen] = useState(() => !window.matchMedia(compact).matches);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(singlePanel).matches);
  const assistantTrigger = useRef('open-geoai-header');

  useEffect(() => {
    const media = window.matchMedia(singlePanel);
    const onChange = event => setNarrow(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const activeLayers = mapLayers.filter(layer => state.layers[layer.id]);
  const selected = entries.find(entry => entry.code === state.selectedCommuneCode);
  const metric = activeLayers.find(layer => layer.field);
  const hcpActive=metric?.dataset==='hcp';
  const outlinedHazard=floodOpen?'flood':hcpHazard;
  const hcpImpact=useImpactAssessment({enabled:visible&&expanded&&hcpActive&&Boolean(outlinedHazard),validAt:floodOpen?flood.time:undefined,runId:floodOpen?flood.meta?.run_id:undefined,includeFlood:floodOpen&&Boolean(flood.time&&flood.meta?.freshness==='fresh')});
  const outlinedCodes=hcpImpact.data?.signals?.filter(s=>s.hazard===outlinedHazard).map(s=>s.code)??[];
  const product = historicalProfiles[metric?.dataset];
  const temporal = ['weather', 'anomalies'].includes(metric?.dataset);
  const fallbackStart = metric?.dataset === 'anomalies' ? '2024-01-01' : '2025-01-01';
  const historicalValues = product && selected
    ? datasets[metric.dataset].data?.features?.find(feature => feature.properties?.commune_code === selected.code)?.properties
    : null;
  const historical = historicalValues && { ...product, values: historicalValues };
  const basemap = basemaps.find(item => item.id === state.basemap) ?? basemaps[0];

  function restoreFocus(id) {
    window.requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));
  }

  const selectCommune = useCallback((entry, zoom = false) => {
    const code = nextCommuneCode(state.selectedCommuneCode, entry.code, zoom);
    setState(current => ({ ...current, selectedCommuneCode: code, ...(code === null ? { focusCommune: null } : {}) }));
    setInspectorOpen(code !== null);
    setAssistantOpen(false);
    if (window.matchMedia(compact).matches) setLayersOpen(false);
    if (zoom) fitMap(map.current, entry.feature, true, !reduced);
    return code !== null;
  }, [setAssistantOpen, setState, state.selectedCommuneCode, reduced]);

  useEffect(() => {
    if (!expanded || !selected || !state.focusCommune || handledFocus.current === state.focusCommune) return;
    const completeFocus = () => setCompletedFocus(state.focusToken);
    let currentMap;
    const frame = window.requestAnimationFrame(() => {
      currentMap = map.current;
      if (!currentMap) return;
      handledFocus.current = state.focusCommune;
      currentMap.stop();
      currentMap.invalidateSize({ pan: false });
      currentMap.once('moveend', completeFocus);
      fitMap(currentMap, selected.feature, true, !reduced);
      setInspectorOpen(true);
      if (window.matchMedia(compact).matches) setLayersOpen(false);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      currentMap?.off('moveend', completeFocus);
    };
  }, [expanded, selected?.feature, state.focusCommune, state.focusToken, reduced]);

  const closeAssistant = useCallback(() => {
    setAssistantOpen(false);
    restoreFocus(assistantTrigger.current);
    assistantTrigger.current = 'open-geoai-header';
  }, [setAssistantOpen]);

  useEffect(() => {
    if (!visible || !expanded) return;
    function closeOnEscape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (assistantOpen) closeAssistant();
      else if (inspectorOpen) {
        setInspectorOpen(false);
        restoreFocus('commune-profile-button');
      } else if (layersOpen) {
        setLayersOpen(false);
        restoreFocus('layers-button');
      }
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [visible, expanded, assistantOpen, inspectorOpen, layersOpen, closeAssistant]);

  const showInspector = expanded && inspectorOpen && selected && !assistantOpen;
  const showLayers = expanded && layersOpen && !(narrow && (showInspector || assistantOpen));
  const showAssistant = expanded && assistantOpen;

  return (
    <section className={'map-workspace ' + (expanded ? 'map-workspace-full' : 'map-workspace-preview')}
      data-layers-open={showLayers} data-completed-focus={completedFocus}
      style={{
        '--opacity-commune': (state.opacity.communes ?? 100) / 100,
        '--opacity-rivers': (state.opacity.rivers ?? 100) / 100,
        '--opacity-indicator': (state.opacity[metric?.id] ?? 100) / 100,
      }}
      hidden={!visible} aria-labelledby="map-title">
      <StudyAreaMap datasets={datasets} entries={entries} visible={visible} basemap={basemap}
        metric={expanded && floodOpen && !hcpActive ? undefined : metric} activeLayers={activeLayers} hazardOutline={expanded && hcpActive && outlinedHazard ? {kind:outlinedHazard,codes:outlinedCodes} : null} mapRef={map} onSelect={selectCommune}
        flood={expanded && floodOpen && !hcpActive ? {
          ...flood,
          layer: floodLayer,
          showGrid: showFloodGrid
        } : null} />
      {expanded ? (
        <>
          <m.div className="map-toolbar" variants={rise} initial={reduced ? false : "initial"} animate="enter">
            <h1 className="map-title" id="map-title"><span>{t(studyArea.label)}</span></h1>
            <div className="map-toolbar-actions">
              <IconButton icon={Layers} label={showLayers ? 'Hide layers' : 'Show layers'} id="layers-button"
                aria-controls="layer-manager" aria-expanded={showLayers}
                onClick={() => {
                  if (!showLayers && narrow) {
                    setInspectorOpen(false);
                    setAssistantOpen(false);
                  }
                  setLayersOpen(!showLayers);
                }} />
              <CommuneSearch entries={entries} selected={selected} onSelect={entry => selectCommune(entry, true)} />
              <label className="basemap-control">
                <Map size={17} aria-hidden="true" />
                <select aria-label="Basemap" value={basemap.id}
                  onChange={event => {
                    const value = event.target.value;
                    setState(current => ({ ...current, basemap: value }));
                  }}>
                  {basemaps.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>

              <button
                type="button"
                className="basemap-control flood-toolbar-button"
                aria-pressed={floodOpen}
                title={floodOpen ? 'Hide flood forecast' : 'Show flood forecast'}
                onClick={() => setFloodOpen(v => !v)}
              >
                <Waves size={17} aria-hidden="true" />
                <span>{t("Flood forecast")}</span>
              </button>
            </div>

            {hcpActive && !floodOpen && <label className="active-map-period">{t("Forecast overlay")} <select value={hcpHazard} onChange={e=>setHcpHazard(e.target.value)}><option value="">{t("None")}</option><option value="heatwave">{t("Heatwave areas")}</option><option value="coldwave">{t("Cold-wave areas")}</option><option value="wildfire">{t("High fire danger areas")}</option></select></label>}
            {hcpActive && outlinedHazard && <p className="hcp-map-note">Amber dashed borders: communes with qualifying forecasts. {hcpImpact.status==='ready' ? (hcpImpact.data.status[outlinedHazard]?.assessed===0?'Forecast unavailable':outlinedCodes.length?new Set(outlinedCodes).size+' communes concerned':'No qualifying events'):'Checking forecast…'}. Not actual affected footprints.</p>}
            {floodOpen && <div className="flood-map-controls"><FloodControls feed={flood} compact />
              <label>
                Flood visualization
                <select value={floodLayer}
                  onChange={e => setFloodLayer(e.target.value)}
                  disabled={showFloodGrid}>
                  <option value="hazard">{t("Hybrid flood model")}</option>


                  <option value="rainfall">{t("Rainfall indicator")}</option>
                </select>
              </label>



              {flood.data && !hcpActive && <div className="flood-map-legend">
                <FloodLegend data={flood.data}
                  layer={floodLayer}
                  showGrid={showFloodGrid} />
              </div>}
              <p className="panel-note">{t("Experimental screening · not inundation boundaries.")}</p></div>}
            {!floodOpen && temporal && <form className="active-map-period" key={metric.dataset + state.dateRange.start + state.dateRange.end}
                onSubmit={event => {
                  event.preventDefault();
                  const dates = new FormData(event.currentTarget);
                  const start = parseMapDate(dates.get('from'));
                  const end = parseMapDate(dates.get('to'));

                  for (const [name, value] of [
                    ['from', start], ['to', end]
                  ]) {
                    const field = event.currentTarget.elements[name];
                    field.setCustomValidity(
                      value ? '' : 'Enter a valid date in DD-MM-YYYY format.'
                    );
                    if (!value) {
                      field.reportValidity();
                      return;
                    }
                  }
                  if (start > end) {
                    event.currentTarget.elements.to.setCustomValidity('Choose an end date on or after the start date.');
                    event.currentTarget.reportValidity();
                    return;
                  }
                  setState(current => ({ ...current, dateRange: { start, end } }));
                }}>
              <div className="map-date-control"><span>{t("From")}</span><MapDatePicker name="from" defaultValue={formatMapDate(state.dateRange.start ?? fallbackStart)} /></div>
              <div className="map-date-control"><span>{t("To")}</span><MapDatePicker name="to" defaultValue={formatMapDate(state.dateRange.end ?? '2025-12-31')} /></div>
              <button className="text-button" type="submit">{t("Apply dates")}</button>
            </form>}
            {state.dateRange.start && <div className="active-map-period">
              <span>{formatMapDate(state.dateRange.start)} – {formatMapDate(state.dateRange.end)}</span>
              <button className="text-button" type="button" onClick={() => setState(current => ({
                ...current, dateRange: { start: null, end: null },
              }))}>{t("Clear dates")}</button>
            </div>}
            <LayerStatus label="commune boundaries" result={communes} onRetry={communes.retry} />
            {state.layers.rivers && <LayerStatus label="MERIT reaches" result={rivers} onRetry={rivers.retry} />}
          </m.div>
          <LayerManager datasets={datasets} open={showLayers} onClose={() => {
            setLayersOpen(false);
            restoreFocus('layers-button');
          }} />
          <AnimatePresence>{showInspector &&
            <CommuneInspector entry={selected} result={datasets.profiles} historical={historical} forecastTime={floodOpen ? flood.time : undefined} forecastRun={floodOpen ? flood.meta?.run_id : undefined} onClose={() => {
              setInspectorOpen(false);
              restoreFocus('commune-profile-button');
            }} />}</AnimatePresence>
          <AnimatePresence>{showAssistant &&
            <GeoAiPanel boundaryEntries={entries} entry={selected ?? location} entries={locations} activeLayers={activeLayers} onClose={closeAssistant} />}
          </AnimatePresence>
          {!showAssistant && (
            <div className="map-actions">
              {selected && !showInspector && (
                <button className="map-action" id="commune-profile-button" type="button" onClick={() => {
                  if (window.matchMedia(compact).matches) setLayersOpen(false);
                  setInspectorOpen(true);
                }}>{selected.name} profile</button>
              )}
              <button className="map-action" id="open-geoai-map" type="button" aria-controls="geoai-panel" aria-expanded={assistantOpen}
                onClick={() => {
                  assistantTrigger.current = 'open-geoai-map';
                  if (window.matchMedia(compact).matches) setLayersOpen(false);
                  setAssistantOpen(true);
                }}><Sparkles size={17} aria-hidden="true" /> GeoAI</button>
            </div>
          )}
        </>
      ) : <>
        <h2 id="map-title" className="visually-hidden">{t(studyArea.label)} map</h2>
        {selected && <div className="map-actions">
          <a className="map-action" href="#/explore-map">{selected.name} profile</a>
        </div>}
      </>}
      <div className="map-zoom" aria-label="Map view controls">
        <IconButton icon={Focus} label="Focus on monitored territory" aria-pressed={state.territoryFocus}
          onClick={() => setState(current => ({ ...current, territoryFocus: !current.territoryFocus }))} />
        {expanded && <>
          <IconButton icon={Plus} label="Zoom in" onClick={() => map.current?.zoomIn()} />
          <IconButton icon={Minus} label="Zoom out" onClick={() => map.current?.zoomOut()} />
        </>}
        <IconButton icon={LocateFixed} label="Reset Tangier map" disabled={communes.status !== 'ready'}
          onClick={() => fitMap(map.current, communes.data)} />
      </div>
      <MapLegend activeLayers={expanded && floodOpen && !hcpActive ? activeLayers.filter(layer => !layer.field) : activeLayers} datasets={datasets} />
    </section>
  );
}
