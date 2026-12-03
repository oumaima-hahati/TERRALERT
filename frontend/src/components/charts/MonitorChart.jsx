// TERRALERT horizontal rankings
import { lazy, Suspense } from 'react';

const EChartCanvas = lazy(() => import('./EChartCanvas'));

export function MonitorChart(props) {
  return <Suspense fallback={<div className="chart-skeleton" role="status" aria-label="Loading chart" />}>
    <EChartCanvas {...props} />
  </Suspense>;
}

export function seriesOption(categories, series, unit, { zoom = false, legend = series.length > 1, rotate = 0, threshold, horizontal = false } = {}) {
  return {
    xAxis: horizontal ? { type: 'value', name: unit } : { type: 'category', data: categories, axisLabel: { hideOverlap: true, rotate } },
    yAxis: horizontal ? { type: 'category', data: categories, inverse: true, axisLabel: { hideOverlap: false } } : { type: 'value', name: unit, scale: ['°C', 'km/h', 'score'].includes(unit) },
    legend: { show: legend, top: 0, type: 'scroll' },
    grid: { top: legend ? 44 : 24, bottom: zoom ? 69 : 47, ...(horizontal ? { left: 12, right: 40, containLabel: true } : {}) },
    tooltip: { valueFormatter: value => value == null || value === '-' ? 'Unavailable' : `${value} ${unit}` },
    dataZoom: zoom ? [{ type: 'inside', zoomOnMouseWheel: 'shift', moveOnMouseWheel: false, filterMode: 'none' },
      { type: 'slider', bottom: 10, height: 17, showDataShadow: false, filterMode: 'none' }] : [],
    series: series.map(({ type = 'line', ...item }, index) => ({ id: item.name, type, showSymbol: categories.length <= 12,
      smooth: false, connectNulls: false, barMaxWidth: 28,
      ...(index === 0 && Number.isFinite(threshold) ? { markLine: {
        symbol: 'none', data: [{ name: 'Model cutoff', yAxis: threshold }],
        label: { formatter: '{b}', position: 'insideEndTop' },
      } } : {}), ...item })),
  };
}
