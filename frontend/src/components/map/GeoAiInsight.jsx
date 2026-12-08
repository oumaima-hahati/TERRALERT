// Pure local visualization. No AI or network calls.
export function GeoAiInsight({ visual }) {
  if (!visual || !['kpi', 'comparison'].includes(visual.type) || !Array.isArray(visual.items)) return null;
  const items = visual.items;
  if (!items.length || items.length > 5 || !items.every(i => typeof i.label === 'string' && Number.isFinite(i.value) && i.value >= 0 && ['mm', 'people', '°', '/100'].includes(i.unit))) return null;
  if (visual.type === 'comparison' && (items.length < 2 || !items.every(i => i.unit === items[0].unit))) return null;
  const fmt = n => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  const max = items[0].unit === "/100" ? 100 : Math.max(1, ...items.map(i => i.value));
  const diff = items.length === 2 ? items[1].value - items[0].value : null;
  const signed = n => (n > 0 ? '+' : '') + fmt(n);
  return <section className="geoai-insight" aria-label={visual.title}>
    <header><strong>{visual.title}</strong>{visual.period && <small>{visual.period}</small>}</header>
    <div className={'geoai-insight-grid' + (items.length === 1 ? ' single' : '')}>
      {items.map(i => <div key={i.label} className="geoai-insight-stat"><small>{i.label}</small><strong>{fmt(i.value)} <span>{i.unit}</span></strong></div>)}
    </div>
    {visual.type === 'comparison' && <div className="geoai-insight-bars" aria-label="Comparison chart, zero baseline">
      {items.map(i => <div key={i.label}><div className="geoai-insight-label"><span>{i.label}</span><span>{fmt(i.value)} {i.unit}</span></div><div className="geoai-insight-track"><div style={{width: `${100*i.value/max}%`}} /></div></div>)}
    </div>}
    {diff !== null && <div className="geoai-insight-delta"><small>{items[1].label} vs {items[0].label}</small><strong>{signed(diff)} {items[0].unit}</strong>{items[0].value > 0 && <span>{signed(100*diff/items[0].value)}%</span>}</div>}
    {visual.note && <small>{visual.note}</small>}
    <small className="geoai-insight-source">{visual.source}</small>
  </section>;
}
