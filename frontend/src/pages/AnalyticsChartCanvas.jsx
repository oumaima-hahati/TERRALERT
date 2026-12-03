import { useEffect, useState } from 'react';
import { use } from 'echarts/core';
import { MarkAreaComponent } from 'echarts/components';
import EChartCanvas from '../components/charts/EChartCanvas';

use([MarkAreaComponent]);

export default function AnalyticsChartCanvas({ option, ...props }) {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  useEffect(() => {
    const root = document.documentElement;
    const syncTheme = () => setTheme(root.dataset.theme);
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    syncTheme();
    return () => observer.disconnect();
  }, []);
  const color = theme === 'dark' ? '#e3f0f2' : '#203942';
  const series = (option.series ?? []).map(item => item.label?.show ?
    { ...item, label: { ...item.label, color, opacity: 1, textBorderWidth: 0 } } : item);
  return <EChartCanvas {...props} option={{ ...option, series }} />;
}
