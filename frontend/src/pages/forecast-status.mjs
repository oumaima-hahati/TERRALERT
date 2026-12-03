import { floodClass } from '../components/map/flood-display.mjs';

export const forecastHazards = {
  flood: { label: 'Flood screening', color: '#429bd2' },
  fire: { label: 'Fire weather', color: '#e58b6c' },
  heatwave: { label: 'Heatwave', color: '#d6a244' },
  coldwave: { label: 'Cold wave', color: '#95a6e8' },
};

const floodLabels = {
  NO_RAINFALL_TRIGGER: 'Rain below flood threshold',
  LIGHT_RAINFALL: 'Light rain',
  MONITORING: 'Rainfall requires monitoring',
  HEAVY_RAIN_BELOW_MODEL_THRESHOLD: 'Heavy rain · below flood model threshold',
  ELEVATED_EXPERIMENTAL: 'High screening level',
  EXTREME_EXPERIMENTAL: 'Extreme screening level',
};

const hour = 3_600_000;
const localDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function forecastLocalDate(time) {
  if (!Number.isFinite(Date.parse(time))) return '';
  const parts = Object.fromEntries(localDate.formatToParts(new Date(time)).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}
const highFire = ['High', 'Very High', 'Extreme'];
const fireBands = ['Very Low', 'Low', 'Moderate', ...highFire];
const unavailable = { state: 'unavailable', label: 'No data' };

export function forecastHours(published, rows) {
  const starts = rows.map(({ weather }) => Date.parse(weather?.hourly?.[0]?.forecast_time_utc ??
    weather?.current?.forecast_time_utc ?? weather?.rainfall?.[0]?.window_start_utc)).filter(Number.isFinite);
  if (published?.length) {
    return [...new Set(published.map(value => Date.parse(value)).filter(Number.isFinite))]
      .sort((a, b) => a - b).slice(0, 72).map(value => new Date(value).toISOString());
  }
  const start = Math.min(...starts);
  return Number.isFinite(start)
    ? Array.from({ length: 72 }, (_, index) => new Date(start + hour * index).toISOString())
    : [];
}

export function selectedFlood(feed, selectedTime) {
  if (!selectedTime || !feed.data || Date.parse(feed.data.valid_at_utc) !== Date.parse(selectedTime)) return null;
  return feed.data;
}

export function communeStatus(hazard, time, row, flood) {
  if (!time) return unavailable;
  if (hazard === 'flood') {
    const status = flood?.hazard_display_status;
    if (floodClass(status)[0] === 'Unavailable') return unavailable;
    const label = floodLabels[status];
    return { label, state: ({
      NO_RAINFALL_TRIGGER: 'inactive',
      LIGHT_RAINFALL: 'crossing',
      MONITORING: 'crossing',
      HEAVY_RAIN_BELOW_MODEL_THRESHOLD: 'crossing',
      ELEVATED_EXPERIMENTAL: 'triggered',
      EXTREME_EXPERIMENTAL: 'high',
    })[status], tone: ({ LIGHT_RAINFALL: 'low', HEAVY_RAIN_BELOW_MODEL_THRESHOLD: 'heavy' })[status] };
  }
  if (hazard === 'fire') {
    const record = row?.wildfire?.data.find(item => item.date === forecastLocalDate(time));
    if (!record || !Number.isFinite(record.index) || !fireBands.includes(record.level)) return unavailable;
    return { state: highFire.includes(record.level) ? (record.level === 'High' ? 'triggered' : 'high') : 'inactive',
      tone: ({ 'Very Low': 'veryLow', Low: 'low', Moderate: 'crossing', High: 'triggered', 'Very High': 'heavy', Extreme: 'high' })[record.level],
      label: record.level + ' · FWI ' + record.index.toFixed(1) };
  }
  const date = time.slice(0, 10);
  const daily = row?.thermal?.data.find(item => item.forecast_date_utc === date);
  const crossed = daily?.[hazard === 'heatwave' ? 'above_heat_threshold' : 'below_cold_threshold'];
  if (typeof crossed !== 'boolean') return unavailable;
  const event = row.thermal.events.some(item => item.hazard === hazard && item.start_date_utc <= date && item.end_date_utc >= date);
  const heat = hazard === 'heatwave';
  if (event) return { state: 'triggered', label: heat ? 'Possible heatwave' : 'Possible cold wave' };
  return crossed ? { state: 'crossing', label: heat ? 'Unusually hot' : 'Unusually cold' } :
    { state: 'inactive', label: heat ? 'Not unusually hot' : 'Not unusually cold' };
}
