// TERRALERT refined charts
import { useEffect, useRef } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { rise } from '../motion/transitions';
import { init, use } from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

use([BarChart, HeatmapChart, LineChart, ScatterChart, AriaComponent, DataZoomComponent, GridComponent,
  LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

const palette = ['#357d66', '#776ca2', '#b57942', '#397e9b', '#ad647c'];

export default function EChartCanvas({ label, option, children }) {
  const node = useRef(null);
  const reduced = useReducedMotion();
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
        splitLine: { lineStyle: { color: line, opacity: .42 } }, axisTick: { show: false } };
      const colors = isDark ? ['#a2d1b1', '#bbb2df', '#e4b17a', '#89c4d9', '#dca0b7'] : palette;
      chart.current?.setOption({
        color: colors, textStyle: { color: ink, fontFamily: 'Geist, sans-serif' },
        backgroundColor: 'transparent',
        aria: { enabled: true },
        animationDuration: reduced ? 0 : 500,
        animationDurationUpdate: reduced ? 0 : 480,
        animationEasingUpdate: 'cubicOut',
        ...option,
        series: (option.series ?? []).map((entry, index) => {
          const color = entry.itemStyle?.color ?? colors[index % colors.length];
          if (entry.type === 'bar') return { ...entry, itemStyle: { borderRadius: option.yAxis?.type === 'category' ? [0, 5, 5, 0] : [5, 5, 0, 0], ...entry.itemStyle } };
          if (entry.type === 'line') return { ...entry, symbolSize: 5, lineStyle: { width: 2.5, ...entry.lineStyle },
            ...(option.series.length === 1 && !entry.stack && !entry.markLine && !entry.areaStyle && typeof color === 'string' && option.yAxis?.type === 'value' && !option.yAxis.scale ? { areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color }, { offset: 1, color: 'transparent' }] }, opacity: .12 } } : {}) };
          return entry;
        }),
        tooltip: { trigger: 'axis', backgroundColor: surface, borderColor: line,
          textStyle: { color: ink }, confine: true, renderMode: 'richText', transitionDuration: reduced ? 0 : .22, ...option.tooltip },
        grid: { left: 52, right: 18, top: 24, bottom: 48, ...option.grid },
        xAxis: { ...axes, ...option.xAxis, axisLabel: { color: ink, ...option.xAxis.axisLabel } },
        yAxis: { ...axes, ...option.yAxis, axisLabel: { color: ink, ...option.yAxis.axisLabel } },
        legend: { textStyle: { color: ink }, ...option.legend },
      }, { replaceMerge: ['series', 'visualMap', 'dataZoom'] });
    }
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [option, reduced]);

  return <m.figure variants={rise} initial={reduced ? false : "initial"} animate="enter" className="monitor-figure" aria-label={label}>
    <div className="echart" ref={node} role="img" aria-label={label} />
    {children && <figcaption>{children}</figcaption>}
  </m.figure>;
}
