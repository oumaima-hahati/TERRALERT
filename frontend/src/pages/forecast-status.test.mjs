import test from 'node:test';
import assert from 'node:assert/strict';
import { communeStatus, forecastHours, selectedFlood } from './forecast-status.mjs';

test('forecast timeline skips unpublished flood hours and falls back to the weather forecast window', () => {
  const published = ['2026-12-03T15:00:00+00:00', '2026-12-03T18:00:00+00:00'];
  const times = forecastHours(published, []);
  assert.deepEqual(times, ['2026-12-03T15:00:00.000Z', '2026-12-03T18:00:00.000Z']);
  assert.deepEqual(forecastHours([], []), []);
  assert.equal(forecastHours([], [{ weather: { hourly: [{ forecast_time_utc: published[0] }] } }])[0], times[0]);
});

test('flood map requires the exact verified hour and uses published status instead of raw scores', () => {
  const time = '2026-12-03T15:00:00.000Z';
  const data = { valid_at_utc: '2026-12-03T15:00:00+00:00' };
  assert.equal(selectedFlood({ data }, time), data);
  assert.equal(selectedFlood({ data }, '2026-12-03T16:00:00.000Z'), null);
  assert.equal(communeStatus('flood', time, null, {
    flood_score: 1, hazard_display_status: 'NO_RAINFALL_TRIGGER',
  }).state, 'inactive');
  assert.equal(communeStatus('flood', time, null, { hazard_display_status: 'ELEVATED_EXPERIMENTAL' }).state, 'triggered');
  assert.equal(communeStatus('flood', time, null, null).state, 'unavailable');
});

test('daily FWI follows Tangier date and uses the published danger band', () => {
  const row = { wildfire: { data: [{ date: '2025-07-04', index: 15.1, level: 'Moderate' }] } };
  assert.equal(communeStatus('fire', '2025-07-03T23:00:00.000Z', row).state, 'inactive');
  assert.equal(communeStatus('fire', '2025-07-03T22:00:00.000Z', row).state, 'unavailable');
});

test('published Very Low fire weather is available', () => {
  const row = { wildfire: { data: [{ date: '2026-12-06', index: 4.222, level: 'Very Low' }] } };
  assert.deepEqual(communeStatus('fire', '2026-12-06T12:00:00.000Z', row),
    { state: 'inactive', tone: 'veryLow', label: 'Very Low · FWI 4.2' });
});

test('daily thermal status follows UTC and preserves crossing, duration, and missing states', () => {
  const row = { thermal: {
    data: [{ forecast_date_utc: '2026-12-03', above_heat_threshold: true, below_cold_threshold: null },
      { forecast_date_utc: '2026-12-04', above_heat_threshold: true, below_cold_threshold: false }],
    events: [{ hazard: 'heatwave', start_date_utc: '2026-12-04', end_date_utc: '2026-12-06' }],
  } };
  assert.equal(communeStatus('heatwave', '2026-12-03T23:00:00.000Z', row).state, 'crossing');
  assert.equal(communeStatus('coldwave', '2026-12-03T23:00:00.000Z', row).state, 'unavailable');
  assert.equal(communeStatus('heatwave', '2026-12-04T00:00:00.000Z', row).state, 'triggered');
  assert.equal(communeStatus('coldwave', '2026-12-04T00:00:00.000Z', row).state, 'inactive');
});
