import { useState } from 'react';
import { ChevronDown, ExternalLink, Info, X } from 'lucide-react';
import { useMapState } from '../../context/MapState';
import { layerById, layerGroups, mapLayers } from '../../data/mapLayers';
import { IconButton } from '../common/IconButton';
import { LayerStatus } from '../common/LayerStatus';
import { formatValue, numericValue } from './popups';

export function metricRange(layer, dataset) {
  const values = dataset?.features?.flatMap(feature => {
    const value = numericValue(feature.properties?.[layer.field]);
    return value === null ? [] : [value];
  }) ?? [];
  return values.length ? {
    min: Math.min(...values), max: Math.max(...values),
    categories: layer.discrete ? [...new Set(values)].sort((a, b) => a - b) : null,
  } : null;
}

export function metricOpacity(value, range) {
  const fraction = range && range.min !== range.max ? (value - range.min) / (range.max - range.min) : 0.5;
  return 0.24 + 0.7 * fraction;
}

function displayState(layer, result) {
  if (!layer.dataset) return layer.status === 'Unavailable' ? 'Unavailable' : layer.status + ' · Unpublished';
  if (result.status === 'ready') {
    const unit = layer.id === 'rivers' ? 'reaches' : layer.id === 'communes' ? 'features' : null;
    return unit ? layer.status + ' · ' + result.data.features.length + ' ' + unit : layer.status;
  }
  return { loading: 'Loading', error: 'Unavailable', empty: 'No records' }[result.status];
}

function LayerRow({ layer, result, checked, selected, onToggle, onSelect }) {
  return (
    <div className={'layer-row' + (checked ? ' layer-on' : '')}>
      {layer.dataset && (
        <input type="checkbox" checked={checked} aria-label={'Show ' + layer.label} onChange={onToggle} />
      )}
      <button type="button" aria-expanded={selected} onClick={onSelect}>
        <span>{layer.label}</span>
        <small className={'layer-state ' + layer.status.toLowerCase()}>{displayState(layer, result)}</small>
      </button>
    </div>
  );
}

export function LayerManager({ datasets, open, onClose }) {
  const { state, setState } = useMapState();
  const [catalog, setCatalog] = useState(false);
  const [detailId, setDetailId] = useState('rivers');
  const selected = layerById[detailId];
  const result = datasets[selected.dataset];
  const groups = catalog ? layerGroups : layerGroups
    .map(group => ({ ...group, layers: group.layers.filter(layer => state.layers[layer.id]) }))
    .filter(group => group.layers.length);

  function toggleLayer(layer) {
    setDetailId(layer.id);
    setState(current => {
      const enabled = !current.layers[layer.id];
      const layers = { ...current.layers, [layer.id]: enabled };
      // Display one commune indicator fill at a time so colors and legends remain interpretable.
      if (enabled && layer.field) {
        for (const other of mapLayers) {
          if (other.field && other.id !== layer.id) delete layers[other.id];
        }
      }
      return { ...current, layers };
    });
  }

  function adjustOpacity(event) {
    const opacity = Number(event.target.value);
    setState(current => ({ ...current, opacity: { ...current.opacity, [detailId]: opacity } }));
  }

  return (
    <aside className="map-panel layer-manager" id="layer-manager" aria-labelledby="layer-heading"
      data-open={String(open)} inert={!open}>
      <div className="panel-heading">
        <h2 id="layer-heading">Layers</h2>
        <IconButton icon={X} label="Close layers" onClick={onClose} />
      </div>
      <div className="segmented" aria-label="Layer list">
        <button type="button" aria-pressed={!catalog} onClick={() => setCatalog(false)}>Active layers</button>
        <button type="button" aria-pressed={catalog} onClick={() => setCatalog(true)}>Catalog</button>
      </div>
      <div className="layer-list">
        {groups.length === 0 && <p className="muted">No active layers. Open the catalog to add one.</p>}
        {catalog && <p className="muted catalog-note">Choose one commune indicator fill at a time.</p>}
        {groups.map(group => (
          <details className="layer-group" key={group.label} open>
            <summary>{group.label}<ChevronDown size={14} aria-hidden="true" /></summary>
            {group.layers.map(layer => (
              <LayerRow key={layer.id} layer={layer} result={datasets[layer.dataset]} checked={Boolean(state.layers[layer.id])}
                selected={detailId === layer.id} onToggle={() => toggleLayer(layer)} onSelect={() => setDetailId(layer.id)} />
            ))}
          </details>
        ))}
      </div>
      <section className="layer-detail" aria-labelledby="layer-detail-heading">
        {state.layers[detailId] && selected.dataset && (
          <label className="opacity-control">
            <span>Layer opacity <output>{state.opacity[detailId] ?? 100}%</output></span>
            <input type="range" min="0" max="100" value={state.opacity[detailId] ?? 100}
              aria-label={'Opacity for ' + selected.label} onChange={adjustOpacity} />
          </label>
        )}
        <div className="layer-source">
          <h3 id="layer-detail-heading"><Info size={14} aria-hidden="true" /> Layer source</h3>
          <p className="source-title">{selected.source}</p>
          <p className="muted">{selected.detail}</p>
          {selected.href && <a className="source-link" href={selected.href}>Source details <ExternalLink size={13} aria-hidden="true" /></a>}
          {result && <LayerStatus label={selected.label.toLowerCase()} result={result} onRetry={result.retry} />}
        </div>
      </section>
    </aside>
  );
}

export function MapLegend({ activeLayers, datasets }) {
  const metric = activeLayers.find(layer => layer.field);
  const range = metric && metricRange(metric, datasets[metric.dataset]?.data);
  if (!activeLayers.length) return null;

  return (
    <aside className="map-legend" aria-label="Map legend">
      <h2>Legend</h2>
      {activeLayers.some(layer => layer.id === 'communes') &&
        <p><i className="legend-line boundary" aria-hidden="true" />Commune boundaries</p>}
      {activeLayers.some(layer => layer.id === 'rivers') &&
        <p><i className="legend-line drainage" aria-hidden="true" />MERIT drainage</p>}
      {metric && (
        <div className="metric-legend">
          <p>{metric.label}</p>
          {range ? (
            <>
              {range.categories ? (
                <div className="legend-categories" aria-label="Strahler orders present">
                  {range.categories.map(value => <span key={value}>
                    <i className="legend-chip" style={{ opacity: metricOpacity(value, range) }} aria-hidden="true" />
                    {formatValue(value, metric.decimals)}
                  </span>)}
                </div>
              ) : (
                <>
                  {range.min < range.max && <div className="legend-scale" aria-hidden="true" />}
                  <div className="legend-labels">
                    <span>{formatValue(range.min, metric.decimals, metric.unit)}</span>
                    {range.min < range.max && <span>{formatValue(range.max, metric.decimals, metric.unit)}</span>}
                  </div>
                </>
              )}
              <small>{range.categories ? 'Strahler order' : metric.legendLabel || 'Commune range'}
                {metric.unit && ' · ' + metric.unit}</small>
              <p><i className="legend-missing" aria-hidden="true" />Indicator unavailable</p>
            </>
          ) : <small>No values available</small>}
        </div>
      )}
    </aside>
  );
}
