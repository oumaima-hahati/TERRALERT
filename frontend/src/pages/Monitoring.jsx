import { m, useReducedMotion } from 'motion/react';
import { MotionReading, rise, stage } from '../components/motion/transitions';
import { useEffect, useState } from 'react';
import { useMapState } from '../context/MapState';
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, Snowflake, Sun, Thermometer, Wind } from 'lucide-react';
import { LayerStatus } from '../components/common/LayerStatus';
import { formatValue } from '../components/map/popups';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords, readWeather } from '../services/api';
import { MonitorChart, seriesOption } from '../components/charts/MonitorChart';
import { number } from './monitoring-utils';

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
        <div><dt><Thermometer aria-hidden="true" /> Temperature</dt><dd><MotionReading>{formatValue(current.temperature_c, 1, '°C')}</MotionReading></dd></div>
        <div><dt><Wind aria-hidden="true" /> Wind</dt><dd><MotionReading>{formatValue(current.wind_speed_kmh, 0, 'km/h')}</MotionReading></dd></div>
        <div><dt><Droplets aria-hidden="true" /> Humidity</dt><dd><MotionReading>{formatValue(current.relative_humidity_pct, 0, '%')}</MotionReading></dd></div>
        <div><dt><CloudRain aria-hidden="true" /> 24-hour rainfall</dt><dd><MotionReading>{formatValue(rain?.rainfall_total_mm, 1, 'mm')}</MotionReading></dd></div>
      </dl>
      <WeatherUpdated data={result.data} />
    </> : <FeedStatus label="local weather" result={result} />}
  </m.section>;
}

function ResearchForecasts({ code, name, compareCode, compareName }) {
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
  return <>
    <m.section variants={rise} className="monitor-card">
      <div className="monitor-section-heading"><h2>Wildfire weather</h2><span className="data-badge provisional">Research forecast</span></div>
      {wildfire ? <>
        <WeatherUpdated data={wildfire} />
        <MonitorChart label="Forecast FWI evolution" option={seriesOption(dates, fwiSeries, 'FWI')}>
          Fire-weather conditions · satellite detections are shown separately in Explore Map.
        </MonitorChart>
        {compareCode && comparison.status !== 'loading' && fwiSeries.length < 2 &&
          <p className="muted">A matching FWI run is unavailable for {compareName}.</p>}
        <ul className="monitor-list">
          {wildfire.data.map(row => <li key={row.date}>
            <time dateTime={row.date}>{row.date} UTC</time><strong>{row.level} · FWI {formatValue(row.index, 1)}</strong>
          </li>)}
        </ul>
      </> : terminal ? <p className="muted">No current wildfire weather forecast.</p> : <FeedStatus label="wildfire forecast" result={result} />}
    </m.section>
    <m.section variants={rise} className="monitor-card">
      <div className="monitor-section-heading"><h2>Heatwaves and cold waves</h2><span className="data-badge provisional">Research forecast</span></div>
      {thermal ? <>
        <WeatherUpdated data={thermal} />
        {thermal.events.length ? <ul className="monitor-list">{thermal.events.map(row => (
          <li key={row.hazard + row.start_date_utc}>
            <strong>{row.hazard === 'heatwave' ? 'Potential heatwave' : 'Potential cold wave'}</strong>
            <span>{row.start_date_utc} – {row.end_date_utc} UTC</span>
            {row.prospective_assessment.startsWith('CURRENT_DAY') && <small>Includes retrieval day</small>}
          </li>
        ))}</ul> : <p className="muted">No potential heatwave or cold-wave period in this forecast.</p>}
        <MonitorChart label="Provisional thermal threshold timeline" option={{
          xAxis: { type: 'category', data: thermal.data.map(row => row.forecast_date_utc.slice(5)) },
          yAxis: { type: 'category', data: ['Cold', 'Heat'] },
          visualMap: { show: false, type: 'piecewise', dimension: 2, pieces: [
            { value: 0, color: '#a2aaad' }, { value: 1, color: '#3989bb' }, { value: 2, color: '#be6340' },
          ] },
          tooltip: { trigger: 'item', formatter: item => item.value[2] === 0 ? 'Within threshold' :
            item.value[2] === 1 ? 'Below cold threshold' : 'Above heat threshold' },
          grid: { top: 12, bottom: 35 },
          series: [{ type: 'heatmap', data: thermal.data.flatMap((day, index) => [
            [index, 0, day.below_cold_threshold ? 1 : 0], [index, 1, day.above_heat_threshold ? 2 : 0],
          ]) }],
        }}>UTC dates · forecast threshold crossings</MonitorChart>
        <div className="monitor-table"><table>
          <thead><tr><th>Date (UTC)</th><th>Heat threshold</th><th>Cold threshold</th></tr></thead>
          <tbody>{thermal.data.map(row => <tr key={row.forecast_date_utc}>
            <th scope="row">{row.forecast_date_utc}</th>
            <td>{row.above_heat_threshold ? 'Exceeded' : 'Within threshold'}</td>
            <td>{row.below_cold_threshold ? 'Crossed' : 'Within threshold'}</td>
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
      <h2>Hourly outlook</h2>
      <label className="monitor-control">Forecast window
        <select value={hours} onChange={event => setHours(Number(event.target.value))}>
          <option value={24}>24 hours</option><option value={72}>72 hours</option>
        </select>
      </label>
    </div>
    <div className="monitor-tabs" aria-label="Hourly measure">
      {Object.entries(outlookMetrics).map(([field, [text]]) => <button type="button" key={field}
        onClick={() => setMetric(field)} aria-pressed={metric === field}>{text}</button>)}
    </div>
    {series.some(item => item.data.some(value => value !== null)) ? <MonitorChart label={'Hourly ' + label.toLowerCase()} option={option}>
      Morocco time
    </MonitorChart> : <p className="monitor-empty">No {label.toLowerCase()} readings are available.</p>}
    <button type="button" className="text-button" onClick={() => setDetails(current => !current)} aria-expanded={details}>
      {details ? 'Hide hourly values' : 'Show hourly values'}
    </button>
    {details && <div className="monitor-table"><table>
      <thead><tr><th>Morocco time</th><th>Temperature</th><th>Rainfall</th><th>Wind</th><th>Direction</th><th>Humidity</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.forecast_time_utc}>
        <th scope="row">{localTime(row.forecast_time_utc)}</th>
        <td>{formatValue(row.temperature_c, 1, '°C')}</td><td>{formatValue(row.precipitation_mm, 1, 'mm')}</td>
        <td>{formatValue(row.wind_speed_kmh, 0, 'km/h')}</td><td>{direction(row.wind_direction_deg)}</td>
        <td>{formatValue(row.relative_humidity_pct, 0, '%')}</td>
      </tr>)}</tbody>
    </table></div>}
  </m.section>;
}

export function Forecasts({ entries, code, onChange }) {
  const [compare, setCompare] = useState('');
  const weather = useLiveWeather(code);
  const compared = useLiveWeather(compare === code ? '' : compare);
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

  return <m.div variants={stage} className="forecast-view">
    <m.div variants={rise} className="monitor-controls">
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
      <div><p className="eyebrow">Current-hour forecast</p><h2>{name}</h2>
        <p className="hero-temperature"><MotionReading>{formatValue(first.temperature_c, 0, '°')}</MotionReading></p>
        <WeatherCondition code={first.weather_code} />
      </div>
      <div className="forecast-hero-details">
        <p><Droplets aria-hidden="true" />{formatValue(first.relative_humidity_pct, 0, '%')} humidity</p>
        <p><Wind aria-hidden="true" />{formatValue(first.wind_speed_kmh, 0, 'km/h')} wind
          {Number.isFinite(first.wind_direction_deg) && ' from ' + direction(first.wind_direction_deg)}</p>
        <WeatherUpdated data={data} />
      </div>
      <DayStrip days={data.daily} />
    </m.section>}
    {compare && compare !== code && (compared.data ? <p className="muted compare-freshness">
      {otherName} · <time dateTime={compared.data.retrieved_at}>Updated {localTime(compared.data.retrieved_at)}</time>
      {compared.data.freshness === 'stale' && ' · Delayed update'}
    </p> : <FeedStatus label="comparison forecast" result={compared} />)}
    {Boolean(data?.hourly.length) && <HourlyOutlook data={data} comparison={compared.data} name={name} otherName={otherName} />}
    <m.section variants={rise} className="monitor-card" aria-labelledby="rainfall-title">
      <div className="monitor-section-heading"><h2 id="rainfall-title">Cumulative rainfall</h2><span className="data-badge">Forecast</span></div>
      {!rainfall.length && weather.status !== 'loading' && <p className="monitor-empty">Rainfall forecast unavailable.</p>}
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
    <ResearchForecasts code={code} name={name} compareCode={compare === code ? '' : compare} compareName={otherName} />
  </m.div>;
}

export function Alerts() {
  const alerts = useFeed(endpoints.alerts, { query: { status: 'active', limit: 100 }, read: readRecords, pollMs: refresh });
  const update = useFeed(endpoints.pipeline, { pollMs: publicationRefresh });
  const executions = useFeed(endpoints.scienceRuns, { query: { limit: 5 }, read: readRecords, pollMs: publicationRefresh });
  const candidates = useFeed(endpoints.alertCandidates, { read: readRecords, pollMs: refresh });
  const updateText = { completed: 'Completed', failed: 'Failed', stale: 'Delayed update', unavailable: 'Unavailable' };
  const dataStages = [
    ['daily_archive_and_anomalies', 'Historical weather and anomalies'],
    ['weather_rainfall_thermal_fwi', 'Weather, rainfall and hazard outlooks'],
    ['satellite_detections', 'Satellite detections'],
  ];
  const stageLabels = { verified: 'Verified', published: 'Updated', failed: 'Update failed', credentials_required: 'Feed unavailable' };
  return <>
    <m.section variants={rise} className="monitor-card">
      <h2>Active alerts</h2>
      {alerts.status === 'empty' ? <p className="muted">No active alerts were reported.</p> : <FeedStatus label="active alerts" result={alerts} />}
      {alerts.status === 'ready' && <ul className="monitor-list alert-list">{alerts.data.data.map(row => (
        <li key={row.id}>
          <div className="monitor-section-heading">
            <h3>{row.title}</h3>
            <span className="data-badge">{row.severity}</span>
            {row.validation_status && row.validation_status !== 'validated' && <span className="data-badge provisional">Provisional</span>}
          </div>
          <p>{row.message}</p>
          <p className="muted">{row.commune_name} · <time dateTime={row.issued_at}>{localTime(row.issued_at)}</time></p>
        </li>
      ))}</ul>}
    </m.section>
    {candidates.data?.status === 'current' && <m.section variants={rise} className="monitor-card">
      <div className="monitor-section-heading"><h2>Fire-weather signals</h2><span className="data-badge provisional">Research signal</span></div>
      {candidates.data.data.length ? <ul className="monitor-list">{candidates.data.data.map(row => <li key={row.commune + row.forecast_date}>
        <strong>{row.commune}</strong><span>{row.forecast_date} UTC · {row.danger_level} · FWI {formatValue(row.fwi, 1)}</span>
      </li>)}</ul> : <p className="muted">No provisional fire-weather signals in the latest run.</p>}
    </m.section>}
    <m.section variants={rise} className="monitor-card">
      <h2>Forecast updates</h2>
      <FeedStatus label="forecast update status" result={update} />
      {update.data && <p className="muted">{updateText[update.data.status] ?? 'Unavailable'}
        {update.data.finished_at && <> · <time dateTime={update.data.finished_at}>{localTime(update.data.finished_at)}</time></>}
      </p>}
      {update.data?.science && <ul className="monitor-list">
        {dataStages.filter(([key]) => update.data.science[key]).map(([key, label]) =>
          <li key={key}><strong>{label}</strong><span className="muted">{stageLabels[update.data.science[key].status]}</span></li>
        )}
      </ul>}
      {executions.data?.data.length > 0 && <details className="anomaly-observations">
        <summary>Recent scientific updates</summary>
        <ul className="monitor-list">{executions.data.data.map(run => <li key={run.run_id}>
          <time dateTime={run.finished_at_utc}>{localTime(run.finished_at_utc)}</time>
          <strong>{run.status === 'SUCCESS' ? 'Completed' : 'Failed'}</strong>
          {run.mlflow?.status === 'tracked' && <span className="muted">Tracked in MLflow</span>}
        </li>)}</ul>
      </details>}
    </m.section>
  </>;
}
