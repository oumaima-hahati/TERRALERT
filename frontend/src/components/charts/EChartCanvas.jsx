import { useEffect, useRef } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { rise } from '../motion/transitions';
import { init, use } from 'echarts/core';
import { BarChart, HeatmapChart, LineChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

use([BarChart, HeatmapChart, LineChart, ScatterChart, AriaComponent, DataZoomComponent, GridComponent,
  LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent, CanvasRenderer]);

const palette = ['#288c71', '#7e70c8', '#bf7436', '#387eb9', '#bd5f83'];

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
        splitLine: { lineStyle: { color: line } } };
      const colors = isDark ? ['#70cfad', '#bca8ff', '#efa464', '#79b9eb', '#f491b0'] : palette;
      chart.current?.setOption({
        color: colors, textStyle: { color: ink, fontFamily: 'Geist, sans-serif' },
        backgroundColor: 'transparent',
        aria: { enabled: true },
        animationDuration: reduced ? 0 : 390,
        animationDurationUpdate: reduced ? 0 : 480,
        animationEasingUpdate: 'cubicOut',
        ...option,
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
