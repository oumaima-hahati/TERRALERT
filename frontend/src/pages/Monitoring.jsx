import {useViewContext} from '../geoai/useViewContext';
import {communeStatus} from './forecast-status.mjs';
import {t} from '../i18n/ui.mjs';
import { oldestForecastUpdate } from './hazard-danger.mjs';
// TERRALERT thermal timeline
import { ImpactPanel } from "../components/impact/ImpactPanel";
import { m, useReducedMotion } from 'motion/react';
import { MotionReading, rise, stage } from '../components/motion/transitions';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMapState } from '../context/MapState';
import { useFloodForecast } from '../components/map/FloodForecast';
import { ForecastWorkspace, ThermalRangeBars } from './ForecastWorkspace';
import { AlertAdvisories } from './AlertAdvisories';
import { NotificationCenter } from './NotificationCenter';
import { forecastHours, selectedFlood } from './forecast-status.mjs';
import { floodSummary } from '../components/map/flood-display.mjs';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, Snowflake, Sun, Thermometer, Wind } from 'lucide-react';
import { LayerStatus } from '../components/common/LayerStatus';
import { formatValue } from '../components/map/popups';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords, readWeather } from '../services/api';
import { MonitorChart, seriesOption } from '../components/charts/MonitorChart';
import { number } from './monitoring-utils';
import { HazardSummary, RegionalWeather, dayLabel, format, hazardSummaries, useRegional } from './Regional';

const refresh = 5 * 60_000;
const publicationRefresh = 60_000;
const tangierTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca',
});
const hourTime = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Casablanca',
});

function localTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.valueOf()) ? tangierTime.format(date) : 'Unavailable';
}

export function useFeed(path, options) {
  const [revision, setRevision] = useState(0);
  const result = useApiQuery(path, { ...options, revision });
  return { ...result, retry: () => setRevision(current => current + 1) };
}

export function FeedStatus({ label, result }) {
  return <LayerStatus label={label} result={result} onRetry={result.retry} />;
}

export function CommunePicker({ entries, code, onChange, label = 'Commune' }) {
  return <label className="monitor-control">{label}
    <select value={code} onChange={event => onChange(event.target.value)}>
      {entries.map(entry => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
    </select>
  </label>;
}

function WeatherUpdated({ data }) {
  return <p className="muted freshness">
    <time dateTime={data.retrieved_at}>Updated {localTime(data.retrieved_at)} · Tangier time</time>
    {data.freshness === 'stale' && <span className="data-badge provisional">Delayed update</span>}
  </p>;
}

export function useLiveWeather(code) {
  return useFeed(endpoints.liveWeather, {
    enabled: Boolean(code), query: { commune_code: code }, read: readWeather, pollMs: refresh,
  });
}

export function OverviewWeather({ code, name }) {
  const reduced = useReducedMotion();
  const result = useLiveWeather(code);
  if (!code) return null;
  const current = result.data?.hourly[0];
  const rain = result.data?.rainfall.find(row => row.horizon_hours === 24);
  return <m.section variants={rise} initial={reduced ? false : "initial"} animate="enter" className="overview-weather" aria-label="Local weather forecast">
    <div className="monitor-section-heading">
      <h2>Weather · {name}</h2>
      <a href="#/forecasts">View forecasts</a>
    </div>
    {current ? <>
      <dl className="conditions">
        <div><dt><Thermometer aria-hidden="true" /> {t("Temperature")}</dt><dd><MotionReading>{formatValue(current.temperature_c, 1, '°C')}</MotionReading></dd></div>
        <div><dt><Wind aria-hidden="true" /> {t("Wind")}</dt><dd><MotionReading>{formatValue(current.wind_speed_kmh, 0, 'km/h')}</MotionReading></dd></div>
        <div><dt><Droplets aria-hidden="true" /> {t("Humidity")}</dt><dd><MotionReading>{formatValue(current.relative_humidity_pct, 0, '%')}</MotionReading></dd></div>
        <div><dt><CloudRain aria-hidden="true" /> {t("24-hour rainfall")}</dt><dd><MotionReading>{formatValue(rain?.rainfall_total_mm, 1, 'mm')}</MotionReading></dd></div>
      </dl>
      <WeatherUpdated data={result.data} />
    </> : <FeedStatus label="local weather" result={result} />}
  </m.section>;
}

function ResearchForecasts({ code, name, compareCode, compareName, openAssistant }) {
  const { setState } = useMapState();
  const result = useFeed(endpoints.hazardForecasts, { enabled: Boolean(code), query: { commune_code: code }, pollMs: publicationRefresh });
  const comparison = useFeed(endpoints.hazardForecasts, {
    enabled: Boolean(compareCode), query: { commune_code: compareCode }, pollMs: publicationRefresh,
  });
  const { wildfire, thermal } = result.data ?? {};
  const compared = comparison.data?.wildfire;
  const dates = wildfire?.data.map(row => row.date) ?? [];
  const fwiSeries = wildfire ? [{ name: name ?? 'FWI', data: wildfire.data.map(row => row.index) }] : [];
  if (wildfire && compared?.retrieved_at === wildfire.retrieved_at) {
    fwiSeries.push({ name: compareName, data: dates.map(day => compared.data.find(row => row.date === day)?.index ?? null) });
  }
  const terminal = result.status === 'ready';
  function explainForecast(product, codes) {
    setState(current => ({ ...current, chart: { product, measure: product === 'fwi' ? 'index' : 'thresholds',
      commune_codes: codes, period: 'daily' } }));
    openAssistant();
  }
  return <>
    <m.section variants={rise} className="monitor-card panel" id="fire-forecast">
      <div className="monitor-section-heading"><h2>{t("Wildfire weather")}</h2>
        <div className="chart-actions"><span className="data-badge provisional">{t("Research forecast")}</span>
          {wildfire && <button className="text-button" type="button" onClick={() => explainForecast('fwi', fwiSeries.length > 1 ? [code, compareCode] : [code])}>{t("Ask GeoAI")}</button>}
        </div></div>
      {wildfire ? <>
        <WeatherUpdated data={wildfire} />
        <MonitorChart label="Forecast FWI evolution" option={seriesOption(dates, fwiSeries, 'FWI')}>
          Noon in Tangier · provisional Canadian Fire Weather Index. Fuel-moisture codes use recent temperature, humidity, wind and rain.
        </MonitorChart>
        {compareCode && comparison.status !== 'loading' && fwiSeries.length < 2 &&
          <p className="muted">A matching FWI run is unavailable for {compareName}.</p>}
        <ul className="monitor-list">
          {wildfire.data.map(row => <li key={row.date}>
            <time dateTime={row.date}>{dayLabel(row.date)} · local noon</time><strong>{row.level} · FWI {formatValue(row.index, 1)}</strong>
            {['High', 'Very High', 'Extreme'].includes(row.level) && <span className="data-badge provisional">High-or-higher research condition</span>}
          </li>)}
        </ul>
        <details className="method-details"><summary>How to read the danger bands</summary>
          <p>Band boundaries are Low 5.2, Moderate 11.2, High 21.3, Very High 38 and Extreme 50. A High-or-higher band qualifies for the worker’s research candidate check. The index describes fire weather.</p>
        </details>
      </> : terminal ? <p className="muted">No current wildfire weather forecast. A valid scheduled FWI publication is required.</p> : <FeedStatus label="wildfire forecast" result={result} />}
    </m.section>
    <m.section variants={rise} className="monitor-card panel" id="thermal-forecast">
      <div className="monitor-section-heading"><h2>{t("Heatwaves and cold waves")}</h2>
        <div className="chart-actions"><span className="data-badge provisional">{t("Research forecast")}</span>
          {thermal && <button className="text-button" type="button" onClick={() => explainForecast('thermal', [code])}>{t("Ask GeoAI")}</button>}
        </div></div>
      {thermal ? <>
        <WeatherUpdated data={thermal} />
        <p className="panel-note">{name} · A seasonal anomaly means the forecast is unusually warm or cold for this commune and month. Heat screening compares the daily high with the historical 90th percentile (P90). Cold screening compares the daily low with the historical 10th percentile (P10).
          {thermal.consecutive_days_required && ' The duration rule requires ' + thermal.consecutive_days_required + ' consecutive days.'}</p>
        <ThermalRangeBars days={thermal.data} />
        {thermal.events.length ? <ul className="monitor-list">{thermal.events.map(row => (
          <li key={row.hazard + row.start_date_utc}>
            <strong>{row.hazard === 'heatwave' ? 'Potential heatwave' : 'Potential cold wave'}</strong>
            <span>{row.start_date_utc} – {row.end_date_utc} UTC{row.duration_days ? ' · ' + row.duration_days + ' days' : ''}</span>
            {row.prospective_assessment.startsWith('CURRENT_DAY') && <small>Includes retrieval day</small>}
          </li>
        ))}</ul> : <p className="muted">No potential heatwave or cold-wave period in this forecast.</p>}
        <div className="thermal-timeline" aria-label="Daily forecast threshold crossings (UTC)">
          {thermal.data.map(day => <div className="thermal-day" key={day.forecast_date_utc}>
            <time dateTime={day.forecast_date_utc}>{day.forecast_date_utc}</time>
            <span className={day.above_heat_threshold === true ? 'heat-crossed' : ''}>Heat: {day.above_heat_threshold === true ? 'Above threshold' : day.above_heat_threshold === false ? 'Within threshold' : 'Unavailable'}</span>
            <span className={day.below_cold_threshold === true ? 'cold-crossed' : ''}>Cold: {day.below_cold_threshold === true ? 'Below threshold' : day.below_cold_threshold === false ? 'Within threshold' : 'Unavailable'}</span>
            <small>Daily screening · not an event declaration</small>
          </div>)}
        </div>
        <div className="monitor-table"><table>
          <thead><tr><th>Date (UTC)</th><th>Forecast high / warm threshold (P90)</th><th>Heat result</th><th>Forecast low / cold threshold (P10)</th><th>Cold result</th></tr></thead>
          <tbody>{thermal.data.map(row => <tr key={row.forecast_date_utc}>
            <th scope="row">{row.forecast_date_utc}</th>
            <td>{formatValue(row.tmax_daily_forecast_c, 1, '°C')} / {formatValue(row.heat_threshold_p90_c, 1, '°C')}</td>
            <td>{row.above_heat_threshold == null ? 'Unavailable' : row.above_heat_threshold ? 'Exceeded' : 'Within threshold'}</td>
            <td>{formatValue(row.tmin_daily_forecast_c, 1, '°C')} / {formatValue(row.cold_threshold_p10_c, 1, '°C')}</td>
            <td>{row.below_cold_threshold == null ? 'Unavailable' : row.below_cold_threshold ? 'Crossed' : 'Within threshold'}</td>
          </tr>)}</tbody>
        </table></div>
      </> : terminal ? <p className="muted">No current heatwave or cold-wave forecast.</p> : <FeedStatus label="heatwave and cold-wave forecasts" result={result} />}
    </m.section>
  </>;
}

const outlookMetrics = {
  temperature_c: ['Temperature', '°C'],
  precipitation_mm: ['Precipitation', 'mm'],
  relative_humidity_pct: ['Humidity', '%'],
  wind_speed_kmh: ['Wind speed', 'km/h'],
  wind_direction_deg: ['Wind direction', '°'],
};

function condition(code) {
  if (code === 0) return [Sun, 'Clear'];
  if (code === 1) return [CloudSun, 'Mostly clear'];
  if (code === 2) return [CloudSun, 'Partly cloudy'];
  if (code === 3) return [Cloud, 'Overcast'];
  if (code === 45 || code === 48) return [CloudFog, 'Fog'];
  if ([71, 73, 75, 77, 85, 86].includes(code)) return [Snowflake, 'Snow'];
  if ([95, 96, 99].includes(code)) return [CloudLightning, 'Thunderstorms'];
  if (code >= 51 && code <= 82) return [CloudRain, 'Rain or showers'];
  return [null, null];
}

function WeatherCondition({ code }) {
  const [Icon, label] = condition(code);
  return Icon && <span className="weather-condition"><Icon aria-hidden="true" />{label}</span>;
}

function direction(degrees) {
  return Number.isFinite(degrees) ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8] : 'Unavailable';
}

function DayStrip({ days }) {
  const dayName = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  if (!days?.length) return null;
  return <div className="daily-outlook" aria-label="Daily outlook">
    {days.map(day => <div className="daily-outlook-item" key={day.date}>
      <time dateTime={day.date}>{dayName.format(new Date(day.date + 'T00:00:00Z'))}</time>
      <WeatherCondition code={day.weather_code} />
      <p><span className="muted">{formatValue(day.temperature_min_c, 0, '°')}</span>
        <strong>{formatValue(day.temperature_max_c, 0, '°')}</strong></p>
      <small>{formatValue(day.precipitation_mm, 1, 'mm')}</small>
    </div>)}
  </div>;
}

function DailyComparison({ data, comparison, name, otherName, openAssistant }) {
  const [measure, setMeasure] = useState('temperature');
  const { setState } = useMapState();
  const entries = [{ product: data, name }, ...(comparison ? [{ product: comparison, name: otherName }] : [])];
  const dates = [...new Set(entries.flatMap(item => item.product.daily?.map(row => row.date) ?? []))].sort();
  if (!dates.length) return null;
  const rain = measure === 'rain';
  const fields = rain ? [['precipitation_mm', 'rain']] :
    [['temperature_max_c', 'high'], ['temperature_min_c', 'low']];
  const series = entries.flatMap(item => fields.map(([field, key]) => {
    const byDate = new Map(item.product.daily.map(row => [row.date, row[field]]));
    return { name: item.name + ' · ' + key, type: rain ? 'bar' : 'line', data: dates.map(date => byDate.get(date) ?? null) };
  }));
  return <m.section variants={rise} className="panel forecast-daily">
    <div className="monitor-section-heading"><h2>{t("Daily forecast comparison")}</h2>
      <div className="chart-actions"><label className="monitor-control">{t("Daily measure")}<select value={measure} onChange={event => setMeasure(event.target.value)}>
        <option value="temperature">{t("Temperature range")}</option><option value="rain">{t("Rainfall totals")}</option></select></label>
        <button type="button" className="text-button align-end" onClick={() => {
          setState(current => ({ ...current, chart: { product: 'forecast', measure: rain ? 'precipitation_mm' : 'daily_temperature_range',
            period: 'daily', commune_codes: entries.map(item => item.product.commune_code) } }));
          openAssistant();
        }}>{t("Ask GeoAI")}</button>
      </div></div>
    <MonitorChart label={rain ? 'Daily rainfall comparison' : 'Daily temperature comparison'}
      option={seriesOption(dates.map(dayLabel), series, rain ? 'mm' : '°C')}>
      Days are aligned in Tangier time. Missing or incomplete rainfall totals appear as gaps.
    </MonitorChart>
  </m.section>;
}

function RegionalForecastCharts({ rows, openAssistant }) {
  const { setState } = useMapState();
  const fwi = new Map();
  const thermal = new Map();
  for (const row of rows) {
    for (const item of row.wildfire?.data ?? []) {
      if (!fwi.has(item.date)) fwi.set(item.date, []);
      fwi.get(item.date).push(item.index);
    }
    for (const item of row.thermal?.data ?? []) {
      if (!thermal.has(item.forecast_date_utc)) thermal.set(item.forecast_date_utc, []);
      thermal.get(item.forecast_date_utc).push(item);
    }
  }
  const fireDates = [...fwi.keys()].sort();
  const thermalDates = [...thermal.keys()].sort();
  if (!fireDates.length && !thermalDates.length) return null;
  function explain(product, measure) {
    setState(current => ({ ...current, chart: { product, measure, scope: 'regional', commune_codes: [] } }));
    openAssistant();
  }
  return <div className="analysis-split region-charts">
    {fireDates.length > 0 && <section className="panel"><div className="monitor-section-heading"><h2>{t("Regional fire danger")}</h2>
      <button className="text-button" type="button" onClick={() => explain('fwi', 'range')}>{t("Ask GeoAI")}</button></div>
      <MonitorChart label="Regional three-day FWI range" option={seriesOption(fireDates.map(dayLabel), [
        { name: 'Highest FWI', data: fireDates.map(date => Math.max(...fwi.get(date))) },
        { name: 'Lowest FWI', data: fireDates.map(date => Math.min(...fwi.get(date))) },
      ], 'FWI')}>Range across assessed communes at local noon · provisional research.</MonitorChart>
    </section>}
    {thermalDates.length > 0 && <section className="panel"><div className="monitor-section-heading"><h2>{t("Unusually warm and cold days")}</h2>
      <button className="text-button" type="button" onClick={() => explain('thermal', 'crossings')}>{t("Ask GeoAI")}</button></div>
      <MonitorChart label="Regional daily thermal threshold crossings" option={seriesOption(thermalDates.map(dayLabel), [
        { name: 'Above warm threshold (P90)', type: 'bar', data: thermalDates.map(date => thermal.get(date).filter(item => item.above_heat_threshold).length) },
        { name: 'Below cold threshold (P10)', type: 'bar', data: thermalDates.map(date => thermal.get(date).filter(item => item.below_cold_threshold).length) },
      ], 'communes')}>Number of communes with unusually high or low temperatures each day (UTC). Heatwaves and cold waves require several consecutive days.</MonitorChart>
    </section>}
  </div>;
}

function HourlyOutlook({ data, comparison, name, otherName }) {
  const [metric, setMetric] = useState('temperature_c');
  const [hours, setHours] = useState(24);
  const [details, setDetails] = useState(false);
  const { setState } = useMapState();
  const code = data.commune_code;
  const compareCode = comparison?.commune_code;
  useEffect(() => {
    const chart = { product: 'forecast', measure: metric, period: String(hours), commune_codes: [code, compareCode].filter(Boolean) };
    setState(current => ({ ...current, chart }));
    return () => setState(current => current.chart === chart ? { ...current, chart: null } : current);
  }, [code, compareCode, hours, metric, setState]);
  const [label, unit] = outlookMetrics[metric];
  const rows = data.hourly.slice(0, hours);
  const categories = rows.map(row => row.forecast_time_utc);
  const series = [{ name, rows }, ...(comparison ? [{ name: otherName, rows: comparison.hourly }] : [])].map(item => {
    const values = new Map(item.rows.map(row => [+new Date(row.forecast_time_utc), number(row[metric])]));
    return { name: item.name, type: metric === 'precipitation_mm' ? 'bar' : 'line',
      ...(metric === 'wind_direction_deg' ? { lineStyle: { opacity: 0 }, showSymbol: true } : {}),
      data: categories.map(time => values.get(+new Date(time)) ?? null) };
  });
  const option = seriesOption(categories, series, unit, { zoom: categories.length > 18 });
  option.xAxis.axisLabel.formatter = value => hourTime.format(new Date(value));
  option.tooltip.axisPointer = { type: 'line' };
  if (metric === 'wind_direction_deg') Object.assign(option.yAxis, { min: 0, max: 360, interval: 90 });
  return <m.section variants={rise} className="monitor-card">
    <div className="monitor-section-heading">
      <h2>{t("Hourly outlook")}</h2>
      <label className="monitor-control">Forecast window
        <select value={hours} onChange={event => setHours(Number(event.target.value))}>
          <option value={24}>{t("24 hours")}</option><option value={72}>{t("72 hours")}</option>
        </select>
      </label>
    </div>
    <div className="monitor-tabs" aria-label="Hourly measure">
      {Object.entries(outlookMetrics).map(([field, [text]]) => <button type="button" key={field}
        onClick={() => setMetric(field)} aria-pressed={metric === field}>{text}</button>)}
    </div>
    {series.some(item => item.data.some(value => value !== null)) ? <MonitorChart label={'Hourly ' + label.toLowerCase()} option={option}>
      {t("Morocco time")}
    </MonitorChart> : <p className="monitor-empty">No {label.toLowerCase()} readings are available.</p>}
    <button type="button" className="text-button" onClick={() => setDetails(current => !current)} aria-expanded={details}>
      {details ? 'Hide hourly values' : 'Show hourly values'}
    </button>
    {details && <div className="monitor-table"><table>
      <thead><tr><th>{t("Morocco time")}</th><th>{t("Temperature")}</th><th>{t("Rainfall")}</th><th>{t("Wind")}</th><th>{t("Direction")}</th><th>{t("Humidity")}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.forecast_time_utc}>
        <th scope="row">{localTime(row.forecast_time_utc)}</th>
        <td>{formatValue(row.temperature_c, 1, '°C')}</td><td>{formatValue(row.precipitation_mm, 1, 'mm')}</td>
        <td>{formatValue(row.wind_speed_kmh, 0, 'km/h')}</td><td>{direction(row.wind_direction_deg)}</td>
        <td>{formatValue(row.relative_humidity_pct, 0, '%')}</td>
      </tr>)}</tbody>
    </table></div>}
  </m.section>;
}

const emptyRegion = [];

function regionalForecastLabels(summaries) {
  const { flood, wildfire, heatwave, coldwave } = summaries;
  const seasonal = (item, event, above, normal) => ({
    ...item, label: item.state === 'unavailable' ? 'No data' :
      item.events?.length ? event : item.crossings?.length ? above : normal,
  });
  return {
    flood: { ...flood, label: ({
      'No rainfall trigger': 'Rain below flood threshold',
      'Light rainfall': 'Light rain',
      'Increased monitoring': 'Rainfall requires monitoring',
      'Heavy rain · below model threshold': 'Heavy rain · below flood model threshold',
      'Elevated experimental hazard': 'High screening level',
      'Extreme experimental hazard': 'Extreme screening level',
    })[flood.label] ?? flood.label },
    wildfire: { ...wildfire, label: wildfire.peak ? 'Peak: ' + wildfire.peak.level : 'No data' },
    heatwave: seasonal(heatwave, 'Possible heatwave', 'Unusually hot', 'Not unusually hot'),
    coldwave: seasonal(coldwave, 'Possible cold wave', 'Unusually cold', 'Not unusually cold'),
  };
}

export function Forecasts({ entries, mapEntries, boundaryFeed, code, onChange, selectedCode, openAssistant }) {
  const flood = useFloodForecast();
  const [compare, setCompare] = useState('');
  const [scope, setScope] = useState(() => selectedCode ? 'commune' : 'regional');
  const regional = useRegional();
  const regionRows = regional.data?.data ?? emptyRegion;
  const [activeTime, setActiveTime] = useState('');
  const forecastEntries = useMemo(() => {
    const geometry = new Map(mapEntries.map(entry => [entry.code, entry]));
    return entries.map(entry => ({ ...geometry.get(entry.code), ...entry }));
  }, [entries, mapEntries]);
  const communeTab = useRef(null);
  const times = useMemo(() => forecastHours(flood.meta?.future_timestamps, regionRows), [flood.meta?.future_timestamps, regionRows]);
  const time = times.includes(activeTime) ? activeTime : times[0];
  const currentFlood = { ...flood, data: selectedFlood(flood, time) };
  const [mapOpened, setMapOpened] = useState(false);
  useViewContext('forecast', {time,hazard:'flood',freshness:currentFlood.data?.freshness,rows:regionRows.map(r=>({code:r.code,name:r.name,label:communeStatus('flood',time,r,currentFlood.data?.features?.find(f=>f.properties?.commune_code===r.code)?.properties).label}))});
  const isRegional = scope === 'regional';
  const isMap = scope === 'map';
  function inspectCommune(value) {
    onChange(value);
    setScope('commune');
  }
  const weather = useLiveWeather(scope === 'commune' ? code : '');
  const compared = useLiveWeather(scope !== 'commune' || compare === code ? '' : compare);
  const data = weather.data;
  const first = data?.hourly[0];
  const name = entries.find(row => row.code === code)?.name;
  const otherName = entries.find(row => row.code === compare)?.name;
  const rainfall = (data?.rainfall ?? []).map(item => {
    const other = compared.data?.rainfall.find(row => row.horizon_hours === item.horizon_hours);
    const aligned = other && +new Date(other.window_start_utc) === +new Date(item.window_start_utc) &&
      +new Date(other.window_end_utc) === +new Date(item.window_end_utc);
    return { ...item, comparison: aligned ? other.rainfall_total_mm : null };
  });

  return <m.div variants={stage} className="forecast-view forecast-investigation">
    <m.div variants={rise} className="monitor-tabs workspace-tabs" role="group" aria-label="Forecast view">
      <button type="button" aria-pressed={isRegional} onClick={() => setScope('regional')}>{t("Regional forecast")}</button>
      <button type="button" aria-pressed={isMap} onClick={() => { setMapOpened(true); setScope('map'); }}>{t("Forecast map")}</button>
      <button ref={communeTab} type="button" aria-pressed={scope === 'commune'} onClick={() => setScope('commune')}>{t("Commune forecast")}</button>
    </m.div>
    {mapOpened && <div hidden={!isMap}><ForecastWorkspace entries={forecastEntries} boundaryFeed={boundaryFeed}
      active={isMap} flood={flood} regional={regional} rows={regionRows} times={times} time={time}
      onTimeChange={setActiveTime} onInspect={value => {
        inspectCommune(value);
        requestAnimationFrame(() => communeTab.current?.focus());
      }} /></div>}
    {isRegional ? <>
      <m.section variants={rise} className="panel region-forecast">
        <div className="monitor-section-heading"><div><p className="eyebrow">{t("Tangier weather")}</p><h2>{t("Regional forecast")}</h2></div>
          <label className="monitor-control">{t("Inspect a commune")}<select value="" onChange={event => {
            inspectCommune(event.target.value);
          }}><option disabled value="">{t("Choose a commune")}</option>
            {entries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
        </div>
        {regional.status === 'loading' ? <div className="chart-skeleton" role="status" aria-label="Loading regional forecast" /> :
          regional.status === 'error' ? <p role="status">The regional forecast could not be loaded. You can still choose a commune to check its local forecast.</p> :
          <RegionalWeather rows={regionRows} />}
      </m.section>
      <m.section variants={rise} className="regional-hazards" aria-label="Regional hazard outlook">
        {regional.status === 'loading' ? <p className="panel-note" role="status">Loading regional hazard outlook…</p> :
          <HazardSummary summaries={regionalForecastLabels(hazardSummaries(regionRows, regional.data?.candidates,
            floodSummary(currentFlood, null, localTime(time))))} detail onInvestigate={inspectCommune} />}
      </m.section>
      <RegionalForecastCharts rows={regionRows} openAssistant={openAssistant} />
      {regionRows.some(row => row.weather) && <section className="panel">
        <h2>{t("Weather by commune")}</h2>
        <div className="monitor-table"><table><thead><tr><th>{t("Commune")}</th><th>{t("Current forecast temperature")}</th><th>{t("Humidity")}</th><th>{t("Wind")}</th><th>{t("24 h rain")}</th><th>{t("72 h rain")}</th></tr></thead>
          <tbody>{regionRows.map(row => <tr key={row.code}><th scope="row"><button type="button" className="text-link" onClick={() => {
            inspectCommune(row.code);
          }}>{row.name}</button></th>
            <td>{formatValue(row.weather?.current.temperature_c, 1, '°C')}</td>
            <td>{formatValue(row.weather?.current.relative_humidity_pct, 0, '%')}</td>
            <td>{formatValue(row.weather?.current.wind_speed_kmh, 0, 'km/h')}</td>
            {[24, 72].map(hours => <td key={hours}>{formatValue(row.weather?.rainfall.find(item => item.horizon_hours === hours)?.rainfall_total_mm, 1, 'mm')}</td>)}
          </tr>)}</tbody></table></div>
      </section>}
    </> : !isMap && <>
    <m.div variants={rise} className="monitor-controls chart-filters">
      <CommunePicker entries={entries} code={code} onChange={onChange} />
      <label className="monitor-control">Compare with
        <select value={compare === code ? '' : compare} onChange={event => setCompare(event.target.value)}>
          <option value="">No comparison</option>
          {entries.filter(row => row.code !== code).map(row => <option key={row.code} value={row.code}>{row.name}</option>)}
        </select>
      </label>
    </m.div>
    {weather.status === 'loading' ? <div className="chart-skeleton forecast-skeleton" aria-label="Loading forecast" role="status" /> :
      !data && <FeedStatus label="weather forecast" result={weather} />}
    {first && <m.section variants={rise} className="forecast-hero" aria-label="Current hourly forecast">
      <div><p className="eyebrow">{t("Current-hour forecast")}</p><h2>{name}</h2>
        <p className="hero-temperature"><MotionReading>{formatValue(first.temperature_c, 0, '°')}</MotionReading></p>
        <WeatherCondition code={first.weather_code} />
      </div>
      <div className="forecast-hero-details">
        <p><Droplets aria-hidden="true" />{formatValue(first.relative_humidity_pct, 0, '%')} humidity</p>
        <p><Wind aria-hidden="true" />{formatValue(first.wind_speed_kmh, 0, 'km/h')} wind
          {Number.isFinite(first.wind_direction_deg) && ' from ' + direction(first.wind_direction_deg)}</p>
        <p className="muted">{t("Valid")} <time dateTime={first.forecast_time_utc}>{localTime(first.forecast_time_utc)}</time> · Tangier time</p>
        <WeatherUpdated data={data} />
      </div>
      <DayStrip days={data.daily} />
    </m.section>}
    {compare && compare !== code && (compared.data ? <p className="muted compare-freshness">
      {otherName} · <time dateTime={compared.data.retrieved_at}>Updated {localTime(compared.data.retrieved_at)}</time>
      {compared.data.freshness === 'stale' && ' · Delayed update'}
    </p> : <FeedStatus label="comparison forecast" result={compared} />)}
    {Boolean(data?.hourly.length) && <HourlyOutlook data={data} comparison={compared.data} name={name} otherName={otherName} />}
    {data && <DailyComparison data={data} comparison={compared.data} name={name} otherName={otherName} openAssistant={openAssistant} />}
    <m.section variants={rise} className="monitor-card panel" aria-labelledby="rainfall-title">
      <div className="monitor-section-heading"><h2 id="rainfall-title">{t("Total rainfall")}</h2><span className="data-badge">{t("Forecast")}</span></div>
      {!rainfall.length && weather.status !== 'loading' && <p className="monitor-empty">{t("Rainfall forecast unavailable.")}</p>}
      {rainfall.length > 0 && <div className="rain-forecast">
        {rainfall.map(item => <article key={item.horizon_hours}>
          <h3>Next {item.horizon_hours} hours</h3>
          <strong><MotionReading>{formatValue(item.rainfall_total_mm, 1, 'mm')}</MotionReading></strong>
          <p className="muted">{localTime(item.window_start_utc)} – {localTime(item.window_end_utc)}</p>
          {item.comparison !== null && <p>{otherName} · {formatValue(item.comparison, 1, 'mm')}</p>}
        </article>)}
      </div>}
      {compared.data && rainfall.length > 0 && rainfall.every(row => row.comparison === null) &&
        <p className="muted">Rainfall totals are comparable when both forecast windows line up.</p>}
    </m.section>
    <ResearchForecasts code={code} name={name} compareCode={compare === code ? '' : compare} compareName={otherName} openAssistant={openAssistant} />
    </>}
  </m.div>;
}

export function Alerts({ inspect }) {
  const flood = useFloodForecast();
  const alerts = useFeed(endpoints.alerts, { query: { status: 'active', limit: 100 }, read: readRecords, pollMs: refresh });
  const update = useFeed(endpoints.pipeline, { pollMs: publicationRefresh });
  const candidates = useFeed(endpoints.alertCandidates, { read: readRecords, pollMs: refresh });
  const region = useRegional();
  const regionalRows = region.data?.data ?? [];
  const assessmentUpdate = oldestForecastUpdate([
    ...regionalRows.flatMap(row=>[row.wildfire?.freshness==='fresh'?row.wildfire.retrieved_at:null,row.thermal?.retrieved_at]),
    flood.meta?.freshness==='fresh'?(flood.meta.generated_at_utc??flood.meta.retrieved_at_utc):null
  ]);

  const science = useFeed(endpoints.scienceRuns, { read: readRecords, pollMs: publicationRefresh });
  const dataStages = [
    ['daily_observation_collection', 'Daily observation collection'],
    ['continuous_model_monitor', 'Continuous model monitoring'],
    ['daily_archive_and_anomalies', 'Historical weather and anomalies'],
    ['weather_rainfall_thermal_fwi', 'Weather, rainfall and hazard outlooks'],
    ['experimental_flood_forecast', 'Experimental flood outlook'],
    ['satellite_detections', 'Satellite detections'],
    ['postgis_daily_extension', 'Saving daily historical weather'],
    ['postgis_operational_forecasts', 'Saving forecasts to the database'],
    ['postgis_satellite_detections', 'Saving satellite observations'],
  ];
  const freshnessLabel = status => ({ completed: 'Fresh', fresh: 'Fresh', stale: 'Delayed update', expired: 'Stale', unavailable: 'Unavailable', error: 'Unavailable', loading: 'Loading…', missing: 'Missing', failed: 'Processing failed', credentials_required: 'Credentials required' }[status] ?? 'Not reported');
  const stageLabels = { verified: 'Verified', published: 'Published', failed: 'Failed', credentials_required: 'Credentials required', up_to_date: 'Up to date', no_persistent_drift: 'No sustained change in model data patterns', missing: 'Not reported' };
  const bands = ['Very Low', 'Low', 'Moderate', 'High', 'Very High', 'Extreme'];
  const assessed = regionalRows.filter(row => row.wildfire?.data?.some(day => Number.isFinite(day.index) && bands.includes(day.level)));
  const readings = assessed.flatMap(row => row.wildfire.data.filter(day => Number.isFinite(day.index) && bands.includes(day.level)));
  const bandCounts = Object.fromEntries(bands.map(level => [level, readings.filter(day => day.level === level).length]));
  const maxFwi = readings.length ? Math.max(...readings.map(day => day.index)) : null;
  const fwiFreshness = !readings.length ? 'unavailable' : assessed.some(row => row.wildfire.freshness !== 'fresh') ? 'stale' : 'fresh';
  const candidateRows = candidates.data?.status === 'current' ? candidates.data.data : [];
  const stageData = {};
  const recordStage = (key, item) => {
    if (!item) return;
    const timestamp = item.attempts?.at(-1)?.finished_at ?? item.finished_at_utc ?? item.finished_at ?? null;
    const previous = stageData[key];
    if (!previous || (timestamp && (!previous.timestamp || Date.parse(timestamp) > Date.parse(previous.timestamp)))) stageData[key] = { ...item, timestamp };
  };
  for (const [key, item] of Object.entries(update.data?.science ?? {})) recordStage(key, item);
  const runs = science.data?.data ?? [];
  for (const run of runs) for (const [key, item] of Object.entries(run.stages ?? {})) recordStage(key, item);
  const lastSuccessful = runs.filter(run => run.status === 'SUCCESS' && run.finished_at_utc).sort((a,b) => Date.parse(b.finished_at_utc) - Date.parse(a.finished_at_utc))[0];
  const lastUpdate = update.data?.finished_at ?? null;
  const stageKeys = [...dataStages, ...Object.keys(stageData).filter(key => !dataStages.some(([known]) => known === key)).map(key => [key, key.replaceAll('_', ' ')])];
  // Opt-in local build only. Never publish simulated records or mix them with live alerts.
  const demo = import.meta.env.VITE_TERRALERT_LOCAL_ALERT_TEST === '1' &&
    ['127.0.0.1', 'localhost'].includes(window.location.hostname)
    ? new URLSearchParams(window.location.search).get('alertTest') : null;
  const testing = ['all', 'wildfire', 'below-threshold'].includes(demo);
  const day = new Date(Date.now() + 86400000).toISOString().slice(0,10);
  const end = new Date(Date.now() + 3*86400000).toISOString().slice(0,10);
  const testRows = [
    {code:'test-fire',name:'Dar Chaoui',wildfire:{freshness:'fresh',data:[{date:day,index:demo==='below-threshold'?12:42.5,level:demo==='below-threshold'?'Moderate':'Very High'}]}},
    ...(demo==='below-threshold'?[]:[
      {code:'test-flood',name:'Gueznaia'},
      {code:'test-heat',name:'Al Manzla',thermal:{freshness:'fresh',events:[{hazard:'heatwave',start_date_utc:day,end_date_utc:end,duration_days:3,prospective_assessment:'UPCOMING_FULLY_FUTURE'}]}},
      {code:'test-cold',name:'Sebt Azzinate',thermal:{freshness:'fresh',events:[{hazard:'coldwave',start_date_utc:day,end_date_utc:end,duration_days:3,prospective_assessment:'UPCOMING_FULLY_FUTURE'}]}}
    ])
  ];
  const testFlood = demo==='below-threshold'?null:{meta:{freshness:'fresh'},data:{freshness:'fresh',features:[{properties:{commune_code:'test-flood',hazard_display_status:'ELEVATED_EXPERIMENTAL',valid_at_utc:day+'T12:00:00Z'}}]}};
  return <div className="alerts-view">
    <AlertAdvisories rows={testing?testRows:regionalRows} flood={testing?testFlood:flood} inspect={inspect} regionStatus={testing?'ready':region.status} simulated={testing} />
    {!testing && (import.meta.env.VITE_TERRALERT_NOTIFICATION_LAB === '1' || import.meta.env.VITE_TERRALERT_NOTIFICATIONS === '1') && <NotificationCenter />}
    {!testing && alerts.status === 'ready' && alerts.data.data.length > 0 && <section className="panel alert-banner">
      <h2>{t("Issued alerts")}</h2>
      {alerts.status === 'ready' && <ul className="monitor-list alert-list">{alerts.data.data.map(row => (
        <li key={row.id}>
          <div className="monitor-section-heading"><h3>{row.title}</h3><span className="data-badge">{row.severity}</span>
            {row.validation_status && row.validation_status !== 'validated' && <span className="data-badge provisional">{t("Preliminary results")}</span>}</div>
          <p>{row.message}</p>
          <p className="muted">{row.commune_name} · <time dateTime={row.issued_at}>{localTime(row.issued_at)}</time></p>
        </li>
      ))}</ul>}
    </section>}
    <m.section variants={rise} aria-labelledby="alert-assessments">
      <div className="monitor-section-heading section-heading"><div><h2 id="alert-assessments">{t("Risk outlook")}</h2>{assessmentUpdate&&<p className="panel-note">Oldest available forecast update · {localTime(assessmentUpdate)}</p>}</div>
        <a className="inline-link" href="#/forecasts">{t("View forecast details")}</a></div>
      <HazardSummary summaries={hazardSummaries(regionalRows, candidates.data, floodSummary(flood, null, localTime(flood.time)))} detail dangerLevels onInvestigate={code => inspect(code, 'forecasts')} />
      <p className="hazard-color-note">Colors distinguish hazard types, not danger levels. Flood assessments apply to the selected forecast hour.</p>
    </m.section>
    {!testing && <ImpactPanel rows={regionalRows} flood={flood} />}
    <section aria-labelledby="alert-monitoring-title"><div className="monitor-section-heading section-heading"><h2 id="alert-monitoring-title">Technical monitoring and fire danger diagnostics{testing ? " · Live data" : ""}</h2></div><div className="operations-grid alert-operations-grid">
      <div className="alert-left-column">
      <m.section variants={rise} className="monitor-card panel">
        <div className="monitor-section-heading"><h2>{t("High fire danger forecasts")}</h2><span className="data-badge provisional">{t("Research only")}</span></div>
        <p className="panel-note">This section lists forecasts with high, very high or extreme fire danger at local noon. It does not predict actual fires.</p>
        <div className="alert-metrics">
          <div><span>{t("Highest fire danger index (FWI)")}</span><strong>{maxFwi === null || !Number.isFinite(Number(maxFwi)) ? 'Unavailable' : format(Number(maxFwi), 1)}</strong></div>
          <div><span>{t("Communes assessed")}</span><strong>{regionalRows.length ? assessed.length + ' / ' + regionalRows.length : 'Unavailable'}</strong></div>
          <div><span>High or higher fire danger results</span><strong>{candidates.data?.status === 'current' ? candidateRows.length : 'Unavailable'}</strong></div>
        </div>
        <p className="panel-note">Number of daily commune forecasts in each fire danger level.</p>
        <p className="panel-note">Fire danger forecast · {freshnessLabel(fwiFreshness)} · {readings.length || 'No'} daily commune forecasts available.</p>
        <div className="alert-band-counts">{bands.map(level => <div key={level}><span>{level}</span><strong>{readings.length ? bandCounts[level] : '—'}</strong></div>)}</div>
        {candidates.data?.status === 'current' ? candidateRows.length ? <div className="monitor-table"><table>
          <thead><tr><th>{t("Commune")}</th><th>{t("Forecast date")}</th><th>{t("Danger band")}</th><th>FWI</th></tr></thead>
          <tbody>{candidateRows.map(row => <tr key={row.commune + row.forecast_date}>
            <th scope="row">{row.commune}</th><td>{dayLabel(row.forecast_date)}</td><td>{row.danger_level}</td><td>{format(row.fwi)}</td>
          </tr>)}</tbody></table></div> : <p className="quiet-state">No forecasts with high or higher fire danger in the latest results. This is a research screening result, not an official warning.</p> :
          <p className="quiet-state">{candidates.status === 'loading' ? 'Loading fire danger results…' : `Fire danger screening results: ${freshnessLabel(candidates.data?.status ?? 'unavailable')}. Metrics are not inferred from old forecast files.`}</p>}
      </m.section>
      <m.section variants={rise} className="monitor-card panel alert-freshness-card">
        <h2>{t("Data update status")}</h2>
        <p className="panel-note">Shows whether the data is up to date, not how dangerous the conditions are.</p>
        <dl className="alert-freshness-list">
          <div><dt>{t("Fire-weather outlook")}</dt><dd>{freshnessLabel(fwiFreshness)}</dd></div>
          <div><dt>{t("Fire danger screening results")}</dt><dd>{candidates.data?.status === 'current' ? 'Current' : freshnessLabel(candidates.data?.status ?? candidates.status)}</dd></div>
          <div><dt>{t("Automated forecast updates")}</dt><dd>{freshnessLabel(update.data?.status ?? update.status)}</dd></div>
          <div><dt>{t("Monitoring reports")}</dt><dd>{science.status === 'error' ? 'Unavailable' : runs.length ? (runs[0].status === 'SUCCESS' ? 'Latest run succeeded' : ['FAILED','FAILURE'].includes(runs[0].status) ? 'Processing failed' : runs[0].status) : 'No reports available'}</dd></div>
        </dl>
      </m.section>
      </div>
      <m.section variants={rise} className="monitor-card panel alert-updates-card" aria-labelledby="alert-updates-title">
        <h2 id="alert-updates-title">{t("Forecast updates")}</h2>
        <div className="alert-update-summary">
          <span className={`data-badge ${update.data?.status === 'completed' ? 'operational' : 'provisional'}`}>{freshnessLabel(update.data?.status ?? update.status)}</span>
          <span>{lastUpdate ? <>Last update · <time dateTime={lastUpdate}>{localTime(lastUpdate)}</time></> : 'Last update time unavailable'}</span>
        </div>
        <p className="panel-note">Last successful monitoring update: {lastSuccessful ? localTime(lastSuccessful.finished_at_utc) : 'Unavailable in recent history'}</p>
        <dl className="stage-list alert-stage-list" tabIndex={0} aria-label="Automated processing steps; scroll for more">
          {stageKeys.map(([key, label]) => {
            const item = stageData[key];
            const status = item?.status ?? 'missing';
            const stamp = item?.timestamp;
            return <div key={key}><dt>{label}</dt><dd><strong>{stageLabels[status] ?? status.replaceAll('_', ' ')}</strong><span>{stamp ? localTime(stamp) : item ? 'Timestamp not reported' : 'No stage report'}</span></dd></div>;
          })}
        </dl>
        <p className="panel-note">Each step shows the result of its latest recorded attempt. No report does not mean the step failed.</p>
        <a className="inline-link" href="#/analytics?workspace=operations">{t("View system and model monitoring")}</a>
      </m.section>
    </div></section>

  </div>;
}
