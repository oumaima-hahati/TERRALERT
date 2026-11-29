import { useEffect, useRef } from 'react';
import { init, use } from 'echarts/core';
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts';
import { AriaComponent, DataZoomComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

use([BarChart, HeatmapChart, LineChart, AriaComponent, DataZoomComponent, GridComponent,
  LegendComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

const palette = ['#288c71', '#7e70c8', '#bf7436', '#387eb9', '#bd5f83'];

export default function EChartCanvas({ label, option, children }) {
  const node = useRef(null);
  const chart = useRef(null);

  useEffect(() => {
    const target = node.current;
    const instance = init(target, undefined, { renderer: 'canvas' });
    chart.current = instance;
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(target);
    return () => { resize.disconnect(); instance.dispose(); chart.current = null; };
  }, []);

  useEffect(() => {
    function update() {
      const style = getComputedStyle(document.documentElement);
      const ink = style.getPropertyValue('--color-muted').trim();
      const line = style.getPropertyValue('--color-line').trim();
      const surface = style.getPropertyValue('--color-surface').trim();
      const isDark = document.documentElement.dataset.theme === 'dark';
      const axes = { axisLine: { lineStyle: { color: line } }, axisLabel: { color: ink },
        splitLine: { lineStyle: { color: line } } };
      const colors = isDark ? ['#70cfad', '#bca8ff', '#efa464', '#79b9eb', '#f491b0'] : palette;
      chart.current?.setOption({
        color: colors, textStyle: { color: ink, fontFamily: 'Geist, sans-serif' },
        backgroundColor: 'transparent',
        aria: { enabled: true },
        animationDuration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 270,
        ...option,
        tooltip: { trigger: 'axis', backgroundColor: surface, borderColor: line,
          textStyle: { color: ink }, confine: true, renderMode: 'richText', ...option.tooltip },
        grid: { left: 52, right: 18, top: 24, bottom: 48, ...option.grid },
        xAxis: { ...axes, ...option.xAxis, axisLabel: { color: ink, ...option.xAxis.axisLabel } },
        yAxis: { ...axes, ...option.yAxis, axisLabel: { color: ink, ...option.yAxis.axisLabel } },
        legend: { textStyle: { color: ink }, ...option.legend },
      }, { notMerge: true });
    }
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [option]);

  return <figure className="monitor-figure" aria-label={label}>
    <div className="echart" ref={node} role="img" aria-label={label} />
    {children && <figcaption>{children}</figcaption>}
  </figure>;
}
