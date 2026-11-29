import { useMemo, useReducer } from 'react';
import { endpoints, readFeatures, readHeatwaveExposure } from '../services/api';
import { useApiQuery } from './useApiQuery';

function normalizeName(value) {
  return typeof value === 'string' ? value.normalize('NFC').trim().toLowerCase() : '';
}

function useLayer(path, read = readFeatures) {
  const [revision, retry] = useReducer(version => version + 1, 0);
  const result = useApiQuery(path, { read, revision });
  return { ...result, revision, retry };
}

export function useStudyAreaData() {
  const communes = useLayer(endpoints.communes);
  const profiles = useLayer(endpoints.profiles);
  const rivers = useLayer(endpoints.rivers);
  const exposure = useLayer(endpoints.heatwaveExposure, readHeatwaveExposure);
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

  const exposureMap = useMemo(() => {
    if (!exposure.data || !communes.data) return null;
    const rows = new Map(exposure.data.data.map(row => [row.commune_code, row]));
    const codes = new Map(entries.map(entry => [entry.feature, entry.code]));
    return {
      type: 'FeatureCollection',
      features: communes.data.features.map(feature => {
        const code = codes.get(feature);
        return { ...feature, properties: { ...feature.properties, ...rows.get(code) } };
      }),
    };
  }, [communes.data, entries, exposure.data]);

  let heatwave = { ...exposure, data: undefined };
  if (exposure.status === 'ready') {
    if (communes.status !== 'ready') heatwave = communes;
    else {
      const matches = exposureMap?.features.some(feature =>
        feature.geometry && feature.properties.potential_person_days_2024 != null,
      );
      heatwave = matches ? {
        ...exposure,
        data: exposureMap,
        revision: communes.revision + ':' + exposure.revision,
      } : { ...heatwave, status: 'empty' };
    }
  }

  return { datasets: { communes, rivers, profiles, heatwave }, entries };
}
