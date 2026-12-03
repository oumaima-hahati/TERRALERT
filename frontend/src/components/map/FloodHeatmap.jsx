import { useMemo } from 'react';
import { WeatherHeatmap } from './WeatherHeatmap';

const hazardColors = [
  '#006837',
  '#66bd63',
  '#ffffbf',
  '#fdae61',
  '#a50026'
];

export const FLOOD_LAYERS = {
  hazard: {
    id: 'flood-weighted',
    field: 'experimental_hazard_index',
    label: 'Combined experimental flood hazard index',
    colors: hazardColors,
  },
  susceptibility: {
    id: 'flood-susceptibility',
    field: 'gis_susceptibility',
    label: 'Areas naturally prone to flooding',
    colors: hazardColors,
  },
  xgboost: {
    id: 'flood-xgboost',
    field: 'flood_score',
    label: 'Experimental flood prediction score (not a probability)',
    colors: hazardColors,
  },
  rainfall: {
    id: 'flood-rainfall',
    field: 'rainfall_indicator',
    label: 'Rainfall intensity score (0–1)',
    colors: [
      '#edf8fb',
      '#66c2a4',
      '#3288bd',
      '#08306b'
    ],
  },
};

export function FloodHeatmap({
  data,
  boundaries,
  layer = 'hazard',
  opacity = 0.80
}) {

  const metric = FLOOD_LAYERS[layer];

  const range = useMemo(() => ({
    min: 0,
    max: 1,
    colors: metric.colors,
  }), [metric]);

  const validData = useMemo(() => {
    if (!data?.features) return null;

    return {
      ...data,
      features: data.features.filter(feature => {
        const value = feature.properties?.[metric.field];

        return (
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 0 &&
          value <= 1
        );
      }),
    };
  }, [data, metric]);

  if (!boundaries?.features?.length) return null;
  if (!validData?.features?.length) return null;

  return (
    <WeatherHeatmap
      metric={metric}
      data={validData}
      fixedRange={range}
      preserveZero={layer === 'hazard' || layer === 'rainfall'}
      clipBoundaries={boundaries}
      opacity={opacity}
    />
  );
}
