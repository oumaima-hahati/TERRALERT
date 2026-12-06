import {t} from '../../i18n/ui.mjs';
import { FLOOD_LAYERS } from './FloodHeatmap';
import { useRef, useState, useEffect } from 'react';
import { GeoJSON, MapContainer, TileLayer } from 'react-leaflet';
import { useApiQuery } from '../../hooks/useApiQuery';
import { basemaps } from '../../data/mapLayers';
import { floodClasses, floodClass, selectTime, verifiedMap } from './flood-display.mjs';
import './flood-forecast.css';
import 'leaflet/dist/leaflet.css';

const base = '/flood/forecast';
const fmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca' });
const local = value => value && Number.isFinite(Date.parse(value)) ? fmt.format(new Date(value)) : 'Unavailable';
const number = (value, places = 2) => Number.isFinite(value) ? value.toFixed(places) : 'Unavailable';

export function useFloodForecast(enabled = true, level = 'commune') {
  const [wanted, setWanted] = useState('');
  const [revision, setRevision] = useState(0);
  const latest = useApiQuery(base + '/latest', { enabled, revision, pollMs: 60_000 });
  const meta = latest.data;
  const time = selectTime(meta, wanted);
  const map = useApiQuery(base + '/map', {
    enabled: enabled && Boolean(time && meta?.run_id) && meta?.freshness !== 'expired',
    query: { level, valid_at: time, run_id: meta?.run_id }, revision, pollMs: 60_000, cacheMs: 45_000,
  });
  const data = enabled ? verifiedMap(map.data, meta, level, time) : null;
  return { level, time, setWanted, meta, latest, map, data,
    retry: () => setRevision(r => r + 1) };
}

export function FloodControls({ feed, compact = false }) {
  const { time, setWanted, meta, latest, map, data, retry } = feed;
  const times = meta?.future_timestamps ?? [];
  const index = times.indexOf(time);
  const [playing,setPlaying]=useState(false);
  const [speed,setSpeed]=useState(1);
  useEffect(()=>{
    if(!playing || !data || index<0) return;
    if(index>=times.length-1){setPlaying(false);return;}
    const timer=setTimeout(()=>setWanted(times[index+1]),1500/speed);
    return ()=>clearTimeout(timer);
  },[playing,speed,index,time,data,times,setWanted]);
  const error = latest.status === 'error' || (time && map.status === 'error');
  const expired = meta?.freshness === 'expired' || (meta && !times.length);
  useEffect(()=>{if(error || expired) setPlaying(false);},[error,expired]);
  return <div className={'flood-controls' + (compact ? ' flood-compact' : '')}>
    <div className="flood-controls-row">
      <label>{t("Valid time (Tangier)")} <select value={time} disabled={!times.length} onChange={e => setWanted(e.target.value)}>
        {!times.length && <option value="">{t("Unavailable")}</option>}
        {times.map(t => <option key={t} value={t}>{local(t)}</option>)}
      </select></label>
      <div className="flood-hour-nav">
        <button type="button" aria-label="Previous forecast hour" disabled={index <= 0} onClick={() => setWanted(times[index - 1])}>−1 h</button>
        <button type="button" aria-label="Next forecast hour" disabled={index < 0 || index >= times.length - 1} onClick={() => setWanted(times[index + 1])}>+1 h</button>
      </div>
    </div>
    {times.length>0 && <div className="impact-playback">
      <button type="button" onClick={()=>setPlaying(v=>!v)} disabled={!data&&!playing}>{playing?'Pause':'Play forecast'}</button>
      <input type="range" aria-label="Forecast hour" min={0} max={times.length-1} value={Math.max(0,index)} onChange={e=>{setPlaying(false);setWanted(times[Number(e.target.value)]);}}/>
      <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={1}>1x</option><option value={2}>2x</option><option value={4}>4x</option></select>
    </div>}
    {error ? <p role="status">{t("Flood forecast unavailable.")} <button type="button" onClick={retry}>{t("Retry")}</button></p>
      : expired ? <p role="status">{t("Forecast expired. Awaiting a new published run.")} <button type="button" onClick={retry}>{t("Refresh")}</button></p>
      : !data ? <p role="status">{map.status === 'ready' ? 'Forecast consistency check failed.' : 'Loading verified flood forecast…'} <button type="button" onClick={retry}>{t("Retry")}</button></p>
      : <p role="status" className="flood-freshness">{meta.freshness === 'stale' || data.freshness === 'stale' ? 'Delayed update · ' : ''}Generated {local(meta.generated_at_utc)} · {data.features.length} areas · Experimental</p>}
  </div>;
}

export function FloodLegend({
  data,
  layer,
  showGrid = false
}) {
  if (layer && !showGrid) {
    const metric = FLOOD_LAYERS[layer];
    const available = (data?.features ?? []).filter(f => {
      const value = f.properties?.[metric.field];
      return typeof value === 'number' &&
        Number.isFinite(value) && value >= 0 && value <= 1;
    }).length;

    return <div className="flood-legend">
      <strong>{metric.label}</strong>
      <div style={{
        width: '100%',
        height: 12,
        borderRadius: 3,
        background: 'linear-gradient(to right,' +
          metric.colors.join(',') + ')'
      }} />
      <div style={{
        display: 'flex',
        justifyContent: 'space-between'
      }}>
        <small>0</small>
        <small>0.5</small>
        <small>1</small>
      </div>
      <small>{available} of {data?.features?.length ?? 0}
        {' '}cells available</small>
      <small>Transparent areas: unavailable or outside coverage.</small>
      <small>IDW visualization. Not flood probability
        or inundation extent.</small>
    </div>;
  }

  const present = new Set(data?.features.map(f => f.properties?.hazard_display_status) ?? []);
  return <div className="flood-legend" aria-label="Flood screening legend">
    {Object.entries(floodClasses).filter(([key]) => key !== 'UNAVAILABLE' || present.has(key) || [...present].some(v => !Object.hasOwn(floodClasses, v))).map(([key, [label, color]]) =>
      <span key={key}><i style={{ backgroundColor: color }} aria-hidden="true" />{label}</span>)}
  </div>;
}

function bindFlood(feature, layer, names) {
  const p = feature.properties;
  const popup = document.createElement('div');
  const fields = [
    ['Commune', names.get(p.commune_code) ?? p.commune_code], ['Status', floodClass(p.hazard_display_status)[0]],
    ['Grid ID', p.grid_id],
    ['Hybrid hazard index', number(p.experimental_hazard_index, 3)],
    ['Areas naturally prone to flooding', number(p.gis_susceptibility, 3)],
    ['Rainfall indicator', number(p.rainfall_indicator, 3)],
    ['Valid time', local(p.valid_at_utc)],
    ['Coverage', Number.isFinite(p.coverage_pct) ? `${number(p.coverage_pct, 1)}%` : null],
    ...[1,3,6,12,24,48,72].map(h => [`${h} h accumulated rain`, Number.isFinite(p[`rainfall_${h}h_mm`]) ? `${number(p[`rainfall_${h}h_mm`])} mm` : null]),
    ['Model version', p.model_version], ['Public warning', 'Not issued'],
  ];
  for (const [label, value] of fields) {
    if (value === null || value === undefined) continue;
    const row = document.createElement('div');
    const strong = document.createElement('strong'); strong.textContent = label + ': ';
    row.append(strong, document.createTextNode(String(value))); popup.append(row);
  }
  layer.bindPopup(popup);
}

export function FloodOverlay({ feed, entries = [], onSelect, selectedCode }) {
  const selection = useRef({ entries, onSelect });
  selection.current = { entries, onSelect };
  const previewSelection = useRef(null);
  if (!feed?.data) return null;
  return <GeoJSON key={`${feed.data.run_id}:${feed.time}`} data={feed.data}
    style={f => ({ color: selectedCode === f.properties?.commune_code ? '#9de3c5' : '#42564e', weight: selectedCode === f.properties?.commune_code ? 3 : 1.2, fillColor: floodClass(f.properties?.hazard_display_status)[1], fillOpacity: .64,
      dashArray: f.properties?.hazard_display_status === 'UNAVAILABLE' ? '4 4' : undefined, bubblingMouseEvents: false })}
    onEachFeature={(feature, layer) => {
      const code = feature.properties.commune_code;
      bindFlood(feature, layer, new Map(selection.current.entries.map(e => [e.code, e.name])));
      layer.on('click', () => {
        const { entries, onSelect } = selection.current;
        const entry = entries.find(e => e.code === code);
        if (onSelect && entry) {
          if (onSelect(entry) === false) layer.closePopup();
        } else if (previewSelection.current === code) {
          previewSelection.current = null;
          layer.closePopup();
        } else {
          previewSelection.current = code;
        }
      });
    }} />;
}

export function FloodForecastPanel({ entries = [], feed }) {
  const basemap = basemaps[0];
  const data = feed.data;
  const names = new Map(entries.map(e => [e.code, e.name]));
  return <section className="panel flood-panel" aria-label="Experimental flood forecasts">
    <div className="monitor-section-heading"><div><p className="eyebrow">72-hour experimental outlook</p><h2>{t("Flood forecast")}</h2></div><a className="inline-link" href="#/explore-map">{t("Explore map")}</a></div>
    <FloodControls feed={feed} />
    {data && <><MapContainer className="flood-preview-map" center={[35.65,-5.83]} zoom={10} scrollWheelZoom={true} touchZoom={true} zoomSnap={0.5} zoomDelta={0.5} aria-label="Experimental flood forecast map">
      <TileLayer url={basemap.url} attribution={basemap.attribution} /><FloodOverlay feed={feed} entries={entries} />
    </MapContainer><FloodLegend data={data} />
    <p className="panel-note">11 monitored communes · {feed.meta.commune_predictions} commune-hour predictions. Combined experimental hazard index uses rainfall and terrain-based flood susceptibility. Static susceptibility is not current hazard. Experimental screening, not inundation boundaries or flood probabilities. No rainfall trigger does not mean no flood risk. No public warnings.</p>
    <div className="monitor-table"><table><thead><tr><th>{t("Area")}</th>
<th>{t("Hybrid hazard index (0–1)")}</th>
<th>{t("Terrain-based flood susceptibility (0–1)")}</th>
<th>{t("Screening status")}</th>
<th>{t("Coverage")}</th></tr></thead>
      <tbody>{data.features.map(f => { const p = f.properties; const id = p.commune_code; return <tr key={id}><th scope="row">{names.get(id) ?? id}</th><td>{number(p.experimental_hazard_index, 3)}</td>
<td>{number(p.gis_susceptibility, 3)}</td>
<td><span style={{display: 'inline-block', width: 9, height: 9, marginRight: 6, borderRadius: '50%', background: floodClass(p.hazard_display_status)[1]}} />{floodClass(p.hazard_display_status)[0]}</td><td>{Number.isFinite(p.experimental_hazard_index_coverage_pct) ? number(p.experimental_hazard_index_coverage_pct,1) + '%' : 'Unavailable'}</td></tr>; })}</tbody></table></div></>}
  </section>;
}
