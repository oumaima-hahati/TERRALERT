const API_BASE = '/api';

export class ApiError extends Error {
  constructor(message, status, cause) {
    super(message, { cause });
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request(path, { query = {}, signal, body } = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value != null && value !== '') params.set(key, String(value));
  }

  const search = params.size ? `?${params}` : '';
  let response;
  try {
    response = await fetch(`${API_BASE}${path}${search}`, {
      signal,
      ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
      headers: { Accept: 'application/json', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('Could not reach the API.', undefined, error);
  }

  if (!response.ok) {
    const message = response.status === 503
      ? 'This service is temporarily unavailable.'
      : `The request failed (HTTP ${response.status}).`;
    throw new ApiError(message, response.status);
  }

  try {
    return await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError('The API returned an unreadable response.', response.status, error);
  }
}

export const endpoints = {
  health: '/health',
  databaseHealth: '/db-health',
  communes: '/communes',
  profiles: '/flood/indicators',
  heatwaveExposure: '/gis/heatwave-exposure',
  coldwaveIndicators: '/gis/coldwave-indicators',
  wildfireFwiHistory: '/gis/wildfire-fwi-history',
  rivers: '/rivers',
  weatherHistory: '/weather/history',
  weatherForecasts: '/weather/forecasts',
  fires: '/fires',
  assessments: '/hazards',
  latestAssessments: '/hazards/latest',
  alerts: '/alerts',
  monitoringCommunes: '/environment/communes',
  climatology: '/environment/climatology',
  liveWeather: '/environment/weather',
  liveFires: '/environment/fires',
  hazardForecasts: '/environment/hazard-forecasts',
  pipeline: '/environment/pipeline',
  alertCandidates: '/environment/alert-candidates',
  geoAi: '/environment/geoai',
  analytics: {
    climate: '/environment/analytics/climate', observations: '/environment/analytics/observations',
    indicators: '/environment/analytics/indicators', detections: '/environment/analytics/detections',
    anomalies: '/environment/analytics/anomalies',
  },
};

export function readRecords(payload) {
  if (!Array.isArray(payload?.data)) throw new ApiError('The service returned an invalid response.');
  return payload;
}

export function readWeather(payload) {
  if (!Array.isArray(payload?.hourly) || !Array.isArray(payload.rainfall) || !payload.retrieved_at) {
    throw new ApiError('The weather service returned an invalid response.');
  }
  return payload;
}

export function readFeatures(data) {
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new ApiError('The API returned an invalid map layer.');
  }
  return data;
}

export function readCommuneIndicators(payload) {
  if (!Array.isArray(payload?.data) || payload.data.some(row =>
    typeof row?.commune_code !== 'string' || row.commune_code.trim() === '',
  ) || new Set(payload.data.map(row => row.commune_code)).size !== payload.data.length) {
    throw new ApiError('The API returned invalid commune indicator data.');
  }
  return payload;
}

export function readHeatwaveExposure(payload) {
  readCommuneIndicators(payload);
  if (payload.data.some(row =>
    !Number.isSafeInteger(row.potential_person_days_2024) || row.potential_person_days_2024 < 0,
  )) {
    throw new ApiError('The API returned invalid heatwave exposure data.');
  }
  return payload;
}

export function readHealth(data) {
  if (data?.status !== 'ok') throw new ApiError('The service did not report a healthy status.');
  return data;
}
