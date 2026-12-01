import { useMemo, useState } from 'react';
import { MonitorChart, seriesOption } from '../components/charts/MonitorChart';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readRecords } from '../services/api';
import { aggregateObservations, number } from './monitoring-utils';
import { format } from './Regional';

const archiveSource = 'NASA POWER + CHIRPS';

function pairedTrend(rows, interval, field) {
  const datasets = rows.map(row => ({ name: row.name, points: new Map(aggregateObservations(row.data, interval, field)) }));
  const keys = [...new Set(datasets.flatMap(item => [...item.points.keys()]))].sort();
  return { keys, series: datasets.map(item => ({ name: item.name,
    type: field === 'rainfall_mm' ? 'bar' : 'line', data: keys.map(key => item.points.get(key) ?? null) })) };
}

export function ClimateDetails({ codes, start, end, Heatmap, selectChart }) {
  const result = useApiQuery(endpoints.analytics.observations, { enabled: Boolean(codes), read: readRecords,
    query: { communes: codes, start, end, source: archiveSource } });
  const data = result.data?.data;
  const [interval, setInterval] = useState('annual');
  const view = useMemo(() => {
    if (!data?.length) return null;
    return {
      rainfall: pairedTrend(data, interval, 'rainfall_mm'),
      temperature: pairedTrend(data, 'seasonal', 'temperature_mean_c'),
      heatmap: aggregateObservations(data[0].data, 'monthly', 'rainfall_mm'),
    };
  }, [data, interval]);
  if (!view) return <section className="panel"><h2>Observed climate trends</h2><p className="quiet-state" role="status">
    {result.status === 'loading' ? 'Loading daily archive…' : 'Verified daily weather is unavailable for the chosen range.'}</p></section>;
  const { rainfall, temperature, heatmap } = view;
  const context = (measure, period, display, all = true) => ({
    product: 'observations', measure, period, display, start, end, source: archiveSource,
    commune_codes: all ? codes.split(',') : [data[0].code],
  });
  return <div className="analysis-stack">
    <section className="panel analysis-wide">
      <div className="monitor-section-heading"><div><p className="eyebrow">NASA POWER + CHIRPS</p><h2>Observed rainfall over time</h2></div>
        <div className="chart-actions">
          <label className="monitor-control">Rainfall interval<select value={interval} onChange={event => setInterval(event.target.value)}>
            <option value="annual">Annual totals</option><option value="monthly">Monthly totals</option></select></label>
          <button className="text-button align-end" type="button" onClick={() => selectChart(context('rainfall_mm', interval, 'series'))}>Ask GeoAI</button>
        </div>
      </div>
      <MonitorChart label={interval === 'annual' ? 'Annual precipitation trend' : 'Monthly precipitation trend'}
        option={seriesOption(rainfall.keys, rainfall.series, 'mm', { zoom: rainfall.keys.length > 18 })}>
        Totals use complete calendar intervals. An incomplete interval appears as a gap.
      </MonitorChart>
    </section>
    <div className="analysis-split">
      <section className="panel">
        <div className="monitor-section-heading"><h2>Seasonal temperature trend</h2>
          <button className="text-button" type="button" onClick={() => selectChart(context('temperature_mean_c', 'seasonal', 'series'))}>Ask GeoAI</button></div>
        <MonitorChart label="Seasonal temperature trend" option={seriesOption(temperature.keys, temperature.series, '°C',
          { zoom: temperature.keys.length > 18 })}>Daily mean temperatures averaged for DJF, MAM, JJA and SON. Boundary seasons may be partial.</MonitorChart>
      </section>
      <section className="panel">
        <div className="monitor-section-heading"><h2>Rainfall calendar</h2>
          <button className="text-button" type="button" onClick={() => selectChart(context('rainfall_mm', 'monthly', 'heatmap', false))}>Ask GeoAI</button></div>
        <p className="panel-note">{data[0].name} · complete monthly totals</p>
        <Heatmap data={heatmap} label="rainfall" unit="mm" />
      </section>
    </div>
  </div>;
}

function histogram(readings, digits) {
  const values = readings.filter(Number.isFinite);
  if (!values.length) return { labels: [], counts: [] };
  const low = Math.min(...values), high = Math.max(...values);
  if (low === high) return { labels: [format(low, digits)], counts: [values.length] };
  const groups = 12, width = (high - low) / groups;
  const counts = Array(groups).fill(0);
  for (const value of values) counts[Math.min(groups - 1, Math.floor((value - low) / width))] += 1;
  const labels = counts.map((_, i) => format(low + i * width, digits) + '–' + format(low + (i + 1) * width, digits));
  return { labels, counts };
}

export function WeatherDistributions({ rows, start, end, selectChart }) {
  const first = rows.find(row => row.source === archiveSource) ?? rows[0];
  if (!first) return null;
  return <div className="analysis-split">{[['rainfall_mm', 'Daily rainfall distribution', 'mm'], ['temperature_mean_c', 'Daily mean temperature distribution', '°C']]
    .map(([field, label, unit]) => {
      const { labels, counts } = histogram(first.data.map(row => row[field]), 2);
      if (!counts.length) return null;
      return <section className="panel" key={field}>
        <div className="monitor-section-heading"><h2>{label}</h2>
          <button className="text-button" type="button" onClick={() => selectChart({ product: 'observations', measure: field,
            commune_codes: [first.code], start, end, source: first.source, version: first.version, display: 'distribution', period: 'daily' })}>Ask GeoAI</button></div>
        <MonitorChart label={label} option={seriesOption(labels, [{ name: 'Days', type: 'bar', data: counts }], 'days', { rotate: 20 })}>
          {first.name} · {format(counts.reduce((sum, item) => sum + item, 0), 0)} observed days grouped by reading ({unit}).
        </MonitorChart>
      </section>;
    })}</div>;
}

export function AnomalyFrequency({ start, end, selectChart }) {
  const [period, setPeriod] = useState('months');
  const { data, status } = useApiQuery(endpoints.analytics.anomalyFrequency, { query: { start, end }, pollMs: 60_000 });
  if (!data?.communes.some(row => row.scored)) return <p className="quiet-state" role="status">{
    status === 'loading' ? 'Loading region-wide anomaly frequency…' : 'No verified regional anomaly counts in this interval.'}</p>;
  const periods = Object.entries(data[period]).sort(([a], [b]) => a.localeCompare(b));
  const rows = [...data.communes].sort((a, b) => b.flagged - a.flagged);
  const explain = measure => selectChart({ product: 'anomalies', measure, start, end, scope: 'regional', commune_codes: [] });
  return <div className="analysis-split">
    <section className="panel"><div className="monitor-section-heading"><h2>Anomaly frequency by commune</h2>
      <button className="text-button" type="button" onClick={() => explain('frequency_by_commune')}>Ask GeoAI</button></div>
      <MonitorChart label="Anomaly frequency by commune" option={seriesOption(rows.map(row => row.name), [
        { type: 'bar', name: 'Flagged days', data: rows.map(row => row.scored ? row.flagged : null) },
      ], 'days', { rotate: 23 })}>Regional comparison · {start} to {end} · all monitored communes.</MonitorChart>
    </section>
    <section className="panel">
      <div className="monitor-section-heading"><h2>Anomaly frequency over time</h2>
        <div className="chart-actions"><label className="monitor-control">Group by<select value={period} onChange={event => setPeriod(event.target.value)}>
          <option value="months">Month</option><option value="years">Year</option></select></label>
          <button className="text-button align-end" type="button" onClick={() => explain(period)}>Ask GeoAI</button></div></div>
      <MonitorChart label={period === 'months' ? 'Anomaly frequency by month' : 'Anomaly frequency by year'}
        option={seriesOption(periods.map(([key]) => key), [{ type: 'bar', name: 'Flagged commune-days',
          data: periods.map(([, item]) => number(item.flagged, 0)) }], 'commune-days', { zoom: periods.length > 18 })}>
        The same date can contribute one flagged score per commune. These counts describe statistical anomalies.
      </MonitorChart>
    </section>
  </div>;
}
