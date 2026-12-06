import {useViewContext} from '../geoai/useViewContext';
import {t} from '../i18n/ui.mjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { geoJSON } from 'leaflet';
import { GeoJSON, MapContainer, TileLayer, useMap } from 'react-leaflet';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Crosshair, Pause, Play, X } from 'lucide-react';
import { basemaps } from '../data/mapLayers';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readCommuneIndicators, readHeatwaveExposure, readWeather } from '../services/api';
import { formatValue } from '../components/map/popups';
import { dayLabel, stamp } from './Regional';
import { communeStatus, forecastHazards, forecastLocalDate, selectedFlood } from './forecast-status.mjs';
import './forecast-workspace.css';

const noDataColor = '#000000';
const neutral = '#a8b3bb';
const palettes = {
  flood: { inactive: neutral, low: '#9bd6ed', crossing: '#439cc9', heavy: '#225c97', triggered: '#e35a42', high: '#92082c' },
  fire: { veryLow: '#b4dcb5', low: '#63b365', crossing: '#f0ce57', triggered: '#f19446', heavy: '#df5145', high: '#931c38' },
  heatwave: { inactive: neutral, crossing: '#f6a245', triggered: '#cc3844' },
  coldwave: { inactive: neutral, crossing: '#73c7ef', triggered: '#27529e' },
};

function statusColor(hazard, category) {
  return palettes[hazard][category] ?? noDataColor;
}
const legendLabels = {
  flood: { inactive: 'Rain below flood threshold', low: 'Light rain', crossing: 'Rainfall requires monitoring', heavy: 'Heavy rain · below flood model threshold', triggered: 'High', high: 'Extreme' },
  fire: { veryLow: 'Very low', low: 'Low', crossing: 'Moderate', triggered: 'High', heavy: 'Very high', high: 'Extreme' },
  heatwave: { inactive: 'Not unusually hot', crossing: 'Unusually hot', triggered: 'Possible heatwave' },
  coldwave: { inactive: 'Not unusually cold', crossing: 'Unusually cold', triggered: 'Possible cold wave' },
};
const basis = {
  flood: 'See hourly flood assessments based on forecast rainfall and local terrain. High and extreme levels are experimental, not official warnings.',
  fire: 'Weather for vegetation fires (FWI), published once per day for Tangier local noon. Commune shading gives the weather rating across the area. It does not map vegetation, fires, or risk to buildings.',
  heatwave: 'Unusually hot means above the usual range for this month. A possible heatwave must also meet the multi-day rule.',
  coldwave: 'Unusually cold means below the usual range for this month. A possible cold wave must also meet the multi-day rule.',
};

function Swatch({ color }) {
  return <i className="forecast-swatch" style={{ '--swatch': color }} aria-hidden="true" />;
}

function Status({ hazard, status }) {
  return <span className="forecast-status">{status.state !== 'pending' && <Swatch color={statusColor(hazard, status.tone ?? status.state)} />}{status.label}</span>;
}

function MapExtent({ boundaries, fitRef, reduced }) {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', 'Tangier commune forecast map');
    const bounds = geoJSON(boundaries).getBounds();
    const observer = new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight) map.invalidateSize({ pan: false });
    });
    observer.observe(container);
    if (!bounds.isValid()) return () => observer.disconnect();
    const fit = (animate = false) => map.fitBounds(bounds, { padding: [28, 28], maxZoom: 12, animate });
    fitRef.current = () => fit(!reduced);
    fit();
    return () => { observer.disconnect(); fitRef.current = null; };
  }, [boundaries, fitRef, map, reduced]);
  return null;
}

function ForecastMap({ hazard, pending, entries, statuses, selection, onSelect, basemap, fitRef }) {
  const reduced = useReducedMotion();
  const controls = useRef(onSelect);
  controls.current = onSelect;
  const paths = useRef(new Map());
  const boundaries = useMemo(() => ({
    type: 'FeatureCollection',
    features: entries.filter(entry => entry.feature?.geometry).map(entry => ({
      ...entry.feature, properties: { code: entry.code, name: entry.name },
    })),
  }), [entries]);
  const boundaryKey = useMemo(() => JSON.stringify(boundaries), [boundaries]);
  useEffect(() => {
    for (const [code, layer] of paths.current) {
      const el = layer.getElement();
      if (!el) continue;
      el.setAttribute('aria-pressed', String(code === selection));
      el.setAttribute('aria-label', layer.feature.properties.name + ': ' + (pending ? 'Loading forecast' : statuses.get(code)?.label ?? 'No data'));
    }
  }, [boundaries, pending, selection, statuses]);

  return <MapContainer className="forecast-map-canvas" center={[35.65, -5.83]} zoom={10}
    scrollWheelZoom touchZoom zoomSnap={0.5} zoomDelta={0.5} zoomAnimation={!reduced}
    aria-label="Tangier commune forecast map">
    <MapExtent boundaries={boundaries} fitRef={fitRef} reduced={reduced} />
    <TileLayer key={basemap.id} url={basemap.url} attribution={basemap.attribution} />
    <GeoJSON key={boundaryKey} data={boundaries} style={feature => {
      const code = feature.properties.code;
      const status = statuses.get(code);
      const state = status?.state ?? 'unavailable';
      return { color: code === selection ? '#fff' : state === 'unavailable' ? '#a8b3bb' : '#263e46', weight: code === selection ? 3 : 1.5,
        fillColor: statusColor(hazard, status?.tone ?? state), fillOpacity: pending ? 0 : state === 'unavailable' ? 1 : state === 'inactive' ? .42 : .75,
        dashArray: state === 'unavailable' ? '4 4' : null };
    }} onEachFeature={(feature, layer) => {
      const { code, name } = feature.properties;
      layer.bindTooltip(name, { sticky: true });
      layer.on('click', event => controls.current(code, event.originalEvent?.target));
      layer.on('add', () => {
        paths.current.set(code, layer);
        const element = layer.getElement();
        if (!element) return;
        element.setAttribute('tabindex', '0');
        element.setAttribute('role', 'button');
        element.setAttribute('aria-label', name);
        element.onkeydown = event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          controls.current(code, element);
        };
      });
      layer.on('remove', () => paths.current.delete(code));
    }} />
  </MapContainer>;
}

function Sparkline({ readings, label }) {
  const values = readings.filter(Number.isFinite);
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values);
  const points = readings.map((value, index) => Number.isFinite(value)
    ? [2 + index * 116 / (readings.length - 1), 29 - (value - min) * 26 / (max - min || 1)] : null);
  const path = points.map((point, index) => point ? (points[index - 1] ? 'L' : 'M') + point.join(',') : '').join(' ');
  return <svg className="forecast-sparkline" role="img" aria-label={label} viewBox="0 0 120 32" preserveAspectRatio="none">
    <path d={path} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" />
  </svg>;
}

export function ThermalRangeBars({ days }) {
  const pairs = days.map(day => [day.temperature_min_c ?? day.tmin_daily_forecast_c,
    day.temperature_max_c ?? day.tmax_daily_forecast_c]);
  const values = pairs.flat().filter(Number.isFinite);
  if (!values.length) return null;
  const minimum = Math.min(...values), span = Math.max(...values) - minimum || 1;
  return <div className="forecast-thermal-bars" aria-label="Daily forecast temperature ranges">
    {days.map((day, index) => {
      const date = day.date ?? day.forecast_date_utc;
      const [low, high] = pairs[index];
      return <div key={date}>
        <div className="forecast-map-heading"><time dateTime={date}>{dayLabel(date)}</time>
          <strong>{Number.isFinite(low) && Number.isFinite(high) ? formatValue(low, 1) + '–' + formatValue(high, 1, '°C') : 'Unavailable'}</strong></div>
        {Number.isFinite(low) && Number.isFinite(high) && <span className="forecast-thermal-track" aria-hidden="true">
          <i style={{ left: (low - minimum) * 100 / span + '%', width: (high - low) * 100 / span + '%' }} />
        </span>}
      </div>;
    })}
  </div>;
}

function FloodScience({ record }) {
  return <details>
    <summary>View flood model scores (0–1)</summary>
    <ul className="forecast-stat-lines">
      <li>Areas naturally prone to flooding <strong>{formatValue(record.gis_susceptibility, 3)}</strong></li>
      <li>{t("Rainfall indicator")} <strong>{formatValue(record.rainfall_indicator, 3)}</strong></li>
      <li>Hybrid hazard index <strong>{formatValue(record.experimental_hazard_index, 3)}</strong></li>
      <li>Hybrid index coverage <strong>{formatValue(record.experimental_hazard_index_coverage_pct, 1, '%')}</strong></li>
      {Number.isFinite(record.flood_score) && <li>Legacy flood score <strong>{formatValue(record.flood_score, 3)}</strong></li>}
      {[1, 3, 6, 12, 24, 48, 72].filter(hour => Number.isFinite(record['rainfall_' + hour + 'h_mm'])).map(hour =>
        <li key={hour}>{hour} h accumulated rainfall <strong>{formatValue(record['rainfall_' + hour + 'h_mm'], 1, 'mm')}</strong></li>)}
      <li>{t("Model version")} <strong>{record.model_version ?? 'Unavailable'}</strong></li>
    </ul>
  </details>;
}

function ForecastDrawer({ hazard, entry, row, time, flood, status, onClose, onInspect }) {
  const close = useRef(null);
  const reduced = useReducedMotion();
  const exposure = useApiQuery(endpoints.heatwaveExposure, { read: readHeatwaveExposure });
  const cold = useApiQuery(endpoints.coldwaveIndicators, { read: readCommuneIndicators });
  const fire = useApiQuery(endpoints.wildfireFwiHistory, { read: readCommuneIndicators });
  const find = feed => feed.data?.data.find(item => item.commune_code === entry.code);
  const historicalHeat = find(exposure), historicalCold = find(cold), historicalFire = find(fire);
  const hasHourly = Boolean(row?.weather?.hourly?.length);
  const weatherResult = useApiQuery(endpoints.liveWeather, { enabled: !hasHourly,
    query: { commune_code: entry.code }, read: readWeather });
  const research = useApiQuery(endpoints.hazardForecasts, { enabled: !row?.wildfire || !row?.thermal,
    query: { commune_code: entry.code } });
  const weather = weatherResult.data ?? row?.weather;
  const wildfire = row?.wildfire ?? research.data?.wildfire;
  const thermal = row?.thermal ?? research.data?.thermal;
  const weatherHour = weather?.hourly?.find(item => Date.parse(item.forecast_time_utc) === Date.parse(time));
  const localDate = forecastLocalDate(time);
  const fwi = wildfire?.data.find(item => item.date === localDate);
  const thermalDay = thermal?.data.find(item => item.forecast_date_utc === time?.slice(0, 10));
  const historyLoading = [exposure, cold, fire].some(feed => feed.status === 'loading');
  useEffect(() => {
    close.current?.focus({ preventScroll: !window.matchMedia('(max-width: 700px)').matches });
  }, [entry.code]);
  return <m.aside id="forecast-commune-drawer" aria-labelledby="forecast-drawer-title" className="forecast-drawer"
    initial={reduced ? false : { opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
    transition={{ duration: reduced ? 0 : .16 }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <header className="forecast-drawer-header">
      <div><p className="eyebrow">{t("Commune forecast")}</p><h2 id="forecast-drawer-title">{entry.name}</h2><Status hazard={hazard} status={status} /></div>
      <button ref={close} className="forecast-control" type="button" aria-label="Close commune details" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
    <section aria-label="Weather forecast">
      <h3>{t("Weather outlook")}</h3>
      {weatherResult.status === 'loading' && !hasHourly ? <div className="chart-skeleton" role="status" aria-label="Loading commune weather" /> :
        <p>{weatherHour ? <>Valid {stamp(weatherHour.forecast_time_utc)} · {formatValue(weatherHour.temperature_c, 1, '°C')} · {formatValue(weatherHour.precipitation_mm, 1, 'mm')} rain</> :
          weatherResult.status === 'error' ? 'The hourly weather service could not be reached. Published daily ranges are shown when available.' :
          'No hourly weather reading is available for the selected hour.'}</p>}
      {weather?.retrieved_at && <p className="forecast-meta">Updated {stamp(weather.retrieved_at)} · Tangier time{weather.freshness === 'stale' ? ' · Delayed' : ''}</p>}
      {weather?.hourly?.length > 1 && <><Sparkline readings={weather.hourly.map(item => item.temperature_c)} label="Hourly forecast temperature trend" />
        <p className="forecast-chart-note">Hourly temperature over the published weather window</p></>}
      <ThermalRangeBars days={weather?.daily ?? thermal?.data ?? []} />
    </section>
    <section aria-label="Experimental flood screening">
      <h3>{t("Flood screening")}</h3>
      {flood ? <><p><strong>Final screening:</strong> {communeStatus('flood', time, null, flood).label}</p>
        <p><strong>Rainfall threshold:</strong> {flood.meteorological_activation === 'NO_RAINFALL_TRIGGER' ? 'Rain below screening threshold' :
          flood.meteorological_activation ? String(flood.meteorological_activation).replaceAll('_', ' ').toLowerCase() : 'Unavailable'}.</p>
        <FloodScience record={flood} /></> : <p>No verified flood screening is available for this hour.</p>}
    </section>
    <section aria-label={t("Fire and thermal forecasts")}>
      <h3>{t("Fire and thermal forecasts")}</h3>
      <p>{fwi ? <>Local noon · <Status hazard="fire" status={communeStatus('fire', time, { wildfire })} /></> : 'No published FWI for the selected local date.'}</p>
      {wildfire && <><Sparkline readings={wildfire.data.map(item => item.index)} label="Daily forecast fire weather index at local noon" />
        <p className="forecast-meta">FWI run {stamp(wildfire.retrieved_at)}{wildfire.freshness === 'stale' ? ' · Delayed' : ''}</p></>}
      {thermalDay && <p>Daily UTC screening · Heat: {communeStatus('heatwave', time, { thermal }).label}. Cold: {communeStatus('coldwave', time, { thermal }).label}.</p>}
      {thermal && <p className="forecast-meta">Thermal run {stamp(thermal.retrieved_at)} · Tangier time{thermal.freshness === 'stale' ? ' · Delayed' : ''}</p>}
      {research.status === 'loading' && (!wildfire || !thermal) && <p className="forecast-meta" role="status">Checking research forecasts…</p>}
    </section>
    <section aria-label="Past conditions and potentially exposed population">
      <h3>Past conditions and potentially exposed population</h3>
      {historyLoading ? <div className="chart-skeleton" role="status" aria-label="Loading historical indicators" /> :
        <ul className="forecast-stat-lines">
          <li>Reference population ({historicalHeat?.reference_year ?? 'profile'}) <strong>{formatValue(historicalHeat?.population_2024 ?? entry.profile?.population, 0)}</strong></li>
          <li>{t("Historical heatwave days")} <strong>{formatValue(historicalHeat?.heatwave_days, 0)}</strong></li>
          <li>{t("Historical cold-wave days")} <strong>{formatValue(historicalCold?.coldwave_days, 0)}</strong></li>
          <li>{t("Historical mean FWI")} <strong>{formatValue(historicalFire?.fwi_mean, 1)}</strong></li>
          <li>{t("Potential heatwave exposure")} <strong>{formatValue(historicalHeat?.potential_person_days_2024, 0, 'person-days')}</strong></li>
        </ul>}
      <p className="forecast-meta">Historical indicators describe past conditions. Potential exposure uses the reference population across historical heatwave days; current affected population is unavailable.</p>
    </section>
    <div className="forecast-drawer-actions"><button className="forecast-control" type="button" onClick={() => onInspect(entry.code)}>{t("Open full commune forecast")}</button>
      <a href="#/analytics" className="inline-link">{t("Historical analytics")}</a></div>
  </m.aside>;
}

export function ForecastWorkspace({ entries, boundaryFeed, active, flood, regional, rows, times, time, onTimeChange, onInspect }) {
  const [hazard, setHazard] = useState('flood');
  const [playing, setPlaying] = useState(false);
  const [slowHour, setSlowHour] = useState(null);
  const [selection, setSelection] = useState('');
  const [basemap, setBasemap] = useState(basemaps[0]);
  const origin = useRef(null);
  const fitRef = useRef(null);
  const index = times.indexOf(time);
  const hasBoundaries = entries.some(item => item.feature?.geometry);
  const floodData = selectedFlood(flood, time);
  useViewContext('forecastMap',active?{time,hazard,selectedCode:selection||null,freshness:hazard==='flood'?floodData?.freshness:undefined,rows:rows.map(r=>({code:r.code,name:r.name,label:communeStatus(hazard,time,r,floodData?.features?.find(f=>f.properties?.commune_code===r.code)?.properties).label}))}:null);
  const publishedTime = flood.meta?.future_timestamps?.find(value => Date.parse(value) === Date.parse(time));
  const loadingPublication = flood.latest.status === 'loading';
  const waiting = loadingPublication || Boolean(publishedTime && !floodData && flood.meta?.freshness !== 'expired' &&
    (flood.time !== publishedTime || flood.map.status === 'loading'));
  useEffect(() => {
    if (!active || hazard !== 'flood' || !waiting) return;
    const timer = window.setTimeout(() => setSlowHour({ time }), 8000);
    return () => window.clearTimeout(timer);
  }, [active, hazard, waiting, time]);
  useEffect(() => {
    if (publishedTime && flood.time !== publishedTime) flood.setWanted(publishedTime);
  }, [publishedTime, flood.time, flood.setWanted]);
  useEffect(() => {
    if (!active || !playing || !times.length || (hazard === 'flood' && waiting)) return;
    if (index >= times.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => onTimeChange(times[index + 1]), 850);
    return () => window.clearTimeout(timer);
  }, [active, playing, index, times, hazard, waiting, onTimeChange]);
  const records = new Map(floodData?.features.map(feature => [feature.properties.commune_code, feature.properties]));
  const byCode = new Map(rows.map(row => [row.code, row]));
  const statuses = new Map(entries.map(entry => [entry.code, communeStatus(hazard, time, byCode.get(entry.code), records.get(entry.code))]));
  const entry = entries.find(item => item.code === selection);
  const pending = hazard === 'flood' ? waiting : regional.status === 'loading';
  const fireDate = hazard === 'fire' ? forecastLocalDate(time) : '';
  const fireDates = hazard === 'fire' ? [...new Set(rows.flatMap(row => row.wildfire?.data.map(item => item.date) ?? []))].sort() : [];
  const delayed = hazard === 'flood' ? flood.meta?.freshness === 'stale' || floodData?.freshness === 'stale' :
    rows.some(row => (hazard === 'fire' ? row.wildfire : row.thermal)?.freshness === 'stale');
  const labelFor = Object.entries(legendLabels[hazard]).concat([['unavailable', 'No data']]);
  const rangeStart = times[0], rangeEnd = times.at(-1);
  const updated = hazard === 'flood' ? flood.meta?.generated_at_utc :
    rows.map(row => (hazard === 'fire' ? row.wildfire : row.thermal)?.retrieved_at).filter(Boolean).sort()[0];
  function select(code, element) {
    origin.current = element;
    setSelection(code);
    setPlaying(false);
  }
  function close() {
    setSelection('');
    origin.current?.focus?.({ preventScroll: true });
  }
  return <section className="panel forecast-map-panel" aria-labelledby="forecast-map-title">
    <div className="forecast-map-controls">
      <div className="forecast-map-heading">
        <div><h2 id="forecast-map-title">{t("Forecast map")}</h2><p>{basis[hazard]}</p></div>
        <a className="inline-link" href="#/explore-map">{t("Explore map")}</a>
      </div>
      <div className="forecast-map-tools">
        <div className="forecast-hazards" role="group" aria-label="Forecast hazard">
          {Object.entries(forecastHazards).map(([key, option]) => <button key={key} type="button" aria-pressed={key === hazard} onClick={() => setHazard(key)}>
            <Swatch color={option.color} />{option.label}</button>)}
        </div>
      </div>
      {time ? <div className="forecast-timeline">
        <button type="button" className="forecast-control" onClick={() => {
          if (!playing && index === times.length - 1) onTimeChange(times[0]);
          setPlaying(!playing);
        }}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{playing ? 'Pause' : 'Play'}</button>
        <label>{hazard === 'fire' ? 'Timeline hour' : 'Forecast hour'} {index + 1} of {times.length} · <time dateTime={time}>{stamp(time)} Tangier</time>
          <input aria-label="Forecast hour" aria-valuetext={stamp(time) + ' Tangier time'} type="range" min="0" max={times.length - 1}
            value={index} onChange={event => { setPlaying(false); onTimeChange(times[Number(event.target.value)]); }} />
        </label>
        <div className="forecast-timeline-ticks"><span>{t("First available hour")}</span><span>{t("Last available hour")}</span></div>
      </div> : flood.latest.status === 'loading' || regional.status === 'loading' ? <p className="forecast-meta" role="status">{t("Loading forecast times…")}</p> :
        <p role="status">{t("No forecast times are available.")} <button type="button" className="text-button" onClick={flood.retry}>{t("Retry flood publication")}</button></p>}
      <div className="forecast-map-heading">
        <p className="forecast-meta">{rangeStart && <>{t("Window")} <time dateTime={rangeStart}>{stamp(rangeStart)}</time> – <time dateTime={rangeEnd}>{stamp(rangeEnd)}</time></>}
          {updated ? <>{rangeStart && ' · '}Updated <time dateTime={updated}>{stamp(updated)}</time> · Tangier time</> : !loadingPublication && regional.status !== 'loading' ? (rangeStart ? ' · Update time unavailable' : 'Update time unavailable') : null}
          {delayed && ' · Delayed publication'}</p>
        <button className="forecast-control" type="button" onClick={() => fitRef.current?.()} disabled={!hasBoundaries}><Crosshair size={16} aria-hidden="true" /> {t("Show all communes")}</button>
      </div>
      {hazard === 'flood' && waiting && (time || slowHour && slowHour.time === time) && <p role="status" className="forecast-meta">
        {slowHour && slowHour.time === time ? <>The flood service is taking longer than expected.{' '}
          <button type="button" className="text-button" onClick={flood.retry}>{t("Retry")}</button></> :
          'Loading flood screening for this hour…'}
      </p>}
      {hazard === 'flood' && !waiting && !floodData && <p role="status" className="forecast-meta">
        {flood.meta?.freshness === 'expired' ? 'The experimental flood run has expired. Awaiting a new publication.' :
          flood.map.status === 'error' || flood.latest.status === 'error' ? 'The flood service could not be reached.' :
          'No complete, verified flood screening is published for this hour.'}
        {' '}<button className="text-button" type="button" onClick={flood.retry}>{t("Retry")}</button>
      </p>}
      {hazard === 'fire' && fireDate && !pending && <p className="forecast-meta" role="status">
        {fireDates.includes(fireDate) ? <>Map rating applies to <strong>{dayLabel(fireDate)} at noon in Tangier</strong>, regardless of which hour you select on that date.</> :
          <>No fire-weather rating was published for {dayLabel(fireDate)}.{fireDates.length > 0 && <>
            {' '}First available rating: <strong>{dayLabel(fireDates[0])} at noon in Tangier.</strong></>}</>}
      </p>}
      <div className="forecast-legend" role="group" aria-label="Screening status legend">{labelFor.map(([key, label]) =>
        <span key={key}><Swatch color={statusColor(hazard, key)} />{label}</span>)}</div>
    </div>
    <div className="forecast-map-body" aria-busy={pending}>
      <ForecastMap hazard={hazard} pending={pending} entries={entries} statuses={statuses} selection={selection} onSelect={select} basemap={basemap} fitRef={fitRef} />
      {!hasBoundaries && <div className="forecast-boundary-status" role="status">
        {boundaryFeed.status === 'loading' ? 'Loading commune boundaries…' : <>Commune boundaries are unavailable.{' '}
          <button type="button" className="text-button" onClick={boundaryFeed.retry}>{t("Retry boundaries")}</button></>}
      </div>}
      <AnimatePresence>{active && entry && <ForecastDrawer hazard={hazard} key={entry.code} entry={entry} row={byCode.get(entry.code)} time={time}
        flood={records.get(entry.code)} status={pending ? { state: 'pending', label: 'Loading forecast' } : statuses.get(entry.code)} onClose={close}
        onInspect={code => { setSelection(''); onInspect(code); }} />}</AnimatePresence>
    </div>
    <div className="forecast-map-footer">
      <div className="forecast-map-tools">
      <label className="monitor-control">{t("Inspect a commune")}
        <select value={selection} onChange={event => {
          if (event.target.value) select(event.target.value, event.currentTarget);
          else close();
        }}><option value="">{t("Choose a commune")}</option>
          {entries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
      <label className="monitor-control">{t("Map style")}<select value={basemap.id} onChange={event => setBasemap(basemaps.find(item => item.id === event.target.value))}>
        {basemaps.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      </div>
      <p className="panel-note">The flood assessment combines forecast rainfall with how prone the terrain is to flooding. Rain below the threshold does not guarantee safety. These experimental results do not predict flood extent or probability and are not official warnings.</p>
      {floodData && <details><summary>Flood assessments and model scores (0–1)</summary>
        <p className="panel-note">{floodData.features.length} communes · {flood.meta.commune_predictions} hourly assessments across all communes in the latest forecast.</p>
        <div className="monitor-table"><table><thead><tr><th>{t("Commune")}</th><th>{t("Flood assessment")}</th><th>{t("Data coverage")}</th><th>{t("Model details")}</th></tr></thead>
          <tbody>{floodData.features.map(feature => { const record = feature.properties; return <tr key={record.commune_code}>
            <th scope="row">{entries.find(item => item.code === record.commune_code)?.name ?? record.commune_code}</th>
            <td>{communeStatus('flood', time, null, record).label}</td><td>{formatValue(record.experimental_hazard_index_coverage_pct, 1, '%')}</td>
            <td><FloodScience record={record} /></td></tr>; })}</tbody></table></div>
      </details>}
    </div>
  </section>;
}
