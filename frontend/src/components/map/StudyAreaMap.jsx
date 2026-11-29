import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { geoJSON } from 'leaflet';
import { GeoJSON, MapContainer, Pane, TileLayer, useMap } from 'react-leaflet';
import { useMapState } from '../../context/MapState';
import { IconButton } from '../common/IconButton';
import { RotateCcw } from 'lucide-react';
import { numericValue, riverPopup } from './popups';
import { metricRange } from './LayerManager';
import 'leaflet/dist/leaflet.css';

const center = [35.73, -5.83];
const boundaryStyle = { color: 'var(--map-boundary)', weight: 1.4, fillOpacity: 0.02 };
const selectedStyle = { color: 'var(--map-selected)', weight: 2.5, fillColor: 'var(--map-selected)', fillOpacity: 0.22 };
const riverStyle = { color: 'var(--map-river)', weight: 1.6 };

export function fitMap(map, data, focus = false) {
  if (!map || !data) return;
  const bounds = geoJSON(data).getBounds();
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [38, 38], maxZoom: focus ? 13 : 11, animate: false });
}

function MapViewport({ visible, boundaries, mapRef }) {
  const map = useMap();
  const { setState } = useMapState();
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
        fitMap(map, boundaries);
      }
      publishBounds();
    });
    resize.observe(map.getContainer());
    map.on('moveend', publishBounds);
    return () => {
      resize.disconnect();
      map.off('moveend', publishBounds);
    };
  }, [map, visible, boundaries, setState]);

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

export function StudyAreaMap({ datasets, entries, visible, basemap, metric, mapRef, onSelect }) {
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
  const range = metric && metricRange(metric, indicator?.data);
  function styleMetric(feature) {
    const number = numericValue(feature.properties?.[metric.field]);
    const fraction = range && range.max !== range.min ? (number - range.min) / (range.max - range.min) : 0.5;
    return {
      color: 'var(--map-boundary)', weight: 1,
      fillColor: number === null ? 'var(--color-muted)' : 'var(--map-selected)',
      fillOpacity: number === null ? 0.15 : 0.24 + 0.7 * fraction,
    };
  }

  return (
    <MapContainer center={center} zoom={10} minZoom={5} maxZoom={17} className="study-map"
      zoomSnap={0.5} zoomControl={false} scrollWheelZoom={false} aria-label="Map of the 11 monitored communes of Tangier">
      <MapViewport visible={visible} boundaries={communes.data} mapRef={mapRef} />
      <Basemap key={basemap.id} basemap={basemap} />
      <Pane name="commune-indicator" className="map-indicator-pane" style={{ zIndex: 395, pointerEvents: 'none' }}>
        {indicator?.status === 'ready' &&
          <GeoJSON key={metric.id + ':' + indicator.revision} data={indicator.data} style={styleMetric} interactive={false} />}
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
    </MapContainer>
  );
}
