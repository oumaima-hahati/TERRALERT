import { useMemo } from 'react';
import { ImageOverlay, useMap } from 'react-leaflet';
import { geoJSON } from 'leaflet';

export const HEATMAP_PALETTES = {
  'historic-rainfall': [
    '#edf8fb', '#66c2a4', '#3288bd', '#08306b'
  ],
  'historic-temperature': [
    '#2166ac', '#abd9e9', '#ffffbf',
    '#fdae61', '#b2182b'
  ],
  'historic-humidity': [
    '#f7fcf0', '#7bccc4', '#084081'
  ],
  'historic-wind': [
    '#f2f0f7', '#9e9ac8', '#54278f'
  ],
  heatwave: [
    '#ffffcc', '#fd8d3c', '#bd0026'
  ],
  coldwave: [
    '#eff3ff', '#6baed6', '#084594'
  ],
  'coldwave-events': [
    '#f7fbff', '#4292c6', '#253494'
  ],
};

export function isHeatmap(metric) {
  return Boolean(metric && HEATMAP_PALETTES[metric.id]);
}

function numericValue(value) {
  if (value === null || value === undefined || value === '') {
    return NaN;
  }
  return Number(value);
}

export function heatmapRange(metric, data) {
  const features = data?.features ?? [];

  const values = features
    .map(feature => numericValue(
      feature.properties?.[metric.field]
    ))
    .filter(Number.isFinite);

  if (!values.length) return null;

  const observedMin = Math.min(...values);
  const observedMax = Math.max(...values);

  let min = observedMin;
  let max = observedMax;

  if (metric.id === 'historic-temperature') {
    min = Math.min(0, observedMin);
    max = Math.max(40, observedMax);
  }

  if (metric.id === 'historic-humidity') {
    min = 0;
    max = 100;
  }

  if (metric.id === 'historic-wind') {
    min = 0;
    max = Math.max(40, observedMax);
  }

  if (metric.id === 'historic-rainfall') {
    const days = Math.max(1, ...features.map(
      feature => Number(
        feature.properties?.covered_days
      ) || 0
    ));

    let referenceMax;

    if (days === 1) {
      referenceMax = 100;
    } else if (days <= 7) {
      referenceMax = 150;
    } else if (days <= 31) {
      referenceMax = 200;
    } else if (days <= 92) {
      referenceMax = 500;
    } else if (days <= 366) {
      referenceMax = 1200;
    } else {
      referenceMax = 1200 * Math.ceil(days / 365);
    }

    min = 0;
    max = Math.max(referenceMax, observedMax);
  }

  return {
    min,
    max,
    observedMin,
    observedMax,
    colors: HEATMAP_PALETTES[metric.id],
  };
}

function rgb(hex) {
  return [1, 3, 5].map(
    index => parseInt(hex.slice(index, index + 2), 16)
  );
}

function interpolateColor(colors, t) {
  const position = Math.max(0, Math.min(1, t))
    * (colors.length - 1);

  const i = Math.floor(position);
  const j = Math.min(i + 1, colors.length - 1);
  const f = position - i;

  return colors[i].map(
    (channel, k) =>
      Math.round(channel + (colors[j][k] - channel) * f)
  );
}

function rings(geometry) {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates];
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates;
  }
  return [];
}

export function WeatherHeatmap({
  metric, data, opacity = 0.84,
  fixedRange = null, clipBoundaries = null, preserveZero = false
}) {
  const map = useMap();

  const overlay = useMemo(() => {
    const range = fixedRange ?? heatmapRange(metric, data);

    if (!range || !data?.features?.length) return null;

    const validFeatures = data.features.filter(feature =>
      feature.geometry &&
      Number.isFinite(
        numericValue(feature.properties?.[metric.field])
      ) &&
      ['Polygon', 'MultiPolygon'].includes(
        feature.geometry.type
      )
    );

    if (!validFeatures.length) return null;

    const bounds = geoJSON({
      type: 'FeatureCollection',
      features: validFeatures
    }).getBounds();

    if (!bounds.isValid()) return null;

    const zoom = 12;
    const nw = map.project(bounds.getNorthWest(), zoom);
    const se = map.project(bounds.getSouthEast(), zoom);

    const dx = se.x - nw.x;
    const dy = se.y - nw.y;

    if (dx <= 0 || dy <= 0) return null;

    const scale = 600 / Math.max(dx, dy);

    const width = Math.max(1, Math.round(dx * scale));
    const height = Math.max(1, Math.round(dy * scale));

    function project(latlng) {
      const point = map.project(latlng, zoom);
      return {
        x: (point.x - nw.x) * width / dx,
        y: (point.y - nw.y) * height / dy
      };
    }

    const samples = validFeatures.map(feature => {
      const center = geoJSON(feature)
        .getBounds().getCenter();

      return {
        ...project(center),
        value: numericValue(
          feature.properties[metric.field]
        )
      };
    });

    const mask = document.createElement('canvas');
    mask.width = width;
    mask.height = height;

    const maskContext = mask.getContext('2d');

    for (const feature of validFeatures) {
      for (const polygon of rings(feature.geometry)) {
        maskContext.beginPath();

        for (const ring of polygon) {
          ring.forEach(([lng, lat], i) => {
            const p = project([lat, lng]);

            if (i === 0) {
              maskContext.moveTo(p.x, p.y);
            } else {
              maskContext.lineTo(p.x, p.y);
            }
          });

          maskContext.closePath();
        }

        maskContext.fill('evenodd');
      }
    }

    if (clipBoundaries) {
      const clip = document.createElement('canvas');
      clip.width = width;
      clip.height = height;

      const ctx = clip.getContext('2d');

      for (const feature of clipBoundaries.features ?? []) {
        if (!feature.geometry) continue;

        for (const polygon of rings(feature.geometry)) {
          ctx.beginPath();

          for (const ring of polygon) {
            ring.forEach(([lng, lat], i) => {
              const p = project([lat, lng]);

              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            });

            ctx.closePath();
          }

          ctx.fill('evenodd');
        }
      }

      maskContext.globalCompositeOperation = 'destination-in';
      maskContext.drawImage(clip, 0, 0);
    }

    // Preserve explicitly zero-valued source polygons. Do not spread
    // an activated hazard into a cell whose underlying index is zero.
    let zeroMask = null;
    if (preserveZero) {
      const zero = document.createElement('canvas');
      zero.width = width;
      zero.height = height;
      const zctx = zero.getContext('2d');
      for (const feature of validFeatures) {
        if (numericValue(feature.properties[metric.field]) !== 0) continue;
        for (const polygon of rings(feature.geometry)) {
          zctx.beginPath();
          for (const ring of polygon) {
            ring.forEach(([lng, lat], i) => {
              const p = project([lat, lng]);
              if (i === 0) zctx.moveTo(p.x, p.y);
              else zctx.lineTo(p.x, p.y);
            });
            zctx.closePath();
          }
          zctx.fill('evenodd');
        }
      }
      zeroMask = zctx.getImageData(0, 0, width, height).data;
    }

    const alpha = maskContext.getImageData(
      0, 0, width, height
    ).data;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(width, height);

    const colors = range.colors.map(rgb);
    const spread = range.max - range.min;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;

        if (!alpha[index + 3]) continue;

        let sum = 0;
        let weights = 0;

        for (const sample of samples) {
          const d2 =
            (x - sample.x) ** 2 +
            (y - sample.y) ** 2;

          const weight = 1 / Math.max(d2, 1);

          sum += weight * sample.value;
          weights += weight;
        }

        const value = zeroMask?.[index + 3] >= 128 ? 0 : sum / weights;
        const t = spread
          ? (value - range.min) / spread
          : 0.5;

        const color = interpolateColor(colors, t);

        image.data[index] = color[0];
        image.data[index + 1] = color[1];
        image.data[index + 2] = color[2];
        image.data[index + 3] = alpha[index + 3];
      }
    }

    ctx.putImageData(image, 0, 0);

    return {
      url: canvas.toDataURL('image/png'),
      bounds,
    };

  }, [metric, data, map, fixedRange, clipBoundaries, preserveZero]);

  if (!overlay) return null;

  return (
    <ImageOverlay
      url={overlay.url}
      bounds={overlay.bounds}
      opacity={opacity}
      interactive={false}
      alt={`${metric.label} — interpolated commune values`}
    />
  );
}
