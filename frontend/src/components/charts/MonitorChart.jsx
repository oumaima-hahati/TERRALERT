import { lazy, Suspense } from 'react';

const EChartCanvas = lazy(() => import('./EChartCanvas'));

export function MonitorChart(props) {
  return <Suspense fallback={<div className="chart-skeleton" role="status" aria-label="Loading chart" />}>
    <EChartCanvas {...props} />
  </Suspense>;
}

export function seriesOption(categories, series, unit, { zoom = false, legend = series.length > 1, rotate = 0 } = {}) {
  return {
    xAxis: { type: 'category', data: categories, axisLabel: { hideOverlap: true, rotate } },
    yAxis: { type: 'value', name: unit, scale: unit === '°C' || unit === 'km/h' },
    legend: { show: legend, top: 0, type: 'scroll' },
    grid: { top: legend ? 44 : 24, bottom: zoom ? 69 : 47 },
    tooltip: { valueFormatter: value => value == null || value === '-' ? 'Unavailable' : `${value} ${unit}` },
    dataZoom: zoom ? [{ type: 'inside', zoomOnMouseWheel: 'shift', moveOnMouseWheel: false, filterMode: 'none' },
      { type: 'slider', bottom: 10, height: 17, showDataShadow: false, filterMode: 'none' }] : [],
    series: series.map(({ type = 'line', ...item }) => ({ id: item.name, type, showSymbol: categories.length <= 12,
      smooth: false, connectNulls: false, barMaxWidth: 28, ...item })),
  };
}
