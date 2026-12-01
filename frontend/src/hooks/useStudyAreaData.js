import { useMemo, useReducer } from 'react';
import { endpoints, readCommuneIndicators, readFeatures, readHeatwaveExposure } from '../services/api';
import { useApiQuery } from './useApiQuery';
import { useMapState } from '../context/MapState';

function normalizeName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().toLowerCase() : '';
}

function useLayer(path, read = readFeatures, options = {}) {
  const [revision, retry] = useReducer(version => version + 1, 0);
  const result = useApiQuery(path, { ...options, read, revision });
  return { ...result, revision, retry };
}

function useHistoricalLayer(path, communes, entries, read = readCommuneIndicators, options) {
  const product = useLayer(path, read, options);
  const map = useMemo(() => {
    if (!product.data || !communes.data) return null;
    const rows = new Map(product.data.data.map(row => [row.commune_code, row]));
    const codes = new Map(entries.map(entry => [entry.feature, entry.code]));
    const features = communes.data.features.map(feature => {
      const code = codes.get(feature);
      return { ...feature, properties: rows.get(code) ?? { commune_code: code } };
    });
    return features.some(feature => feature.geometry && rows.has(feature.properties.commune_code))
      ? { type: 'FeatureCollection', features }
      : null;
  }, [communes.data, entries, product.data]);

  if (product.status !== 'ready') return { ...product, data: undefined };
  if (communes.status !== 'ready') return communes;
  if (!map) return { ...product, status: 'empty', data: undefined };
  return { ...product, data: map, revision: [communes.revision, product.revision, product.data?.revision, options?.query?.start, options?.query?.end].join(':') };
}

export function useStudyAreaData() {
  const operationalCommunes = useLayer(endpoints.communes);
  const operationalProfiles = useLayer(endpoints.profiles);
  const fallbackEnabled = operationalCommunes.status === 'error' || operationalProfiles.status === 'error';
  const snapshot = useLayer(endpoints.mapSnapshot, readFeatures, { enabled: fallbackEnabled });
  const communes = operationalCommunes.status === 'error' && snapshot.status === 'ready' ? snapshot : operationalCommunes;
  const profiles = operationalProfiles.status === 'error' && snapshot.status === 'ready' ? snapshot : operationalProfiles;
  const rivers = useLayer(endpoints.rivers);
  const entries = useMemo(() => {
    const profileFeatures = profiles.data?.features ?? [];
    const byCode = new Map(profileFeatures.map(feature => [feature.properties?.commune_code, feature.properties]));
    const byName = new Map();
    for (const feature of profileFeatures) {
      const props = feature.properties ?? {};
      const name = normalizeName(props.commune_name);
      if (name) byName.set(name, byName.has(name) ? null : props);
    }

    return (communes.data?.features ?? []).flatMap(feature => {
      const props = feature.properties ?? {};
      // Older API deployments lacked commune_code. A unique exact name can identify those features.
      const legacyProfile = props.commune_code ? null : byName.get(normalizeName(props.nom_fr));
      const code = props.commune_code ?? legacyProfile?.commune_code;
      return code ? [{
        code,
        name: props.nom_fr || code,
        arabicName: props.nom_ar,
        feature,
        profile: byCode.get(code) ?? null,
      }] : [];
    });
  }, [communes.data, profiles.data]);

  const heatwave = useHistoricalLayer(endpoints.heatwaveExposure, communes, entries, readHeatwaveExposure);
  const coldwave = useHistoricalLayer(endpoints.coldwaveIndicators, communes, entries);
  const fwi = useHistoricalLayer(endpoints.wildfireFwiHistory, communes, entries);
  const { state } = useMapState();
  const liveFires = useLayer(endpoints.liveFires, readFeatures, { enabled: Boolean(state.layers.firms), pollMs: 300_000 });

  const range = state.dateRange;
  const weather = useHistoricalLayer(endpoints.mapSummary, communes, entries, readCommuneIndicators, {
    enabled: ['historic-rainfall', 'historic-temperature', 'historic-humidity', 'historic-wind'].some(key => state.layers[key]),
    query: { product: 'weather', start: range.start, end: range.end },
  });
  const anomalies = useHistoricalLayer(endpoints.mapSummary, communes, entries, readCommuneIndicators, {
    enabled: Boolean(state.layers['weather-anomalies'] || state.layers['weather-anomaly-score']), pollMs: 60_000,
    query: { product: 'anomalies', start: range.start, end: range.end },
  });

  return { datasets: { communes, rivers, profiles, heatwave, coldwave, fwi, liveFires, weather, anomalies }, entries };
}
