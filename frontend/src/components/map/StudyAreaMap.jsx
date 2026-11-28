import { useCallback, useEffect, useReducer, useRef } from 'react';
import { GeoJSON, MapContainer, Pane, TileLayer, useMap } from 'react-leaflet';
import { useMapState } from '../../context/MapState';
import { useApiQuery } from '../../hooks/useApiQuery';
import { endpoints, readFeatures } from '../../services/api';
import { LayerStatus } from '../common/LayerStatus';
import { communePopup, riverPopup } from './popups';
import 'leaflet/dist/leaflet.css';

const center = [35.73, -5.83];
const communeStyle = { color: '#20766e', weight: 2, fillOpacity: 0.12 };
const riverStyle = { color: '#2563eb', weight: 2.5, opacity: 0.9 };

function MapViewport({ visible, expanded }) {
  const map = useMap();
  const { setState } = useMapState();

  useEffect(() => {
    function publishBounds() {
      const bounds = map.getBounds();
      setState((state) => ({
        ...state,
        bounds: {
          west: bounds.getWest(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          north: bounds.getNorth(),
        },
      }));
    }
    if (!visible) return;
    map.on('moveend', publishBounds);
    const resize = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      publishBounds();
    });
    resize.observe(map.getContainer());
    return () => {
      resize.disconnect();
      map.off('moveend', publishBounds);
    };
  }, [map, setState, visible, expanded]);

  return null;
}

function bindRiver(feature, layer) {
  layer.bindPopup(() => riverPopup(feature.properties ?? {}));
}

export function StudyAreaMap({ visible, expanded }) {
  const [communeRevision, retryCommunes] = useReducer((value) => value + 1, 0);
  const [riverRevision, retryRivers] = useReducer((value) => value + 1, 0);
  const communes = useApiQuery(endpoints.profiles, { read: readFeatures, revision: communeRevision });
  const rivers = useApiQuery(endpoints.rivers, { read: readFeatures, revision: riverRevision });
  const { state, setState } = useMapState();
  const communeLayer = useRef(null);
  const mapRef = useRef(null);

  const bindCommune = useCallback((feature, layer) => {
    const props = feature.properties ?? {};
    layer.bindPopup(() => communePopup(props));
    layer.on('popupopen', () => {
      if (props.commune_code) {
        setState((current) => ({ ...current, selectedCommuneCode: props.commune_code }));
      }
    });
  }, [setState]);

  function toggleRivers(event) {
    const checked = event.target.checked;
    setState((current) => ({ ...current, layers: { ...current.layers, rivers: checked } }));
  }

  function fitStudyArea() {
    const bounds = communeLayer.current?.getBounds();
    if (bounds?.isValid()) mapRef.current?.fitBounds(bounds, { padding: [20, 20] });
  }

  return (
    <section className="map-card" hidden={!visible} aria-labelledby="gis-heading">
      <div className="map-toolbar">
        <h2 id="gis-heading">Study area map</h2>
        <div className="map-controls">
          <label className="layer-toggle">
            <input type="checkbox" checked={state.layers.rivers} onChange={toggleRivers} />
            Show rivers
          </label>
          <button type="button" className="button" disabled={communes.status !== 'ready'} onClick={fitStudyArea}>
            Fit study area
          </button>
        </div>
      </div>
      <LayerStatus label="commune boundaries" result={communes} onRetry={retryCommunes} />
      {state.layers.rivers && <LayerStatus label="river features" result={rivers} onRetry={retryRivers} />}
      <MapContainer
        ref={mapRef}
        center={center}
        zoom={10}
        className={expanded ? 'study-map study-map-expanded' : 'study-map'}
      >
        <MapViewport visible={visible} expanded={expanded} />
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {state.layers.communes && communes.status === 'ready' && (
          <GeoJSON ref={communeLayer} data={communes.data} style={communeStyle} onEachFeature={bindCommune} />
        )}
        <Pane name="rivers" style={{ zIndex: 410 }}>
          {state.layers.rivers && rivers.status === 'ready' && (
            <GeoJSON data={rivers.data} style={riverStyle} onEachFeature={bindRiver} />
          )}
        </Pane>
      </MapContainer>
    </section>
  );
}
