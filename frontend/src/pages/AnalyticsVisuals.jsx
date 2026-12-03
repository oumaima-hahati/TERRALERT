import { lazy, Suspense } from 'react';
import { seriesOption } from '../components/charts/MonitorChart';

const ChartCanvas = lazy(() => import('./AnalyticsChartCanvas'));

export function AnalyticsChart(props) {
  return <Suspense fallback={<div className="chart-skeleton" role="status" aria-label="Loading chart" />}>
    <ChartCanvas {...props} />
  </Suspense>;
}

const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const exact = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 });
const compareColors = ['#8b65ca', '#238775', '#c265a2', '#637b9c'];

export function displayValue(value, unit = '') {
  return Number.isFinite(value) ? [exact.format(value), unit].filter(Boolean).join(' ') : 'Unavailable';
}

export function variableColor(field, hazard) {
  if (hazard === 'cold' || /^(coldwave|temperature_min)/.test(field)) return '#357ecb';
  if (hazard === 'heat' || /^(heatwave|potential_person)|temperature/.test(field)) return '#cf693c';
  if (hazard === 'fire' || /^(fwi|high_|extreme_|detections)/.test(field)) return '#cf7441';
  if (/rain|precipitation|drainage|river|mfd/.test(field)) return '#438cc6';
  if (/humidity/.test(field)) return '#298f8c';
  if (/wind/.test(field)) return '#7169be';
  if (/score|flagged/.test(field)) return '#8167bb';
  if (/population|density/.test(field)) return '#7169be';
  if (/vegetation|tree/.test(field)) return '#4f9268';
  return '#527f9c';
}

export function analyticalSeries(categories, series, unit, field, options = {}) {
  const { threshold, scoreBounds, ...settings } = options;
  const color = variableColor(field);
  const spec = seriesOption(categories, series, unit, settings);
  spec.color = [color, ...compareColors];
  if (spec.series.length === 1 && spec.series[0].type === 'line') {
    spec.series[0].areaStyle = { color, opacity: .08 };
  }
  spec.xAxis.axisLabel.hideOverlap = true;
  spec.grid = { ...spec.grid, left: 58, right: 24 };
  spec.tooltip = {
    ...spec.tooltip,
    formatter: payload => {
      const items = Array.isArray(payload) ? payload : [payload];
      return [items[0]?.axisValueLabel ?? items[0]?.name ?? '', ...items.map(item => {
        const value = Array.isArray(item.value) ? item.value.at(-1) : item.value;
        return item.seriesName + ' · ' + displayValue(value, unit);
      })].filter(Boolean).join('\n');
    },
  };
  if (Number.isFinite(threshold) && scoreBounds) {
    const minimum = Math.min(scoreBounds[0], threshold);
    const maximum = Math.max(scoreBounds[1], threshold);
    const padding = Math.max((maximum - minimum) * .08, .002);
    const axisMin = Math.floor((minimum - padding) * 20) / 20;
    const axisMax = Math.ceil((maximum + padding) * 20) / 20;
    Object.assign(spec.yAxis, { min: axisMin, max: axisMax, scale: true,
      axisLabel: { formatter: value => Number(value).toFixed(2) } });
    const main = spec.series[0];
    main.markLine = { silent: true, symbol: 'none',
      lineStyle: { color: '#b34d55', type: 'dashed', width: 2 },
      label: { formatter: 'Threshold ' + threshold.toFixed(6), position: 'insideEndTop' },
      data: [{ yAxis: threshold }] };
    main.markArea = { silent: true, itemStyle: { color: 'rgba(195, 66, 82, .13)' },
      data: [[{ yAxis: axisMin }, { yAxis: threshold }]] };
  }
  return spec;
}

export function rankingOptions(rows, { unit, field, hazard, selected, logarithmic = false }) {
  const population = field === 'population';
  const color = variableColor(field, hazard);
  const option = seriesOption(rows.map(row => row.name), [{
    name: 'Ranked values', type: 'bar', barMaxWidth: 21,
    data: rows.map((row, index) => ({
      value: logarithmic && row.value <= 0 ? null : row.value,
      itemStyle: { color: row.name === selected ? color : population && index < 3 ? '#9b89d1' : '#8493a4',
        opacity: row.name === selected ? 1 : population && index < 3 ? .86 : .48 },
    })),
    label: { show: true, position: 'right', distance: 5,
      formatter: item => Number.isFinite(item.value) ? displayValue(item.value, unit) : '' },
  }], unit, { horizontal: true });
  option.grid = { ...option.grid, left: 4, right: 116, containLabel: true, bottom: 34 };
  option.yAxis.axisLabel = { hideOverlap: false, width: 132, overflow: 'truncate' };
  option.xAxis.name = logarithmic ? unit + ' · log scale' : unit;
  option.xAxis.nameLocation = 'middle';
  option.xAxis.nameGap = 23;
  if (logarithmic) Object.assign(option.xAxis, { type: 'log', min: 1, logBase: 10 });
  option.tooltip = { trigger: 'item',
    formatter: item => item.name + '\nRank ' + (item.dataIndex + 1) + ' · ' + displayValue(rows[item.dataIndex]?.value, unit) };
  return option;
}

export function AnalyticsHeatmap({ data, label, unit, commune }) {
  const years = [...new Set(data.map(([date]) => date.slice(0, 4)))].sort();
  const values = data.flatMap(([date, value]) => {
    const month = Number(date.slice(5));
    return Number.isFinite(value) && month >= 1 && month <= 12 ? [[month - 1, years.indexOf(date.slice(0, 4)), value]] : [];
  });
  if (!values.length) return <p className="monitor-empty">No complete monthly values are available for this selection.</p>;
  const low = Math.min(...values.map(item => item[2]));
  const high = Math.max(...values.map(item => item[2]));
  const ramp = /temperature/i.test(label) ? ['#fbecd9', '#e8a66d', '#be5f34', '#78262b'] :
    /humidity/i.test(label) ? ['#dcf2eb', '#87cdbd', '#31968d', '#22505c'] :
    /wind/i.test(label) ? ['#eee9f9', '#b5a6dc', '#7662b5', '#493078'] :
    ['#dfeef8', '#83bfe3', '#387caf', '#193f78'];
  return <div className="analytics-rain-calendar" style={{ '--calendar-height': Math.max(270, years.length * 18 + 86) + 'px' }}>
    <AnalyticsChart label={'Historical ' + label.toLowerCase() + ' heatmap'} option={{
      xAxis: { type: 'category', data: names, axisLabel: { hideOverlap: true } },
      yAxis: { type: 'category', data: years, inverse: true, axisLabel: { interval: 0 } },
      grid: { top: 12, bottom: 98, left: 51, right: 12 },
      visualMap: { min: low, max: high === low ? low + 1 : high, dimension: 2, orient: 'horizontal',
        left: 'center', bottom: 5, calculable: true, inRange: { color: ramp },
        text: [unit, ''] },
      tooltip: { trigger: 'item', formatter: item => [commune, names[item.value[0]] + ' ' + years[item.value[1]],
        displayValue(item.value[2], unit)].filter(Boolean).join('\n') },
      series: [{ type: 'heatmap', emphasis: { itemStyle: { borderColor: '#82aac2', borderWidth: 2 } }, data: values }],
    }}>
      {commune && commune + ' · '}Unavailable monthly values appear as blank cells.
    </AnalyticsChart>
  </div>;
}

export function ObservationExtremes({ rows, code, measure, label, unit }) {
  const row = rows.find(item => item.code === code) ?? rows[0];
  const values = (row?.data ?? []).filter(item => Number.isFinite(item[measure]));
  if (!values.length) return null;
  const [low, high] = values.reduce(([min, max], item) => [
    item[measure] < min[measure] ? item : min, item[measure] > max[measure] ? item : max,
  ], [values[0], values[0]]);
  return <dl className="analytics-extremes" aria-label={label + ' extremes in daily observations'}>
    <div><dt>Lowest daily observation · {row.name}</dt><dd>{displayValue(low[measure], unit)} <time dateTime={low.date}>{low.date}</time></dd></div>
    <div><dt>Highest daily observation · {row.name}</dt><dd>{displayValue(high[measure], unit)} <time dateTime={high.date}>{high.date}</time></dd></div>
  </dl>;
}

const relationships = {
  flood: ['Drainage and river proximity', 'drainage', 'River network density', 'km/km²', 'distance', 'Average distance to rivers', 'm',
    'Each point is one commune. These are physical indicators, with separate units.'],
  heat: ['Historical heatwave days and potential exposure', 'heatwave_days', 'Heatwave days', 'days',
    'potential_person_days_2024', 'Potential exposure', 'person-days',
    'Exposure uses the 2024 reference population and published historical heatwave days.'],
  cold: ['Cold-wave duration and frequency', 'coldwave_events', 'Cold-wave events', 'events', 'coldwave_days', 'Cold-wave days', 'days',
    'Each point shows the published historical event count and day count for one commune.'],
  fire: ['Mean and maximum historical fire weather', 'fwi_mean', 'Mean FWI', 'index', 'fwi_max', 'Maximum FWI', 'index',
    'FWI describes weather conditions favorable to vegetation fires.'],
};

export function HazardCompanion({ hazard, rows, selected }) {
  const [title, xKey, xLabel, xUnit, yKey, yLabel, yUnit, note] = relationships[hazard];
  const readings = rows.filter(row => Number.isFinite(row[xKey]) && Number.isFinite(row[yKey]));
  if (!readings.length) return null;
  const xAxis = { type: 'value', name: xLabel, nameLocation: 'middle', nameGap: 29, axisLabel: { hideOverlap: true } };
  const yAxis = { type: 'value', name: yLabel, axisLabel: { hideOverlap: true } };
  return <section className="analytics-companion" aria-labelledby="analytics-companion-title">
    <h3 id="analytics-companion-title">{title}</h3>
    <AnalyticsChart label={title} option={{
      xAxis, yAxis, grid: { left: 65, right: 25, top: 32, bottom: 55 },
      series: [{ type: 'scatter', name: title, data: readings.map(row => ({
        name: row.name, value: [row[xKey], row[yKey]], symbolSize: row.name === selected ? 14 : 8,
        itemStyle: { color: row.name === selected ? variableColor(yKey, hazard) : '#748fa5',
          opacity: row.name === selected ? 1 : .62 },
      })) }],
      tooltip: { trigger: 'item', formatter: item => [item.name, xLabel + ' · ' + displayValue(item.value[0], xUnit),
        yLabel + ' · ' + displayValue(item.value[1], yUnit)].join('\n') },
    }}>{note}</AnalyticsChart>
  </section>;
}
