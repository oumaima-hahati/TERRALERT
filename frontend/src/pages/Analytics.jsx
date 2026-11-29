import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { MonitorChart, seriesOption } from '../components/charts/MonitorChart';
import { IconButton } from '../components/common/IconButton';
import { useMapState } from '../context/MapState';
import { endpoints, readRecords } from '../services/api';
import { CommunePicker, FeedStatus, useFeed } from './Monitoring';
import { aggregateObservations, exportCsv, number } from './monitoring-utils';

const modes = {
  climate: 'Climate averages', observations: 'Weather trends', indicators: 'Commune indicators', detections: 'Fire archive', anomalies: 'Weather anomalies',
};
const measures = {
  climate: {
    precipitation_mean_monthly_mm: ['Rainfall', 'mm'], temperature_mean_c: ['Temperature', '°C'],
    humidity_mean_pct: ['Humidity', '%'], wind_mean_kmh: ['Wind', 'km/h'],
  },
  observations: {
    temperature_mean_c: ['Temperature', '°C'], temperature_min_c: ['Minimum temperature', '°C'],
    temperature_max_c: ['Maximum temperature', '°C'], rainfall_mm: ['Rainfall', 'mm'],
    humidity_pct: ['Humidity', '%'], wind_speed_kmh: ['Wind', 'km/h'],
  },
  indicators: {
    population: ['Population', 'people'], density: ['Population density', 'people/km²'],
    elevation: ['Mean elevation', 'm'], slope: ['Mean slope', '°'], vegetation: ['Vegetation cover', '%'],
    drainage: ['Drainage density', 'km/km²'], heatwave_events: ['Heatwave events', 'events'],
    heatwave_days: ['Heatwave days', 'days'], potential_person_days_2024: ['Potential heatwave exposure', 'person-days'],
    coldwave_events: ['Cold-wave events', 'events'], coldwave_days: ['Cold-wave days', 'days'],
    fwi_mean: ['Historical mean FWI', 'index'], high_days: ['High-or-higher FWI days', 'days'],
  },
  detections: { detections: ['Archived thermal detections', 'detections'] },
  anomalies: { score: ['Weather anomaly score', 'score'] },
};
const seasons = ['DJF', 'MAM', 'JJA', 'SON'];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateCategories(first, last, period) {
  if (!first || !last) return [];
  const keys = new Set();
  const end = new Date(last + 'T00:00:00Z');
  for (let day = new Date(first + 'T00:00:00Z'); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const stamp = day.toISOString().slice(0, 10);
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth() + 1;
    if (period === 'daily') keys.add(stamp);
    else if (period === 'annual') keys.add(String(year));
    else if (period === 'monthly') keys.add(stamp.slice(0, 7));
    else {
      const season = month === 12 || month < 3 ? 'DJF' : month < 6 ? 'MAM' : month < 9 ? 'JJA' : 'SON';
      keys.add(`${year + Number(month === 12)} ${season}`);
    }
  }
  return [...keys];
}

function chartData(rows, mode, period, field) {
  if (mode === 'indicators') return rows.map(row => ({ name: row.name, points: [[row.name, number(row[field])]] }));
  return rows.map(row => ({
    name: row.name + (row.source ? ` · ${row.source}${row.version === 'unspecified' ? '' : ' ' + row.version}` : ''),
    points: mode === 'observations' ? aggregateObservations(row.data, period, field) : row.data.map(item =>
      [mode === 'climate' ? period === 'seasonal' ? item.season : months[item.month - 1] : item.date, number(item[field])],
    ),
  }));
}

function Heatmap({ data, label, unit }) {
  const years = [...new Set(data.map(([date]) => date.slice(0, 4)))];
  const values = data.flatMap(([date, value]) => {
    if (value === null) return [];
    return [[Number(date.slice(5)) - 1, years.indexOf(date.slice(0, 4)), value]];
  });
  if (!values.length) return <p className="monitor-empty">No complete monthly values are available for this heatmap.</p>;
  return <MonitorChart label={'Historical ' + label.toLowerCase() + ' heatmap'} option={{
    xAxis: { type: 'category', data: months },
    yAxis: { type: 'category', data: years },
    grid: { top: 24, bottom: 68 },
    visualMap: { min: Math.min(...values.map(item => item[2])), max: Math.max(...values.map(item => item[2])),
      dimension: 2, orient: 'horizontal', left: 'center', bottom: 8, calculable: true,
      inRange: { color: ['#dcefe8', '#27846d', '#57388e'] }, text: [unit, ''] },
    tooltip: { trigger: 'item', formatter: item => `${months[item.value[0]]} ${years[item.value[1]]} · ${item.value[2]} ${unit}` },
    series: [{ type: 'heatmap', data: values }],
  }} />;
}

export function Analytics({ entries, code, onChange }) {
  const { state, setState } = useMapState();
  const [mode, setMode] = useState('climate');
  const [measure, setMeasure] = useState('precipitation_mean_monthly_mm');
  const [compare, setCompare] = useState([]);
  const [period, setPeriod] = useState('monthly');
  const [heatmap, setHeatmap] = useState(false);
  const [heatmapSeries, setHeatmapSeries] = useState('');
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');
  const [rangeError, setRangeError] = useState('');
  const start = state.dateRange.start || (mode === 'detections' ? '2001-01-01' : '2023-01-01');
  const end = state.dateRange.end || (mode === 'detections' ? '2026-08-18' : '2025-12-31');
  const selected = [code, ...compare.filter(item => item !== code)].filter(Boolean).slice(0, 5);
  const query = { communes: selected.join(',') };
  if (mode === 'climate') query.period = period;
  if (['observations', 'detections', 'anomalies'].includes(mode)) Object.assign(query, { start, end });
  const result = useFeed(endpoints.analytics[mode], { enabled: Boolean(code), query, read: readRecords });
  const [label, unit] = measures[mode][measure];
  const rows = result.data?.data ?? [];
  const data = chartData(rows, mode, heatmap ? 'monthly' : period, measure);
  const dates = [...new Set(data.flatMap(item => item.points.map(([key]) => key)))].sort();
  const actualDates = mode === 'observations' ? rows.flatMap(row => row.data.map(item => item.date)).sort() : [];
  const categories = mode === 'climate' ? period === 'seasonal' ? seasons : months
    : mode === 'observations' ? dateCategories(actualDates[0], actualDates.at(-1), heatmap ? 'monthly' : period) : dates;
  const byName = data.map(({ name, points }) => ({ name, values: new Map(points) }));
  const bars = mode === 'indicators';
  const series = bars ? [{ name: label, type: 'bar', data: categories.map(name => byName.find(item => item.name === name)?.values.get(name) ?? null) }]
    : byName.map(({ name, values }) => ({ name, type: mode === 'detections' || measure.includes('rainfall') || measure.includes('precipitation') ? 'bar' : 'line',
      data: categories.map(key => values.get(key) ?? null) }));
  const hasData = series.some(item => item.data.some(value => value !== null));
  const title = mode === 'climate' ? (period === 'seasonal' ? 'Seasonal ' : 'Monthly ') + label.toLowerCase() : label;

  function chooseMode(next) {
    setMode(next);
    setPeriod(next === 'observations' ? 'daily' : 'monthly');
    setHeatmap(false);
    setMeasure(Object.keys(measures[next])[0]);
  }

  function applyRange(event) {
    event.preventDefault();
    const from = draftStart || start;
    const to = draftEnd || end;
    if (from > to || Date.parse(to) - Date.parse(from) > 30 * 366 * 86_400_000) {
      setRangeError('Choose an ordered period of up to 30 years.');
      return;
    }
    setRangeError('');
    setState(current => ({ ...current, dateRange: { start: from, end: to } }));
  }

  return <div className="analytics-view">
    <div className="monitor-tabs" aria-label="Analytics view">
      {Object.entries(modes).map(([key, name]) => <button type="button" key={key} aria-pressed={mode === key} onClick={() => chooseMode(key)}>{name}</button>)}
    </div>
    <div className="monitor-controls">
      <CommunePicker entries={entries} code={code} onChange={onChange} />
      <label className="monitor-control">Compare with
        <select value="" disabled={selected.length >= 5} onChange={event => setCompare(current => [...current, event.target.value])}>
          <option value="" disabled>Add a commune</option>
          {entries.filter(entry => !selected.includes(entry.code)).map(entry => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
        </select>
      </label>
      <label className="monitor-control">Measure
        <select value={measure} onChange={event => setMeasure(event.target.value)}>
          {Object.entries(measures[mode]).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {(mode === 'climate' || mode === 'observations') && <label className="monitor-control">Interval
        <select value={period} onChange={event => { setPeriod(event.target.value); setHeatmap(false); }}>
          {(mode === 'climate' ? ['monthly', 'seasonal'] : ['daily', 'monthly', 'seasonal', 'annual']).map(value =>
            <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
        </select>
      </label>}
    </div>
    {selected.length > 1 && <div className="comparison-chips" aria-label="Selected comparisons">
      {selected.slice(1).map(key => <button className="text-button" key={key} type="button" onClick={() => setCompare(current => current.filter(item => item !== key))}>
        {entries.find(row => row.code === key)?.name}<X size={14} aria-hidden="true" />
      </button>)}
    </div>}
    {(['observations', 'detections', 'anomalies'].includes(mode)) && <form className="monitor-controls date-controls" onSubmit={applyRange}>
      <label className="monitor-control">From<input type="date" value={draftStart || start} onChange={event => setDraftStart(event.target.value)} required /></label>
      <label className="monitor-control">To<input type="date" value={draftEnd || end} onChange={event => setDraftEnd(event.target.value)} required /></label>
      <button type="submit" className="text-button">Apply dates</button>
      {rangeError && <p role="alert">{rangeError}</p>}
    </form>}
    <section className="monitor-card analytics-chart">
      <div className="monitor-section-heading">
        <div><h2>{title}</h2>
          {mode === 'climate' && <p className="muted">2001–2025 climate baseline</p>}
          {mode === 'anomalies' && result.data?.model_version && <p className="muted">Provisional · model {result.data.model_version}</p>}
          {mode === 'indicators' && measure.startsWith('fwi') && <span className="data-badge provisional">Provisional</span>}
        </div>
        <div className="chart-actions">
          {mode === 'observations' && selected.length === 1 &&
            <button type="button" className="text-button" aria-pressed={heatmap} onClick={() => setHeatmap(current => !current)}>Heatmap</button>}
          <IconButton icon={Download} label="Export chart data" disabled={!hasData} onClick={() =>
            exportCsv('terralert-' + measure, ['series', 'period', 'value', 'unit'],
              data.flatMap(item => item.points.map(([key, value]) => [item.name, key, value, unit])))} />
        </div>
      </div>
      {result.status === 'loading' ? <div className="chart-skeleton" role="status" aria-label="Loading chart" /> :
        result.status === 'error' ? <FeedStatus label={mode === 'observations' ? 'daily observations' : 'analytics'} result={result} /> :
        !hasData ? <p className="monitor-empty">{mode === 'anomalies' && result.data?.status === 'missing'
          ? 'Approved anomaly results are unavailable.' : 'No records with values for this selection.'}</p> :
        heatmap ? <>
          {data.length > 1 && <label className="monitor-control">Heatmap series
            <select value={data.some(item => item.name === heatmapSeries) ? heatmapSeries : data[0].name}
              onChange={event => setHeatmapSeries(event.target.value)}>
              {data.map(item => <option key={item.name}>{item.name}</option>)}
            </select>
          </label>}
          <Heatmap data={(data.find(item => item.name === heatmapSeries) ?? data[0]).points} label={label} unit={unit} />
        </> :
        <MonitorChart label={title} option={seriesOption(categories, series, unit, { zoom: categories.length > 18, rotate: bars ? 15 : 0 })}>
          {mode === 'detections' ? 'Archive detections by acquisition date.' : mode === 'observations' && measure === 'rainfall_mm' &&
            period !== 'daily' ? 'Rainfall totals require a complete period.' : null}
        </MonitorChart>}
    </section>
  </div>;
}
