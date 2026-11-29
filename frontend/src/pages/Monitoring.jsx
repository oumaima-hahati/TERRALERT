import { useState } from 'react';
import { CloudRain, Droplets, Thermometer, Wind } from 'lucide-react';
import { LayerStatus } from '../components/common/LayerStatus';
import { formatValue } from '../components/map/popups';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords, readWeather } from '../services/api';

const refresh = 5 * 60_000;
const months = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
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

function useFeed(path, options) {
  const [revision, setRevision] = useState(0);
  const result = useApiQuery(path, { ...options, revision });
  return { ...result, retry: () => setRevision(current => current + 1) };
}

function FeedStatus({ label, result }) {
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
  const result = useLiveWeather(code);
  if (!code) return null;
  const current = result.data?.hourly[0];
  const rain = result.data?.rainfall.find(row => row.horizon_hours === 24);
  return <section className="overview-weather" aria-label="Local weather forecast">
    <div className="monitor-section-heading">
      <h2>Weather · {name}</h2>
      <a href="#/forecasts">View forecasts</a>
    </div>
    {current ? <>
      <dl className="conditions">
        <div><dt><Thermometer aria-hidden="true" /> Temperature</dt><dd>{formatValue(current.temperature_c, 1, '°C')}</dd></div>
        <div><dt><Wind aria-hidden="true" /> Wind</dt><dd>{formatValue(current.wind_speed_kmh, 0, 'km/h')}</dd></div>
        <div><dt><Droplets aria-hidden="true" /> Humidity</dt><dd>{formatValue(current.relative_humidity_pct, 0, '%')}</dd></div>
        <div><dt><CloudRain aria-hidden="true" /> 24-hour rainfall</dt><dd>{formatValue(rain?.rainfall_total_mm, 1, 'mm')}</dd></div>
      </dl>
      <WeatherUpdated data={result.data} />
    </> : <FeedStatus label="local weather" result={result} />}
  </section>;
}

const indicators = {
  precipitation_mean_monthly_mm: ['Rainfall', 'mm'],
  temperature_mean_c: ['Temperature', '°C'],
  humidity_mean_pct: ['Humidity', '%'],
  wind_mean_kmh: ['Wind', 'km/h'],
};

function MonthlyChart({ field, primary, comparison, primaryName, comparisonName }) {
  const [month, setMonth] = useState(1);
  if (!primary?.length) return null;
  const [label, unit] = indicators[field];
  const max = Math.max(1, ...primary.map(row => row[field]), ...(comparison ?? []).map(row => row[field]));
  return <figure className="monitor-chart" aria-label={'Monthly ' + label.toLowerCase()}>
    <div className="chart-key"><span>{primaryName}</span>{comparison && <span>{comparisonName}</span>}</div>
    <div className="chart-months">
      {primary.map(row => {
        const second = comparison?.find(item => item.month === row.month);
        const short = months.format(new Date(Date.UTC(2000, row.month - 1)));
        return <button key={row.month} type="button" aria-pressed={row.month === month} onClick={() => setMonth(row.month)}
          aria-label={`${short}, ${primaryName} ${formatValue(row[field], 1, unit)}${second ? `, ${comparisonName} ${formatValue(second[field], 1, unit)}` : ''}`}>
          <span className="chart-bars" aria-hidden="true">
            <i style={{ height: `${100 * row[field] / max}%` }} />
            {second && <i style={{ height: `${100 * second[field] / max}%` }} />}
          </span>
          <span>{short}</span>
        </button>;
      })}
    </div>
    <figcaption>
      {months.format(new Date(Date.UTC(2000, month - 1)))} · {primaryName} {formatValue(primary.find(row => row.month === month)?.[field], 1, unit)}
      {comparison && ` · ${comparisonName} ${formatValue(comparison.find(row => row.month === month)?.[field], 1, unit)}`}
    </figcaption>
  </figure>;
}

export function Analytics({ entries, code, onChange }) {
  const [metric, setMetric] = useState('precipitation_mean_monthly_mm');
  const [compare, setCompare] = useState('');
  const [showDaily, setShowDaily] = useState(false);
  const main = useFeed(endpoints.climatology, { enabled: Boolean(code), query: { commune_code: code }, read: readRecords });
  const comparison = useFeed(endpoints.climatology, { enabled: Boolean(compare && compare !== code), query: { commune_code: compare }, read: readRecords });
  const end = new Date();
  const start = new Date(end.valueOf() - 29 * 86_400_000);
  const daily = useFeed(endpoints.weatherHistory, { enabled: Boolean(showDaily && code), read: readRecords, query: {
    commune_code: code, start_date: start.toISOString().slice(0, 10), end_date: end.toISOString().slice(0, 10), limit: 90,
  } });

  return <>
    <div className="monitor-controls">
      <CommunePicker entries={entries} code={code} onChange={onChange} />
      <label className="monitor-control">Compare with
        <select value={compare === code ? '' : compare} onChange={event => setCompare(event.target.value)}>
          <option value="">No comparison</option>
          {entries.filter(entry => entry.code !== code).map(entry => <option value={entry.code} key={entry.code}>{entry.name}</option>)}
        </select>
      </label>
      <label className="monitor-control">Measure
        <select value={metric} onChange={event => setMetric(event.target.value)}>
          {Object.entries(indicators).map(([key, [label]]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </label>
    </div>
    <section className="monitor-card" aria-labelledby="climate-title">
      <h2 id="climate-title">Monthly averages{main.data && ` · ${main.data.start_year}–${main.data.end_year}`}</h2>
      <FeedStatus label="historical averages" result={main} />
      {compare && compare !== code && <FeedStatus label="comparison" result={comparison} />}
      <MonthlyChart field={metric} primary={main.data?.data} comparison={comparison.data?.data}
        primaryName={entries.find(entry => entry.code === code)?.name} comparisonName={entries.find(entry => entry.code === compare)?.name} />
    </section>
    <section className="monitor-card">
      <div className="monitor-section-heading">
        <h2>Daily weather</h2>
        <button type="button" className="text-button" aria-expanded={showDaily} onClick={() => setShowDaily(current => !current)}>
          {showDaily ? 'Hide observations' : 'Show last 30 days'}
        </button>
      </div>
      {showDaily && <>
        <FeedStatus label="daily observations" result={daily} />
        {daily.status === 'ready' && <div className="monitor-table"><table>
          <thead><tr><th>Date</th><th>Rainfall</th><th>Minimum</th><th>Maximum</th></tr></thead>
          <tbody>{daily.data.data.map((row, index) => <tr key={row.id ?? index}>
            <th scope="row">{row.observation_date}</th><td>{formatValue(row.rainfall_mm, 1, 'mm')}</td>
            <td>{formatValue(row.temperature_min_c, 1, '°C')}</td><td>{formatValue(row.temperature_max_c, 1, '°C')}</td>
          </tr>)}</tbody>
        </table></div>}
      </>}
    </section>
  </>;
}

function ResearchForecasts({ code }) {
  const result = useFeed(endpoints.hazardForecasts, { enabled: Boolean(code), query: { commune_code: code }, pollMs: refresh });
  const { wildfire, thermal } = result.data ?? {};
  const terminal = result.status === 'ready';
  return <>
    <section className="monitor-card">
      <div className="monitor-section-heading"><h2>Wildfire weather</h2><span className="data-badge provisional">Provisional</span></div>
      {wildfire ? <>
        <WeatherUpdated data={wildfire} />
        <ul className="monitor-list">
          {wildfire.data.map(row => <li key={row.date}>
            <time dateTime={row.date}>{row.date} UTC</time><strong>{row.level} · FWI {formatValue(row.index, 1)}</strong>
          </li>)}
        </ul>
      </> : terminal ? <p className="muted">No current wildfire weather forecast.</p> : <FeedStatus label="wildfire forecast" result={result} />}
    </section>
    <section className="monitor-card">
      <div className="monitor-section-heading"><h2>Heatwaves and cold waves</h2><span className="data-badge provisional">Provisional</span></div>
      {thermal ? <>
        <WeatherUpdated data={thermal} />
        {thermal.events.length ? <ul className="monitor-list">{thermal.events.map(row => (
          <li key={row.hazard + row.start_date_utc}>
            <strong>{row.hazard === 'heatwave' ? 'Potential heatwave' : 'Potential cold wave'}</strong>
            <span>{row.start_date_utc} – {row.end_date_utc} UTC</span>
            {row.prospective_assessment.startsWith('CURRENT_DAY') && <small>Includes retrieval day</small>}
          </li>
        ))}</ul> : <p className="muted">No potential heatwave or cold-wave period in this forecast.</p>}
        <div className="monitor-table"><table>
          <thead><tr><th>Date (UTC)</th><th>Heat threshold</th><th>Cold threshold</th></tr></thead>
          <tbody>{thermal.data.map(row => <tr key={row.forecast_date_utc}>
            <th scope="row">{row.forecast_date_utc}</th>
            <td>{row.above_heat_threshold ? 'Exceeded' : 'Within threshold'}</td>
            <td>{row.below_cold_threshold ? 'Crossed' : 'Within threshold'}</td>
          </tr>)}</tbody>
        </table></div>
      </> : terminal ? <p className="muted">No current heatwave or cold-wave forecast.</p> : <FeedStatus label="heatwave and cold-wave forecasts" result={result} />}
    </section>
  </>;
}

export function Forecasts({ entries, code, onChange }) {
  const weather = useLiveWeather(code);
  const data = weather.data;
  return <>
    <div className="monitor-controls"><CommunePicker entries={entries} code={code} onChange={onChange} /></div>
    <section className="monitor-card" aria-labelledby="rainfall-title">
      <div className="monitor-section-heading"><h2 id="rainfall-title">Rainfall forecast</h2><span className="data-badge provisional">Provisional</span></div>
      <FeedStatus label="weather forecast" result={weather} />
      {data && <>
        <div className="rain-forecast">
          {data.rainfall.map(window => <article key={window.horizon_hours}>
            <h3>Next {window.horizon_hours} hours</h3>
            <strong>{formatValue(window.rainfall_total_mm, 1, 'mm')}</strong>
            <p className="muted">{localTime(window.window_start_utc)} – {localTime(window.window_end_utc)}</p>
          </article>)}
        </div>
        <WeatherUpdated data={data} />
      </>}
    </section>
    {data?.hourly.length > 0 && <section className="monitor-card">
      <h2>Hourly outlook · next 24 hours</h2>
      <p className="muted freshness">Tangier time</p>
      <div className="monitor-table"><table>
        <thead><tr><th>Hour</th><th>Temperature</th><th>Rainfall</th><th>Wind</th><th>Humidity</th></tr></thead>
        <tbody>{data.hourly.slice(0, 24).map(row => <tr key={row.forecast_time_utc}>
          <th scope="row"><time dateTime={row.forecast_time_utc} title={localTime(row.forecast_time_utc)}>{hourTime.format(new Date(row.forecast_time_utc))}</time></th>
          <td>{formatValue(row.temperature_c, 1, '°C')}</td><td>{formatValue(row.precipitation_mm, 1, 'mm')}</td>
          <td>{formatValue(row.wind_speed_kmh, 0, 'km/h')}</td><td>{formatValue(row.relative_humidity_pct, 0, '%')}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    <ResearchForecasts code={code} />
  </>;
}

export function Alerts() {
  const alerts = useFeed(endpoints.alerts, { query: { status: 'active', limit: 100 }, read: readRecords, pollMs: refresh });
  const update = useFeed(endpoints.pipeline, { pollMs: refresh });
  const updateText = { completed: 'Completed', failed: 'Failed', stale: 'Delayed update', unavailable: 'Unavailable' };
  return <>
    <section className="monitor-card">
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
    </section>
    <section className="monitor-card">
      <h2>Forecast updates</h2>
      <FeedStatus label="forecast update status" result={update} />
      {update.data && <p className="muted">{updateText[update.data.status] ?? 'Unavailable'}
        {update.data.finished_at && <> · <time dateTime={update.data.finished_at}>{localTime(update.data.finished_at)}</time></>}
      </p>}
    </section>
  </>;
}
