import { WeatherHeatmap, isHeatmap } from './WeatherHeatmap';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { circleMarker, geoJSON } from 'leaflet';
import { GeoJSON, ImageOverlay, MapContainer, Pane, TileLayer, useMap } from 'react-leaflet';
import { useMapState } from '../../context/MapState';
import { IconButton } from '../common/IconButton';
import { RotateCcw } from 'lucide-react';
import { numericValue, overlayPopup, riverPopup } from './popups';
import { rasters, vectors } from '../../data/mapOverlays';
import { classification } from '../../data/map-classifications.mjs';
import { FloodOverlay } from './FloodForecast';
import { FloodHeatmap } from './FloodHeatmap';
import { outsideMaskPath } from './flood-display.mjs';
import 'leaflet/dist/leaflet.css';

const center = [35.73, -5.83];
const boundaryStyle = { color: 'var(--map-boundary)', weight: 1.4, fillOpacity: 0.02 };
const selectedStyle = { color: 'var(--map-selected)', weight: 2.5, fillColor: 'var(--map-selected)', fillOpacity: 0.22 };
const riverStyle = { color: 'var(--map-river)', weight: 1.6 };

export function fitMap(map, data, focus = false, animate = false) {
  if (!map || !data) return;
  const bounds = geoJSON(data).getBounds();
  if (!bounds.isValid()) return;
  const options = { padding: [38, 38], maxZoom: focus ? 13 : 11, animate, duration: .65 };
  if (animate) map.flyToBounds(bounds, options);
  else map.fitBounds(bounds, options);
}

function MapViewport({ visible, boundaries, mapRef }) {
  const map = useMap();
  const { state, setState } = useMapState();
  const pendingFocus = state.focusCommune;
  const didFit = useRef(false);

  useEffect(() => {
    mapRef.current = map;
    return () => { mapRef.current = null; };
  }, [map, mapRef]);

  useEffect(() => {
    if (!visible) return;
    function publishBounds() {
      const bounds = map.getBounds();
      setState(state => ({
        ...state,
        bounds: {
          west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth(),
        },
      }));
    }

    const resize = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      if (boundaries && !didFit.current) {
        didFit.current = true;
        if (!pendingFocus) fitMap(map, boundaries);
      }
      publishBounds();
    });
    resize.observe(map.getContainer());
    map.on('moveend', publishBounds);
    return () => {
      resize.disconnect();
      map.off('moveend', publishBounds);
    };
  }, [map, visible, boundaries, setState, pendingFocus]);

  return null;
}

function Basemap({ basemap }) {
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const received = useRef(false);
  const eventHandlers = useMemo(() => ({
    loading: () => { received.current = false; },
    tileload: () => { received.current = true; setFailed(false); },
    load: () => setFailed(!received.current),
  }), []);

  return (
    <>
      <TileLayer key={revision} url={basemap.url} attribution={basemap.attribution} eventHandlers={eventHandlers} />
      {failed && (
        <div className="basemap-error" role="status">
          Basemap tiles unavailable
          <IconButton icon={RotateCcw} label="Retry basemap" onClick={() => setRevision(value => value + 1)} />
        </div>
      )}
    </>
  );
}

function bindRiver(feature, layer) {
  layer.bindPopup(() => riverPopup(feature.properties ?? {}), {
    minWidth: 220,
    maxWidth: 260,
    autoPanPaddingTopLeft: [16, 112],
    autoPanPaddingBottomRight: [16, 52],
  });
}

const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', dateStyle: 'short' });

function ObservationOverlay({ layer, feed, opacity, range }) {
  const { load, color, attribution, symbol } = vectors[layer.vector];
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!load) return;
    let active = true;
    load().then(data => { if (active) setResult({ data }); })
      .catch(() => { if (active) setResult({ error: true }); });
    return () => { active = false; };
  }, [load]);
  const original = result?.data ?? feed;
  const data = useMemo(() => {
    if (!original || !range.start || !['firms', 'fire-archive'].includes(layer.vector)) return original;
    return { ...original, features: original.features.filter(feature => {
      const stamp = new Date(feature.properties.detected_at);
      if (!Number.isFinite(stamp.valueOf())) return false;
      const day = localDay.format(stamp);
      return range.start <= day && day <= range.end;
    }) };
  }, [original, range.start, range.end, layer.vector]);
  if (result?.error) return <div className="basemap-error" role="status">Could not load {layer.label.toLowerCase()}.</div>;
  if (!data) return null;
  const line = symbol === 'line';
  return <GeoJSON key={[data.retrieved_at, range.start, range.end].join(':')} data={data} attribution={attribution}
    pointToLayer={(_, latlng) => circleMarker(latlng, { pane: 'observations', radius: 4, fillColor: color })}
    style={{ color, weight: line ? 2 : 1, opacity, fillOpacity: line ? 0 : opacity * .8, dashArray: line ? '5 4' : undefined }}
    onEachFeature={(feature, path) => path.bindPopup(() => overlayPopup(layer.vector, feature.properties))} />;
}


function ForegroundPopupPanes() {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    const mapPane = map.getPane('mapPane');
    const panes = [
      map.getPane('popupPane'),
      map.getPane('tooltipPane'),
    ].filter(Boolean);

    function syncPosition() {
      const transform = mapPane.style.transform;
      for (const pane of panes) {
        pane.style.transform = transform;
      }
    }

    for (const pane of panes) {
      container.appendChild(pane);
    }

    const observer = new MutationObserver(syncPosition);
    observer.observe(mapPane, {
      attributes: true,
      attributeFilter: ['style'],
    });

    syncPosition();

    return () => {
      observer.disconnect();
      for (const pane of panes) {
        pane.style.transform = '';
        mapPane.appendChild(pane);
      }
    };
  }, [map]);

  return null;
}

function TerritoryMask({ boundaries }) {
  const map = useMap();
  const [path, setPath] = useState(null);
  useEffect(() => {
    function update() {
      const size = map.getSize();
      setPath(outsideMaskPath(boundaries, size.x, size.y, ([lng, lat]) => {
        const point = map.latLngToContainerPoint([lat, lng]);
        return [point.x, point.y];
      }));
    }
    update();
    map.on('move zoom zoomend resize viewreset', update);
    return () => map.off('move zoom zoomend resize viewreset', update);
  }, [map, boundaries]);
  if (!path) return null;
  return <div className="territory-blur-mask" aria-hidden="true"
    style={{ clipPath: `path(evenodd, "${path}")` }} />;
}

export function StudyAreaMap({ datasets, entries, visible, basemap, metric, activeLayers, mapRef, onSelect, flood }) {
  const { state } = useMapState();
  const { communes, rivers } = datasets;
  const selected = entries.find(entry => entry.code === state.selectedCommuneCode);
  const entriesByFeature = useMemo(() => new Map(entries.map(entry => [entry.feature, entry])), [entries]);
  const entriesRef = useRef(entriesByFeature);
  const selectRef = useRef(onSelect);

  useEffect(() => { entriesRef.current = entriesByFeature; selectRef.current = onSelect; }, [entriesByFeature, onSelect]);

  const bindBoundary = useCallback((feature, layer) => {
    layer.on('click', () => {
      const entry = entriesRef.current.get(feature);
      if (entry) selectRef.current(entry);
    });
  }, []);

  const indicator = metric && datasets[metric.dataset];
  const scheme = metric && classification(metric, indicator?.data);
  function styleMetric(feature) {
    return {
      color: 'var(--map-boundary)', weight: 1,
      fillColor: scheme.color(feature.properties?.[metric.field]),
      fillOpacity: 0.84 * (state.opacity[metric.id] ?? 100) / 100,
    };
  }

  return (
    <MapContainer center={center} zoom={10} minZoom={5} maxZoom={17} className="study-map"
      zoomSnap={0.5} zoomDelta={0.5} zoomControl={false} scrollWheelZoom={true} touchZoom={true} wheelPxPerZoomLevel={100} aria-label="Map of the 11 monitored communes of Tangier">
      <MapViewport visible={visible} boundaries={communes.data} mapRef={mapRef} />
      <Basemap key={basemap.id} basemap={basemap} />
      {state.territoryFocus && <TerritoryMask boundaries={communes.data} />}
      <ForegroundPopupPanes />
      <Pane name="terrain-overlays" style={{ zIndex: 390, pointerEvents: 'none' }}>
        {activeLayers.filter(layer => layer.raster).map(layer => (
          <ImageOverlay key={layer.id} url={rasters[layer.raster].url} bounds={rasters[layer.raster].bounds}
            opacity={(state.opacity[layer.id] ?? 74) / 100} alt={layer.label} />
        ))}
      </Pane>
      <Pane name="commune-indicator" className="map-indicator-pane" style={{ zIndex: 395, pointerEvents: 'none' }}>
        {indicator?.status === 'ready' && (
          isHeatmap(metric) ? (
            <WeatherHeatmap
              key={metric.id + ':' + indicator.revision}
              metric={metric}
              data={indicator.data}
              opacity={0.84 * (state.opacity[metric.id] ?? 100) / 100}
            />
          ) : (
            <GeoJSON
              key={metric.id + ':' + indicator.revision}
              data={indicator.data}
              style={styleMetric}
              interactive={false}
            />
          )
        )}
      </Pane>
      <Pane name="commune-boundaries" className="map-boundary-pane" style={{ zIndex: 400 }}>
        {state.layers.communes && communes.status === 'ready' &&
          <GeoJSON key={communes.revision} data={communes.data} style={boundaryStyle} onEachFeature={bindBoundary} />}
      </Pane>
      <Pane name="commune-selection" style={{ zIndex: 405, pointerEvents: 'none' }}>
        {selected && <GeoJSON key={selected.code + communes.revision} data={selected.feature} style={selectedStyle} interactive={false} />}
      </Pane>
      <Pane name="merit-drainage" className="map-river-pane" style={{ zIndex: 410 }}>
        {state.layers.rivers && rivers.status === 'ready' &&
          <GeoJSON key={rivers.revision} data={rivers.data} style={riverStyle} onEachFeature={bindRiver} />}
      </Pane>
      {flood && <Pane name="flood-forecast" style={{ zIndex: 412 }}>
        {flood.showGrid
          ? <FloodOverlay feed={flood} entries={entries}
              onSelect={onSelect}
              selectedCode={state.selectedCommuneCode} />
          : <FloodHeatmap data={flood.data}
              boundaries={communes.data}
              layer={flood.layer}
            />
        }
      </Pane>}
      <Pane name="observations" className="map-observations-pane" style={{ zIndex: 415 }}>
        {activeLayers.filter(layer => layer.vector).map(layer => (
          <ObservationOverlay key={layer.id} layer={layer} feed={datasets[layer.dataset]?.data} range={state.dateRange}
            opacity={(state.opacity[layer.id] ?? 100) / 100} />
        ))}
      </Pane>
    </MapContainer>
  );
}
