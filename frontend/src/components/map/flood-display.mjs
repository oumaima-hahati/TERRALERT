export const floodClasses = Object.freeze({
  NO_RAINFALL_TRIGGER: ['No rainfall trigger', '#81978b'],
  LIGHT_RAINFALL: ['Light rainfall', '#4c956c'],
  MONITORING: ['Increased monitoring', '#d5ad39'],
  HEAVY_RAIN_BELOW_MODEL_THRESHOLD: ['Heavy rain · below model threshold', '#b98636'],
  ELEVATED_EXPERIMENTAL: ['Elevated experimental hazard', '#df762f'],
  EXTREME_EXPERIMENTAL: ['Extreme experimental hazard', '#bf3743'],
  UNAVAILABLE: ['Unavailable', '#777b83'],
});
export function floodClass(value) { return floodClasses[value] ?? floodClasses.UNAVAILABLE; }
export function selectTime(meta, selected) {
  const times = meta?.future_timestamps ?? [];
  return times.includes(selected) ? selected : times[0] ?? '';
}
export function verifiedMap(data, meta, level, selected) {
  if (!data || !meta || data.type !== 'FeatureCollection' || data.run_id !== meta.run_id ||
      data.valid_at_utc !== selected || !['fresh','stale'].includes(data.freshness) ||
      !Array.isArray(data.features) || data.features.length !== (level === 'grid' ? 19 : 11) ||
      data.public_alerts_enabled !== false || data.features.some(f => !f.geometry ||
        f.properties?.public_alert_enabled !== false || f.properties?.valid_at_utc !== selected ||
        f.properties?.model_version !== meta.model_version)) return null;
  return data;
}

// Click the selected commune again to clear it; search/focus actions keep selection.
export function nextCommuneCode(current, clicked, focus = false) {
  return !focus && current === clicked ? null : clicked;
}

const statusOrder = ['NO_RAINFALL_TRIGGER','LIGHT_RAINFALL','MONITORING','HEAVY_RAIN_BELOW_MODEL_THRESHOLD','ELEVATED_EXPERIMENTAL','EXTREME_EXPERIMENTAL'];
export function floodSummary(feed, code, timeLabel) {
  const unavailable = { state: 'unavailable', label: 'Forecast unavailable', detail: 'A current complete experimental flood forecast is required.' };
  if (!feed?.data) return feed?.latest?.status === 'loading' || (feed?.time && feed?.map?.status === 'loading')
    ? { ...unavailable, label: 'Checking flood forecast' } : unavailable;
  if (feed.meta?.freshness !== 'fresh' || feed.data.freshness !== 'fresh') return { ...unavailable, label: 'Forecast delayed', detail: 'Awaiting a new forecast publication.' };
  const features = feed.data.features.filter(f => !code || f.properties.commune_code === code);
  const ranks = features.map(f => statusOrder.indexOf(f.properties.hazard_display_status));
  if (features.length !== (code ? 1 : 11) || ranks.some(rank => rank < 0)) return unavailable;
  const maximum = Math.max(...ranks);
  const triggered = ranks.filter(rank => rank > 0).length;
  return { state: maximum > 0 ? 'signal' : 'quiet', screeningStatus: statusOrder[maximum], totalCommunes: features.length, places: features.filter(f=>statusOrder.indexOf(f.properties.hazard_display_status)>0).map(f=>({code:f.properties.commune_code,name:f.properties.commune_name??f.properties.commune??f.properties.commune_code,screeningStatus:f.properties.hazard_display_status,date:f.properties.valid_at_utc??feed.time})), label: floodClass(statusOrder[maximum])[0],
    detail: `${timeLabel} · ${triggered} of ${features.length} communes meeting rainfall criteria for further assessment. Experimental result, not a flood probability.` };
}

function polygonRings(geometry) {
  if (geometry?.type === 'Polygon') return geometry.coordinates;
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates.flat();
  if (geometry?.type === 'GeometryCollection') return geometry.geometries.flatMap(polygonRings);
  return [];
}
export function outsideMaskPath(boundaries, width, height, project) {
  if (!(width > 0 && height > 0)) return null;
  const rings = (boundaries?.features ?? []).flatMap(f => polygonRings(f.geometry));
  if (!rings.length) return null;
  const path = [`M 0 0 H ${width} V ${height} H 0 Z`];
  for (const ring of rings) {
    const points = ring.map(project);
    if (points.length < 4 || points.some(p => !p.every(Number.isFinite))) return null;
    path.push('M ' + points.map(p => p.map(n => n.toFixed(2)).join(' ')).join(' L ') + ' Z');
  }
  return path.join(' ');
}
