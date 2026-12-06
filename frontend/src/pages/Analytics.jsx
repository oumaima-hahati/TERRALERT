import {useViewContext} from '../geoai/useViewContext';
import {t} from '../i18n/ui.mjs';
// TERRALERT simplified analytics
import { m } from 'motion/react';
import { rise, stage } from '../components/motion/transitions';
import { useEffect, useRef, useState } from 'react';
import { Download, Maximize2, Minimize2, RotateCcw, Sparkles, X } from 'lucide-react';
import { IconButton } from '../components/common/IconButton';
import { useMapState } from '../context/MapState';
import { endpoints, readClimateSeries, readRecords } from '../services/api';
import { CommunePicker, useFeed } from './Monitoring';
import { aggregateObservations, exportCsv, number } from './monitoring-utils';
import { ClimateDetails, AnomalyFrequency, WeatherDistributions } from './AnalysisDetails';
import { ScienceOperations } from './ScienceOperations';
import { AnalyticsChart, AnalyticsHeatmap, HazardCompanion, ObservationExtremes, analyticalSeries, displayValue, rankingOptions } from './AnalyticsVisuals';
import './analytics-workspace.css';
import { HcpComparison } from '../components/impact/ImpactPanel';

const modes = {
  climate: 'Climate averages', observations: 'Weather trends', indicators: 'Commune statistics', detections: 'Fire archive', anomalies: 'Weather anomalies',
};
const workspaces = {
  climate: ['Climate averages and trends', 'climate', 'Explore average weather conditions from 2001 to 2025 and compare them with past weather trends.'],
  history: ['Historical weather', 'observations', 'Explore daily observations and how rainfall and temperature are distributed.'],
  comparisons: ['Commune comparisons', 'indicators', 'Rank monitored communes or align observed time series for a shared period.'],
  anomalies: ['Weather anomalies', 'anomalies', 'Explore unusual combinations of weather readings detected by the Isolation Forest model, and how often they occur.'],
  hazards: ['Past hazard indicators', 'indicators', 'Explore flood-related terrain, historical fire weather and detections, and observed heat and cold indicators.'],
  operations: ['System and model monitoring', 'operations', 'Check automated monitoring updates, the approved model and its historical evaluation.'],
};
const initialWorkspace = () => {
  const query = new URLSearchParams(window.location.hash.split('?')[1]);
  const requested = query.get('workspace');
  return Object.hasOwn(workspaces, requested) ? requested : 'climate';
};
export const measures = {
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
    area: ['Area', 'km²'], elevation: ['Average altitude', 'm'], slope: ['Average terrain steepness', '°'],
    vegetation: ['Vegetation cover', '%'], urban: ['Urban land cover', '%'], tree: ['Tree cover', '%'],
    drainage: ['River network density', 'km/km²'], river_length: ['Total mapped river length', 'km'], distance: ['Mean river distance', 'm'], stream: ['Maximum stream order', 'order'],
    mfd_mean: ['Average upstream water collection area (MFD)', 'km²'], mfd_median: ['Median upstream water collection area (MFD)', 'km²'],
    mfd_p95: ['95th percentile of upstream water collection area (MFD)', 'km²'], mfd_p99: ['99th percentile of upstream water collection area (MFD)', 'km²'],
    mfd_max: ['Largest upstream water collection area (MFD)', 'km²'], mfd_coverage: ['Upstream area data coverage (MFD)', '%'],
    heatwave_events: ['Heatwave events', 'events'],
    heatwave_days: ['Heatwave days', 'days'], potential_person_days_2024: ['Potential heatwave exposure', 'person-days'],
    coldwave_events: ['Cold-wave events', 'events'], coldwave_days: ['Cold-wave days', 'days'],
    coldwave_pct: ['Cold-wave day share', '%'], fwi_mean: ['Average historical fire danger index (FWI)', 'index'],
    fwi_max: ['Highest historical fire danger index (FWI)', 'index'], high_days: ['Days with high or higher fire danger', 'days'],
    high_pct: ['Share of days with high or higher fire danger', '%'], extreme_days: ['Days with extreme fire danger', 'days'],
  },
  detections: { detections: ['Past heat sources detected by satellite', 'detections'] },
  anomalies: { score: ['Weather anomaly score', 'score'], flagged: ['Days flagged as unusual', 'days'] },
};
const hazardFilters = {
  flood: ['Flooding', /^(?:drainage$|river_length$|distance$|stream$|mfd_|elevation$|slope$|area$)/, 'drainage',
    'Explore how rivers and terrain influence flooding. See Forecasts for experimental flood assessments.'],
  fire: ['Forest and vegetation fires', /^(?:fwi_|high_|extreme_)/, 'fwi_mean',
    'Historical FWI describes the weather’s potential for vegetation fires. Satellite detections are thermal observations, and may have other causes.'],
  heat: ['Heatwaves', /^(?:heatwave_|potential_person_days)/, 'heatwave_days',
    'Historical heatwave events and days use the published temperature and duration rules. Potential exposure uses the reference population.'],
  cold: ['Cold waves', /^coldwave_/, 'coldwave_days',
    'Historical cold-wave events, days and day share use the published temperature and duration rules.'],
};
const hazardForMeasure = field => Object.entries(hazardFilters).find(([, [, pattern]]) => pattern.test(field ?? ''))?.[0] ?? 'heat';
const hazardMeasure = /^(?:heatwave|coldwave|potential_person_days|fwi_|high_|extreme_)/;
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
  if (mode === 'anomalies' && field === 'flagged') return rows.map(row => ({
    name: row.name,
    points: Object.entries(Object.groupBy(row.data, item => item.date.slice(0, period === 'annual' ? 4 : 7)))
      .map(([bucket, readings]) => [bucket, readings.filter(item => item.flagged).length]),
  }));
  if (mode === 'indicators') return rows.map(row => ({ name: row.name, points: [[row.name, Number.isFinite(row[field]) ? row[field] : null]] }));
  return rows.map(row => ({
    name: row.name + (row.source ? ` · ${row.source}${row.version === 'unspecified' ? '' : ' ' + row.version}` : ''),
    points: mode === 'observations' ? aggregateObservations(row.data, period, field) : row.data.map(item =>
      [mode === 'climate' ? period === 'seasonal' ? item.season : months[item.month - 1] : item.date, Number.isFinite(item[field]) ? item[field] : null],
    ),
  }));
}

function UnusualObservations({ rows }) {
  const results = rows.flatMap(row => row.data.filter(item => item.flagged).map(item => ({ ...item, name: row.name })))
    .sort((a, b) => a.score - b.score || a.date.localeCompare(b.date));
  if (!results.length) return <p className="muted">The model flagged no days in this selection.</p>;
  return <div className="anomaly-observations">
    <p className="panel-note">Weather on the most unusual days</p>
    <div className="monitor-table"><table>
      <thead><tr><th>{t("Commune")}</th><th>{t("Date")}</th><th>{t("Score")}</th><th>Min / max °C</th><th>Rainfall mm</th>
        <th>3-day rain mm</th><th>Humidity %</th><th>Wind m/s</th></tr></thead>
      <tbody>{results.slice(0, 12).map(row => <tr key={row.name + row.date}>
        <th scope="row">{row.name}</th><td>{row.date}</td><td>{number(row.score, 4)}</td>
        <td>{number(row.temperature_min_c, 1)} / {number(row.temperature_max_c, 1)}</td>
        <td>{number(row.precipitation_mm, 1)}</td><td>{number(row.rainfall_3d_mm, 1)}</td>
        <td>{number(row.humidity_mean_pct, 1)}</td><td>{number(row.wind_mean_ms, 1)}</td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}

function AnalyticsDisclosure({ label, children }) {
  const [open, setOpen] = useState(false);
  return <details className="analytics-disclosure" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t(label)}</summary>
    {open && children}
  </details>;
}

export function Analytics({ entries, code, onChange, openAssistant }) {
  const { state, setState } = useMapState();
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [mode, setMode] = useState(() => workspaces[initialWorkspace()][1]);
  const [measure, setMeasure] = useState(() => initialWorkspace() === 'hazards' ? 'heatwave_days' :
    Object.keys(measures[workspaces[initialWorkspace()][1]] ?? {})[0]);
  const [compare, setCompare] = useState([]);
  const [period, setPeriod] = useState('monthly');
  const [heatmap, setHeatmap] = useState(false);
  const [heatmapSeries, setHeatmapSeries] = useState('');
  const previous = useRef(null);
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');
  const [rangeError, setRangeError] = useState('');
  const [rankAll, setRankAll] = useState(true);
  const [hazard, setHazard] = useState('heat');
  const [logarithmic, setLogarithmic] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [assistantTarget, setAssistantTarget] = useState(null);
  const assistantButton = useRef(null);
  const requestedContext = useRef(null);
  useEffect(() => {
    const target = state.chartTarget;
    if (!target) return;
    const indicatorTab = /^(?:heatwave|coldwave|potential_person_days|fwi_|high_|extreme_)/.test(target.measure) ? 'hazards' : 'comparisons';
    const tab = target.workspace ?? { climate: 'climate', observations: 'history', indicators: indicatorTab, anomalies: 'anomalies', detections: 'hazards' }[target.product];
    setWorkspace(tab);
    setMode(target.product);
    setMeasure(target.measure);
    if (tab === 'hazards') setHazard(target.product === 'detections' ? 'fire' : hazardForMeasure(target.measure));
    setLogarithmic(false);
    setAssistantTarget(null);
    setPeriod(target.period ?? 'monthly');
    setRankAll(Boolean(target.regional));
    setCompare(target.compare ?? []);
    setHeatmap(false);
    setDraftStart('');
    setDraftEnd('');
    setState(current => ({ ...current, chartTarget: null }));
  }, [state.chartTarget, setState]);
  const start = state.dateRange.start || (mode === 'climate' || mode === 'detections' ? '2001-01-01' : mode === 'anomalies' ? '2024-01-01' : '2025-01-01');
  const end = state.dateRange.end || (mode === 'detections' ? '2026-08-18' : '2025-12-31');
  const selected = [code, ...compare.filter(item => item !== code)].filter(Boolean).slice(0, 5);
  const codes = selected.join(',');
  const regional = mode === 'indicators' && rankAll;
  const isOperations = mode === 'operations';
  const selectedName = entries.find(item => item.code === code)?.name;
  const chartContext = mode in modes && codes ? {
    product: mode, measure, commune_codes: regional ? [] : codes.split(','), scope: regional ? 'regional' : 'selected',
    period, start, end, display: heatmap ? 'heatmap' : 'series',
  } : null;
  useEffect(() => {
    const chart = mode in modes && codes ? {
      product: mode, measure, commune_codes: regional ? [] : codes.split(','), scope: regional ? 'regional' : 'selected',
      period, start, end, display: heatmap ? 'heatmap' : 'series',
    } : null;
    setAssistantTarget(null);
    setState(current => ({ ...current, chart }));
    return () => {
      const context = requestedContext.current;
      requestedContext.current = null;
      setState(current => current.chart === chart || (context && current.chart === context)
        ? { ...current, chart: null } : current);
    };
  }, [codes, end, heatmap, measure, mode, period, regional, setState, start]);
  const query = { communes: regional ? 'all' : codes };
  if (mode === 'climate') query.period = period;
  if (['observations', 'detections', 'anomalies'].includes(mode)) Object.assign(query, { start, end });
  const result = useFeed(endpoints.analytics[mode] ?? endpoints.analytics.climate, { enabled: Boolean(code) && !isOperations, query, read: mode === 'climate' ? readClimateSeries : readRecords,
    pollMs: mode === 'anomalies' ? 60_000 : 0 });
  const operations = useFeed(endpoints.scienceOperations, { enabled: isOperations, pollMs: 60_000 });
  const [label, unit] = measures[mode]?.[measure] ?? ['', ''];
  useEffect(() => {
    if (result.status === 'ready') previous.current = { mode, period, measure, data: result.data.data };
  }, [result.status, result.data, mode, period, measure]);
  const updating = result.status === 'loading' && previous.current?.mode === mode && previous.current?.measure === measure;
  const rows = (updating ? previous.current.data : result.data?.data) ?? [];
  const plottedPeriod = updating ? previous.current.period : period;
  const data = chartData(rows, mode, heatmap ? 'monthly' : plottedPeriod, measure);
  let peak=null;
  if(result.status==='ready'&&!updating)for(const row of data)for(const [period,value] of row.points)if(Number.isFinite(value)&&(!peak||value>peak.value))peak={name:row.name,period,value};
  let minimum=null, count=0, sum=0;
  if(result.status==='ready'&&!updating)for(const row of data)for(const [period,value] of row.points)if(Number.isFinite(value)){count++;sum+=value;if(!minimum||value<minimum.value)minimum={name:row.name,period,value};}
  useViewContext('chartSummary',{label,unit,peak,minimum,count,mean:count?sum/count:null,commune:regional?null:selectedName,code:regional?null:code,regional,product:mode,period:plottedPeriod,start,end,communes:selected.map(c=>entries.find(e=>e.code===c)?.name).filter(Boolean)});
  const dates = [...new Set(data.flatMap(item => item.points.map(([key]) => key)))].sort();
  const actualDates = mode === 'observations' ? rows.flatMap(row => row.data.map(item => item.date)).sort() : [];
  const rankedRows = mode === 'indicators' ? data.map(row => ({
    name: row.name, value: row.points[0][1], code: entries.find(entry => entry.name === row.name)?.code,
  })).filter(row => Number.isFinite(row.value)).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)) : [];
  const categories = mode === 'indicators' ? rankedRows.map(row => row.name) : mode === 'climate' ? plottedPeriod === 'seasonal' ? seasons : months
    : mode === 'observations' ? dateCategories(actualDates[0], actualDates.at(-1), heatmap ? 'monthly' : plottedPeriod) : dates;
  const byName = data.map(({ name, points }) => ({ name, values: new Map(points) }));
  const bars = mode === 'indicators';
  const series = bars ? [{ name: label, type: 'bar', data: categories.map(name => byName.find(item => item.name === name)?.values.get(name) ?? null) }]
    : byName.map(({ name, values }) => ({ name, type: mode === 'detections' || measure === 'flagged' || measure.includes('rainfall') || measure.includes('precipitation') ? 'bar' : 'line',
      data: categories.map(key => values.get(key) ?? null) }));
  const hasData = series.some(item => item.data.some(value => value !== null));
  const scoreValues = mode === 'anomalies' && measure === 'score' ? rows.flatMap(row => row.data.map(item => item.score)).filter(Number.isFinite) : [];
  const strongest = new Set((scoreValues.length ? rows : []).flatMap(row => (row.data ?? []).filter(item => item.flagged && Number.isFinite(item.score))
    .map(item => ({ key: row.name + item.date, score: item.score }))).sort((a, b) => a.score - b.score).slice(0, 12).map(item => item.key));
  const highlighted = scoreValues.length ? rows.map(row => ({
    name: row.name + ' · flagged', type: 'scatter', z: 6,
    itemStyle: { color: '#be4d59' },
    symbolSize: value => strongest.has(row.name + value[0]) ? 10 : 5,
    data: row.data.filter(item => item.flagged && Number.isFinite(item.score)).map(item => [item.date, item.score]),
  })) : [];
  const title = mode === 'climate' ? (plottedPeriod === 'seasonal' ? 'Seasonal ' : 'Monthly ') + label.toLowerCase() : label;
  const canLog = mode === 'indicators' && measure === 'population' && rankedRows.some(row => row.value > 0);
  const chartOptions = bars ? rankingOptions(rankedRows, {
    unit, field: measure, hazard: workspace === 'hazards' ? hazard : undefined, selected: selectedName, logarithmic: canLog && logarithmic,
  }) : analyticalSeries(categories, [...series, ...highlighted], unit, measure, {
    zoom: categories.length > 18, threshold: scoreValues.length ? result.data?.threshold : undefined,
    scoreBounds: scoreValues.length ? scoreValues.reduce(([min, max], value) => [Math.min(min, value), Math.max(max, value)], [Infinity, -Infinity]) : undefined,
  });
  const visibleMeasures = Object.entries(measures[mode] ?? {}).filter(([key]) => mode !== 'indicators' || key === measure ||
    (workspace === 'hazards' ? hazardFilters[hazard][1].test(key) : !hazardMeasure.test(key)));

  function chooseMode(next) {
    setMode(next);
    setExpanded(false);
    setLogarithmic(false);
    setPeriod(next === 'observations' ? 'daily' : 'monthly');
    setHeatmap(false);
    setMeasure(next === 'indicators' && workspace === 'hazards' ? hazardFilters[hazard][2] : Object.keys(measures[next] ?? {})[0]);
  }

  function chooseWorkspace(next) {
    setWorkspace(next);
    const product = workspaces[next][1];
    chooseMode(product);
    if (next === 'hazards') setMeasure(hazardFilters[hazard][2]);
    if (next === 'comparisons') setMeasure('population');
  }

  function selectContext(chart) {
    setAssistantTarget(chart);
    assistantButton.current?.focus();
  }

  function askAbout() {
    const context = assistantTarget ?? chartContext;
    requestedContext.current = context;
    setState(current => ({ ...current, chart: context }));
    openAssistant();
  }

  function resetFilters() {
    const defaultCode = entries.find(item => item.name === 'Médina')?.code ?? entries[0]?.code;
    if (defaultCode && defaultCode !== code) onChange(defaultCode);
    setCompare([]);
    setDraftStart('');
    setDraftEnd('');
    setRangeError('');
    setHeatmapSeries('');
    setRankAll(true);
    setState(current => ({ ...current, dateRange: { start: '', end: '' } }));
    chooseMode(workspaces[workspace][1]);
  }

  function chooseHazard(next) {
    setHazard(next);
    setMode('indicators');
    setMeasure(hazardFilters[next][2]);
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

  return <m.div variants={stage} className="analytics-view analytics-workspace" data-chart-action={state.chartActionToken}
    data-chart-pending={Boolean(state.chartTarget) || !['ready', 'empty'].includes((isOperations ? operations : result).status)}>
    <m.div variants={rise} className="monitor-tabs workspace-tabs" role="group" aria-label={t("Analytics workspaces")}>
      {Object.entries(workspaces).map(([key, [name]]) => <button type="button" key={key} aria-pressed={workspace === key}
        onClick={() => chooseWorkspace(key)}>{t(name)}</button>)}
    </m.div>
    <p className="workspace-description">{t(workspaces[workspace][2])}</p>
    {workspace === 'comparisons' && <HcpComparison/>}
    {isOperations ? <ScienceOperations result={operations} /> : <>
    {(workspace === 'comparisons' || workspace === 'hazards' && hazard === 'fire') && <div className="monitor-tabs sub-tabs" role="group" aria-label="Chart selection">
      {(workspace === 'comparisons' ? [['indicators', 'Indicator rankings'], ['observations', 'Compare weather time series']] :
        [['indicators', 'Hazard indicators'], ['detections', 'Fire archive']]).map(([product, name]) =>
        <button type="button" key={product} aria-pressed={mode === product} onClick={() => chooseMode(product)}>{t(name)}</button>)}
    </div>}
    <form className="analytics-filterbar" onSubmit={applyRange} aria-label={t("Analytics filters")}>
      {workspace === 'hazards' && <label className="monitor-control">{t("Hazard")}
        <select aria-label={t("Hazard")} value={hazard} onChange={event => chooseHazard(event.target.value)}>
          {Object.entries(hazardFilters).map(([key, [name]]) => <option value={key} key={key}>{t(name)}</option>)}
        </select>
      </label>}
      {mode === 'indicators' && <label className="monitor-control">{t("Communes to include")}<select aria-label={t("Communes to include")} value={rankAll ? 'all' : 'selected'}
        onChange={event => setRankAll(event.target.value === 'all')}>
        <option value="all">{t("All monitored communes")}</option><option value="selected">{t("Selected communes")}</option>
      </select></label>}
      <CommunePicker entries={entries} code={code} onChange={onChange} />
      {!regional && <label className="monitor-control">{t("Compare with")}
        <select aria-label={t("Compare with")} value="" disabled={selected.length >= 5} onChange={event => setCompare(current => [...current, event.target.value])}>
          <option value="" disabled>{t("Add a commune")}</option>
          {entries.filter(entry => !selected.includes(entry.code)).map(entry => <option key={entry.code} value={entry.code}>{entry.name}</option>)}
        </select>
      </label>}
      {<label className="monitor-control">{t("Measure")}
        <select aria-label={t("Measure")} value={measure} onChange={event => setMeasure(event.target.value)}>
          {visibleMeasures.map(([key, [name]]) => <option key={key} value={key}>{t(name)}</option>)}
        </select>
      </label>}
      {(mode === 'climate' || mode === 'observations' || mode === 'anomalies' && measure === 'flagged') && <label className="monitor-control">{t("Interval")}
        <select aria-label={t("Interval")} value={period} onChange={event => { setPeriod(event.target.value); setHeatmap(false); }}>
          {(mode === 'climate' ? ['monthly', 'seasonal'] : mode === 'anomalies' ? ['monthly', 'annual'] : ['daily', 'monthly', 'seasonal', 'annual']).map(value =>
            <option key={value} value={value}>{t(value[0].toUpperCase() + value.slice(1))}</option>)}
        </select>
      </label>}
      {(['climate', 'observations', 'detections', 'anomalies'].includes(mode)) && <>
        <label className="monitor-control">{t("From")}<input type="date" value={draftStart || start} onChange={event => setDraftStart(event.target.value)} required /></label>
        <label className="monitor-control">{t("To")}<input type="date" value={draftEnd || end} onChange={event => setDraftEnd(event.target.value)} required /></label>
        <button type="submit" className="text-button">{t("Apply dates")}</button>
      </>}
      <button type="button" className="text-button analytics-reset" onClick={resetFilters}><RotateCcw size={15} aria-hidden="true" /> {t("Reset filters")}</button>
      {rangeError && <p role="alert" className="analytics-range-error">{t(rangeError)}</p>}
    </form>
    {!regional && selected.length > 1 && <div className="comparison-chips" aria-label="Selected comparisons">
      {selected.slice(1).map(key => <button className="text-button" key={key} type="button" onClick={() => setCompare(current => current.filter(item => item !== key))}>
        {entries.find(row => row.code === key)?.name}<X size={14} aria-hidden="true" />
      </button>)}
    </div>}
    {workspace === 'hazards' && <p className="panel-note analytics-hazard-note">{t(hazardFilters[hazard][3])}
      {hazard === 'flood' && <> <a className="inline-link" href="#/forecasts">Open forecast screening</a></>}</p>}
    <m.section variants={rise} className="monitor-card analytics-chart" data-expanded={expanded} data-ranked={bars}>
      <div className="monitor-section-heading">
        <div><h2>{t(title)}</h2>
          {mode === 'climate' && <p className="muted">{t("Average weather for 2001–2025. The selected dates apply only to the rainfall trends below.")}</p>}
          {mode === 'anomalies' && result.data?.model_version && <p className="muted">
            Statistical anomalies · Isolation Forest {result.data.model_version}. Lower scores are more unusual. A flag identifies an unusual combination of weather readings, and cannot establish a natural disaster.
          </p>}
          {mode === 'indicators' && (/^(?:mfd|fwi|high_|extreme_)/).test(measure) && <span className="data-badge provisional">{t("Preliminary results")}</span>}
          {mode === 'observations' && <p className="panel-note">Historical observations · {start} to {end}</p>}
          {mode === 'detections' && <p className="panel-note">Past heat sources detected by satellite · {start} to {end}</p>}
          {mode === 'indicators' && <p className="panel-note">{regional ? 'All monitored communes' : 'Selected communes'} · ranked by available values
            {selectedName && ' · Focus: ' + selectedName}{measure === 'population' && ' · Top three highlighted'}</p>}
        </div>
        <div className="chart-actions">
          {canLog && <label className="analytics-log"><input type="checkbox" checked={logarithmic}
            onChange={event => setLogarithmic(event.target.checked)} /> {t("Log scale")}</label>}
          <button type="button" className="text-button" aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>
            {expanded ? <><Minimize2 size={15} aria-hidden="true" /> {t("Reduce chart")}</> : <><Maximize2 size={15} aria-hidden="true" /> {t("Expand chart")}</>}
          </button>
          {mode === 'observations' && selected.length === 1 &&
            <button type="button" className="text-button" aria-pressed={heatmap} onClick={() => setHeatmap(current => !current)}>{t("Heatmap")}</button>}
          <IconButton icon={Download} label="Export chart data" disabled={!hasData || updating} onClick={() =>
            exportCsv('terralert-' + measure, ['series', 'period', 'value', 'unit'],
              data.flatMap(item => item.points.map(([key, value]) => [item.name, key, value, unit])))} />
        </div>
      </div>
      {updating && <p className="muted freshness" role="status">{t("Updating chart…")}</p>}
      {result.status === 'loading' && !updating ? <div className="chart-skeleton" role="status" aria-label="Loading chart" /> :
        result.status === 'error' ? <div className="analytics-error" role="status">
          <strong>Could not load {mode === 'observations' ? 'daily observations' : 'analytics'}.</strong>
          <p>{result.error.message}</p>
          <button className="text-button" type="button" onClick={result.retry}>{t("Retry")}</button>
        </div> :
        !hasData ? <p className="monitor-empty">{mode === 'anomalies' && result.data?.status === 'missing'
          ? 'Approved anomaly results are unavailable.' : 'No records with values for this selection.'}</p> :
        heatmap ? <>
          {data.length > 1 && <label className="monitor-control">{t("Heatmap series")}
            <select value={data.some(item => item.name === heatmapSeries) ? heatmapSeries : data[0].name}
              onChange={event => setHeatmapSeries(event.target.value)}>
              {data.map(item => <option key={item.name}>{item.name}</option>)}
            </select>
          </label>}
          <AnalyticsHeatmap data={(data.find(item => item.name === heatmapSeries) ?? data[0]).points} label={t(label)} unit={unit}
            commune={(data.find(item => item.name === heatmapSeries) ?? data[0]).name} />
        </> :
        <AnalyticsChart label={t(title)} option={chartOptions}>
          {mode === 'anomalies' && measure === 'score' ? Number.isFinite(result.data?.threshold)
              ? 'The shaded region is below the published cutoff (' + result.data.threshold.toFixed(6) + '). Larger red points mark the lowest flagged scores.'
              : 'The published cutoff is unavailable. Red points show observations flagged in the data.' :
            mode === 'anomalies' ? 'Number of weather observations flagged as unusual in the selected periods.' :
            canLog && logarithmic ? 'The logarithmic axis displays positive values. Exact counts remain in the ranking table.' :
            mode === 'detections' ? 'Archive detections by acquisition date.' : mode === 'observations' && measure === 'rainfall_mm' &&
            period !== 'daily' ? 'Rainfall totals require a complete period.' : null}
        </AnalyticsChart>}
      {mode === 'observations' && hasData && !updating && <ObservationExtremes rows={rows} code={code} measure={measure} label={t(label)} unit={unit} />}
      {bars && hasData && <details className="analytics-data-details"><summary>{t("View exact rankings")}</summary>
        <div className="monitor-table"><table><thead><tr><th>{t("Rank")}</th><th>{t("Commune")}</th><th>{t(label)}</th></tr></thead>
          <tbody>{rankedRows.map((row, index) => <tr key={row.name} data-selected={row.code === code}>
            <td>{index + 1}</td><th scope="row">{row.code ? <button className="text-link" type="button"
              aria-pressed={row.code === code} onClick={() => onChange(row.code)}>{row.name}</button> : row.name}</th>
            <td>{displayValue(row.value, unit)}</td>
          </tr>)}</tbody>
        </table></div>
      </details>}
      {mode === 'anomalies' && hasData && <details className="advanced-analysis"><summary>Detected anomalies and their weather readings</summary><UnusualObservations rows={rows} /></details>}
    </m.section>
    <div className="analytics-assistant">
      <div><strong>{t("Explore with GeoAI")}</strong><p className="panel-note">{assistantTarget ?
        'Context: ' + (measures[assistantTarget.product]?.[assistantTarget.measure]?.[0] ?? String(assistantTarget.measure).replaceAll('_', ' ')) :
        'Ask about the current chart, selected communes, or date range.'}</p></div>
      {assistantTarget && <button type="button" className="text-button" onClick={() => setAssistantTarget(null)}>{t("Use main chart")}</button>}
      <button type="button" className="text-button" ref={assistantButton} disabled={!chartContext}
        onClick={askAbout}><Sparkles size={16} aria-hidden="true" /> {t("Ask GeoAI")}</button>
    </div>
    {workspace === 'hazards' && mode === 'indicators' && <HazardCompanion hazard={hazard} rows={rows} selected={selectedName} />}
    {mode === 'climate' && <AnalyticsDisclosure label="Rainfall over time"><ClimateDetails codes={codes} start={start} end={end} selectChart={selectContext} /></AnalyticsDisclosure>}
    {mode === 'observations' && !updating && <AnalyticsDisclosure label="Weather distributions"><WeatherDistributions rows={rows} start={start} end={end} selectChart={selectContext} /></AnalyticsDisclosure>}
    {mode === 'anomalies' && <AnalyticsDisclosure label="How often weather anomalies occur across communes"><AnomalyFrequency start={start} end={end}
      selectChart={selectContext} selected={selectedName} /></AnalyticsDisclosure>}
    </>}
  </m.div>;
}
