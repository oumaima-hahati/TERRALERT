import {t} from '../../i18n/ui.mjs';
import { isHeatmap, heatmapRange } from './WeatherHeatmap';
import { m, useReducedMotion } from 'motion/react';
import { panel, quietPanel } from '../motion/transitions';
import { useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useMapState } from '../../context/MapState';
import { layerById, layerGroups, advancedLayerGroups, mapLayers } from '../../data/mapLayers';
import { rasters, vectors } from '../../data/mapOverlays';
import { IconButton } from '../common/IconButton';
import { LayerStatus } from '../common/LayerStatus';
import { classification, missingColor } from '../../data/map-classifications.mjs';

function displayState(layer, result) {
  if (layer.status === 'Provisional' &&
      (!result || ['idle', 'ready'].includes(result.status))) {
    return null;
  }
  if (!result || result.status === 'idle' || result.status === 'ready') return layer.status === 'Operational' ? null : layer.status;
  return { loading: 'Loading', error: 'Unavailable', empty: 'No records' }[result.status];
}

function LayerRow({ layer, result, checked, selected, onToggle, onSelect }) {
  const status = displayState(layer, result);
  return (
    <div className={'layer-row' + (checked ? ' layer-on' : '')}>
      <input type="checkbox" checked={checked} aria-label={'Show ' + layer.label} onChange={onToggle} />
      <button type="button" aria-pressed={selected} onClick={onSelect}>
        <span>{t(layer.label)}</span>
        {status && <small className={'layer-state ' + layer.status.toLowerCase()}>{status}</small>}
      </button>
    </div>
  );
}

export function LayerManager({ datasets, open, onClose }) {
  const reduced = useReducedMotion();
  const { state, setState } = useMapState();
  const [catalog, setCatalog] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [detailId, setDetailId] = useState('rivers');
  const selected = layerById[detailId];
  const result = datasets[selected.dataset];
  const opacity = state.opacity[detailId] ?? (selected.raster ? 74 : 100);
  const groups = [...layerGroups, ...advancedLayerGroups.map(group => ({ ...group, layers: group.layers.filter(layer => advanced || state.layers[layer.id]) }))]
    .map(group => ({ ...group, layers: group.layers.filter(layer =>
      (layer.dataset || layer.raster || layer.vector) && (catalog || state.layers[layer.id]),
    ) }))
    .filter(group => group.layers.length);

  function toggleLayer(layer) {
    setDetailId(layer.id);
    setState(current => {
      const enabled = !current.layers[layer.id];
      const layers = { ...current.layers, [layer.id]: enabled };

      if (enabled && [
        'drainage-density',
        'river-distance-raster'
      ].includes(layer.id)) {
        layers.rivers = true;
      }
      // Display one thematic surface at a time so colors and legends remain interpretable.
      if (enabled && (layer.field || layer.raster)) {
        for (const other of mapLayers) {
          if ((other.field || other.raster) && other.id !== layer.id) delete layers[other.id];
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
    <m.aside className="map-panel layer-manager" id="layer-manager" aria-labelledby="layer-heading"
      variants={reduced ? quietPanel : panel} initial={false} animate={open ? "enter" : "exit"}
      data-open={String(open)} inert={!open} aria-hidden={!open}>
      <div className="panel-heading">
        <h2 id="layer-heading">{t("Layers")}</h2>
        <IconButton icon={X} label="Close layers" onClick={onClose} />
      </div>
      <div className="segmented" aria-label="Layer list">
        <button type="button" aria-pressed={!catalog} onClick={() => setCatalog(false)}>{t("Active layers")}</button>
        <button type="button" aria-pressed={catalog} onClick={() => setCatalog(true)}>{t("Catalog")}</button>
      </div>
      <div className="layer-list">
        {groups.length === 0 && <p className="muted">{t("No active layers. Open the catalog to add one.")}</p>}
        {groups.map(group => (
          <details className="layer-group" key={t(group.label)} open>
            <summary>{t(group.label)}<ChevronDown size={14} aria-hidden="true" /></summary>
            {group.layers.map(layer => (
              <LayerRow key={layer.id} layer={layer} result={layer.vector === 'firms' && !state.layers.firms ? null : datasets[layer.dataset]} checked={Boolean(state.layers[layer.id])}
                selected={detailId === layer.id} onToggle={() => toggleLayer(layer)} onSelect={() => setDetailId(layer.id)} />
            ))}
          </details>
        ))}
      </div>
      {(state.layers[detailId] || (result && !['idle', 'ready'].includes(result.status))) && <div className="layer-detail">
        {state.layers[detailId] && (
          <label className="opacity-control">
            <span>{t("Layer opacity")} <output>{opacity}%</output></span>
            <input type="range" min="0" max="100" value={opacity}
              aria-label={'Opacity for ' + selected.label} onChange={adjustOpacity} />
          </label>
        )}
        {result && result.status !== 'idle' && (selected.vector !== 'firms' || state.layers.firms) && <LayerStatus label={selected.label.toLowerCase()} result={result} onRetry={result.retry} />}
      </div>}
      {catalog && <label className="advanced-layer-toggle">
        <input type="checkbox" aria-label="Show advanced layers" checked={advanced} onChange={event => setAdvanced(event.target.checked)} />
        <span>{t("Advanced statistical and observation layers")}</span>
      </label>}
    </m.aside>
  );
}

export function MapLegend({ activeLayers, datasets }) {
  const metric = activeLayers.find(layer => layer.field);
  const result = metric && datasets[metric.dataset];
  const heatmap = isHeatmap(metric);
  const range = heatmap && heatmapRange(metric, result?.data);
  const scheme = metric && !heatmap && classification(metric, result?.data);
  if (!activeLayers.length) return null;

  return (
    <aside className="map-legend" aria-label="Map legend">
      <h2>{t("Legend")}</h2>
      {activeLayers.some(layer => layer.id === 'communes') &&
        <p><i className="legend-line boundary" aria-hidden="true" />{t("Commune boundaries")}</p>}
      {activeLayers.some(layer => layer.id === 'rivers') &&
        <p><i className="legend-line drainage" aria-hidden="true" />{t("River and stream network")}</p>}
      {activeLayers.filter(layer => layer.vector).map(layer => (
        <p key={layer.id}><i className={'legend-symbol ' + (vectors[layer.vector].symbol ?? 'dot')}
          style={{ background: vectors[layer.vector].color }} aria-hidden="true" />{t(layer.label)}
          </p>
      ))}
      {activeLayers.some(layer => layer.id === 'firms') && (datasets.liveFires.data ? <>
        <small>{datasets.liveFires.data.freshness === 'stale' ? 'Delayed' : 'Updated'} · <time dateTime={datasets.liveFires.data.retrieved_at}>
          {new Date(datasets.liveFires.data.retrieved_at).toLocaleString('en-GB', { timeZone: 'Africa/Casablanca' })}
        </time></small>
        {datasets.liveFires.status === 'empty' && <small>{t("No detections in this update.")}</small>}
      </> : <small>{datasets.liveFires.status === 'error' ? 'Recent detections unavailable.' : 'Checking recent detections…'}</small>)}
      {activeLayers.filter(layer => layer.raster).map(layer => {
        const { breaks, colors, unit, categories } = rasters[layer.raster];
        return <div className="metric-legend" key={layer.id}>
          <p>{t(layer.label)}</p>

          <div className="legend-categories">
            {categories ? categories.map(category => (
              <span key={category.label}>
                <i className="legend-chip" style={{ background: category.color }} aria-hidden="true" />
                {category.label}
              </span>
            )) : breaks.map((from, index) => <span key={from}>
              <i className="legend-chip" style={{ background: colors[index] }} aria-hidden="true" />
              {index + 1 < breaks.length ? `${from}–${breaks[index + 1]}` : `≥${from}`} {unit}
            </span>)}
          </div>
        </div>;
      })}
      {heatmap && (
        <div className="metric-legend">
          <p>{metric.label}</p>
          {result?.status === 'ready' && range ? (
            <>
              <div style={{
                height: 12,
                borderRadius: 3,
                marginTop: 8,
                background: `linear-gradient(to right, ${range.colors.join(',')})`
              }} />
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: 5,
                fontSize: 11
              }}>
                <span>{range.min.toFixed(metric.decimals ?? 1)} {metric.unit}</span>
                <span>{range.max.toFixed(metric.decimals ?? 1)} {metric.unit}</span>
              </div>
              <small>
                Observed range: {range.observedMin.toFixed(metric.decimals ?? 1)}
                {' – '}
                {range.observedMax.toFixed(metric.decimals ?? 1)}
                {' '}{metric.unit}
              </small>
              <small>{t("Interpolated commune values")}</small>
            </>
          ) : (
            <small>{t("Heatmap data unavailable or loading")}</small>
          )}
        </div>
      )}
      {metric && !heatmap && (
        <div className="metric-legend">
          <p>{metric.label}</p>

          {result?.status === 'ready' ? (
            <>
              {scheme.hasValues && <>
                <div className="legend-categories">
                  {scheme.classes.map(item => <span key={item.label}>
                    <i className="legend-chip" style={{ background: item.color }} aria-hidden="true" />{item.label}
                  </span>)}
                </div>
                <small>{scheme.note}</small>
              </>}
              {scheme.missing && <p><i className="legend-chip" style={{ background: missingColor }} aria-hidden="true" />{t("Indicator unavailable")}</p>}
              {!scheme.hasValues && !scheme.missing && <small>{t("No values available")}</small>}
            </>
          ) : <small>{{loading: 'Loading indicator…', idle: 'Indicator not loaded', error: 'Indicator unavailable — retry in Layers', empty: 'No records'}[result?.status] ?? 'Indicator not loaded'}</small>}
        </div>
      )}
    </aside>
  );
}
