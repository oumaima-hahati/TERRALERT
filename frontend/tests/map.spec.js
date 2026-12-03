import { expect, test } from '@playwright/test';

const contract = 'terralert-monitoring-v2';
const code = 'MA-01-511-0109';
// Isolated API responses exercise the frontend contract without a database.
const feature = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const collection = features => ({ type: 'FeatureCollection', features });
const area = {
  type: 'Polygon',
  coordinates: [[[-5.95, 35.67], [-5.85, 35.67], [-5.85, 35.76], [-5.95, 35.76], [-5.95, 35.67]]],
};
const communes = collection([feature(area, {
  commune_code: code,
  nom_fr: 'Gueznaia',
  nom_ar: 'اكزناية',
})]);
const profiles = collection([feature(area, {
  commune_code: code,
  commune_name: 'Gueznaia',
  population: 88673,
  population_density: 1314.806677785036,
  avg_elevation: 37.20907513679434,
  avg_slope: 5.011243742883372,
  urban_coverage: 12.82,
  tree_coverage: 18.29,
  vegetation_coverage: 72.11,
  river_length: 15.344931212040816,
  drainage_density: 0.22752831220037362,
  distance_to_river_mean: 1118.5486164043396,
  stream_order_max: 6,
  mfd_mean_km2: 2.294010305905556,
  mfd_median_km2: 0.0018404225120320916,
  mfd_p95_km2: 0.20144210904836596,
  mfd_p99_km2: 9.371523532867272,
  mfd_max_km2: 651.6553344726562,
  mfd_valid_pct: 99.50487121313226,
})]);
const rivers = collection([feature({
  type: 'LineString',
  coordinates: [[-5.94, 35.7], [-5.86, 35.7]],
}, {
  linkno: 123,
  stream_order: 3,
  length_km: 4.25,
  source: 'MERIT Hydro-Vector F6',
})]);

const api = {
  '/api/communes': communes,
  '/api/flood/indicators': profiles,
  '/api/gis/heatwave-exposure': { data: [{
    commune_code: code,
    population_2024: 88676,
    heatwave_events: 103,
    heatwave_days: 449,
    potential_person_days_2024: 39815524,
    reference_year: 2024,
  }] },
  '/api/gis/coldwave-indicators': { data: [{
    commune_code: code, coldwave_days: 490, coldwave_events: 108, coldwave_pct: 5.37,
    elevation_mean_m: 37.27, dem_coverage_pct: 99.9,
  }] },
  '/api/gis/wildfire-fwi-history': { data: [{
    commune_code: code, fwi_mean: 11.113, fwi_max: 74.449, fwi_days: 9101,
    high_days: 1941, extreme_days: 36, high_pct: 21.33,
  }] },
  '/api/rivers': rivers,
  '/api/environment/communes': { data: [{ code, name: 'Gueznaia' }, { code: 'MA-01-511-0106', name: 'Souani' }] },
  '/api/environment/weather': {
    retrieved_at: '2026-11-29T12:12:00Z', freshness: 'fresh',
    hourly: [{ forecast_time_utc: '2026-11-29T13:00:00Z', temperature_c: 17.8, relative_humidity_pct: 73, wind_speed_kmh: 13, precipitation_mm: 0 }],
    rainfall: [24, 72].map(horizon_hours => ({
      horizon_hours, window_start_utc: '2026-11-29T13:00:00Z',
      window_end_utc: horizon_hours === 24 ? '2026-11-30T13:00:00Z' : '2026-12-02T13:00:00Z',
      rainfall_total_mm: horizon_hours === 24 ? 1.2 : 7.8,
    })),
  },
  '/api/environment/climatology': {
    start_year: 2001, end_year: 2025,
    data: [{ month: 1, precipitation_mean_monthly_mm: 109.1, temperature_mean_c: 13.2 },
      { month: 2, precipitation_mean_monthly_mm: 89.2, temperature_mean_c: 15.7 }],
  },
  '/api/environment/analytics/climate': { start_year: 2001, end_year: 2025, data: [
    { code, name: 'Gueznaia', data: [{ month: 1, precipitation_mean_monthly_mm: 109.1, temperature_mean_c: 13.2 },
      { month: 2, precipitation_mean_monthly_mm: 89.2, temperature_mean_c: 15.7 }] },
    { code: 'MA-01-511-0106', name: 'Souani', data: [{ month: 1, precipitation_mean_monthly_mm: 90.1, temperature_mean_c: 13.8 }] },
  ] },
  '/api/environment/analytics/observations': { data: [] },
  '/api/environment/hazard-forecasts': { thermal: null, wildfire: null },
  '/api/environment/pipeline': { status: 'stale', finished_at: '2026-11-27T06:00:00Z' },
  '/api/alerts': { data: [] },
  '/api/environment/fires': {
    ...collection([feature({ type: 'Point', coordinates: [-5.9, 35.7] }, {
      detected_at: '2026-11-29T11:11:00Z', satellite: 'N20', confidence_label: 'Nominal', frp_mw: 4.2,
    })]), retrieved_at: '2026-11-29T12:12:00Z', freshness: 'fresh',
  },

  '/api/health': { status: 'ok' },
  '/api/db-health': { status: 'ok', postgis_version: 'contract fixture' },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => {
    const payload = api[new URL(route.request().url()).pathname];
    return route.fulfill(payload ? { json: payload } : { status: 503, json: {} });
  });
  // Network availability and provider artwork should not determine interaction test results.
  await page.route(/^https:\/\/(server\.arcgisonline\.com|tile\.openstreetmap\.org)\//, route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQI12P4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'),
  }));
});

test('uses the Tangier scope and preserves map selection and theme across routes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tangier', exact: true })).toBeVisible();
  await expect(page.getByText('11 monitored communes', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open Explore Map' }).click();
  await expect(page.getByRole('heading', { name: 'Tangier — 11 monitored communes' })).toBeVisible();

  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill('اكزناية');
  await expect(page.getByRole('option', { name: /Gueznaia/ })).toBeVisible();
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  await expect(inspector).toBeVisible();
  await expect(inspector.getByText('15.34 km', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.getByRole('link', { name: 'Gueznaia profile' }).click();
  await expect(inspector).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const geoAi = page.getByRole('complementary', { name: 'GeoAI assistant' });
  await page.locator('.header-actions').getByRole('button', { name: 'Open GeoAI' }).click();
  await expect(geoAi.getByText('Tangier — 11 monitored communes', { exact: true })).toBeVisible();
  await page.route('**/api/environment/geoai', route => route.fulfill({
    json: { contract, status: 'ok', answer: 'Gueznaia · Clipped MERIT network 15.34 km.' },
  }));
  await geoAi.getByRole('textbox', { name: 'Ask GeoAI' }).fill('MERIT drainage');
  await geoAi.getByRole('button', { name: 'Send question' }).click();
  await expect(geoAi.getByText(/15.34 km/)).toBeVisible();
  await expect(geoAi.getByText('Source · Final commune indicators · Gueznaia')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(geoAi).toBeHidden();
  await expect(page.locator('#open-geoai-header')).toBeFocused();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).not.toContainText(/Tangier[-–]Assilah/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize().width,
  );
});

test('changes layer opacity, opens the catalog, and switches the basemap', async ({ page }) => {
  await page.goto('/#/explore-map');
  const layers = page.getByRole('complementary', { name: 'Layers' });
  if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();

  const riverPane = page.locator('.map-river-pane');
  await expect(riverPane.locator('path')).toHaveCount(1);
  await expect(riverPane).toHaveCSS('opacity', '0.75');
  await layers.getByRole('slider', { name: 'Opacity for River and stream network (MERIT)' }).press('Home');
  await expect(riverPane).toHaveCSS('opacity', '0');
  await layers.getByRole('slider', { name: 'Opacity for River and stream network (MERIT)' }).press('End');
  await expect(riverPane).toHaveCSS('opacity', '1');

  await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('checkbox', { name: 'Show advanced layers' }).check();
  await expect(layers.getByRole('heading', { name: 'Layer source' })).toHaveCount(0);
  await layers.getByRole('checkbox', { name: 'Show River network density' }).check();
  await expect(page.locator('.map-indicator-pane path')).toHaveCount(1);
  await layers.getByRole('checkbox', { name: 'Show Highest river branching order (Strahler)' }).check();
  await expect(layers.getByRole('checkbox', { name: 'Show River network density' })).not.toBeChecked();

  await layers.getByRole('button', { name: 'Close layers' }).click();
  await expect(page.getByRole('button', { name: 'Show layers' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Basemap' }).selectOption('street');
  await expect(page.getByRole('link', { name: 'OpenStreetMap contributors' })).toBeVisible();
  await expect(riverPane.locator('path')).toHaveCount(1);
  await page.getByRole('button', { name: 'Reset Tangier map' }).click();
  await expect(riverPane).toHaveCSS('opacity', '1');
});

test('official boundaries and search remain useful when the indicator feed fails', async ({ page }) => {
  await page.route('**/api/flood/indicators', route => route.fulfill({ status: 503, json: {} }));
  await page.goto('/#/explore-map');
  await expect(page.locator('.map-boundary-pane path')).toHaveCount(1);
  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill(code);
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  await expect(inspector.getByText(/Could not load commune indicators/)).toBeVisible();

  await page.unroute('**/api/flood/indicators');
  await inspector.getByRole('button', { name: 'Retry' }).click();
  await expect(inspector.getByText('15.34 km', { exact: true })).toBeVisible();
});

test('joins historical heatwave attributes to the official commune and shows their units', async ({ page }) => {
  await page.goto('/#/explore-map');
  const layers = page.getByRole('complementary', { name: 'Layers' });
  if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();

  await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('checkbox', { name: 'Show advanced layers' }).check();
  await layers.getByRole('checkbox', { name: 'Show Heatwave exposure' }).check();
  await expect(layers.getByRole('button', { name: /Heatwave exposure.*Historical/ })).toBeVisible();
  await layers.getByRole('button', { name: 'Close layers' }).click();
  const legend = page.getByRole('complementary', { name: 'Map legend' });
  await expect(legend.getByText(/Observed range: 39815524/)).toBeVisible();
  await expect(page.getByAltText(/Heatwave exposure.*interpolated commune values/)).toBeAttached();

  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill(code);
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  await expect(inspector.getByText('39,815,524 person-days', { exact: true })).toBeVisible();
  await expect(inspector.getByText('449 days', { exact: true })).toBeVisible();
  await expect(inspector.getByText('88,676 people', { exact: true })).toBeVisible();
});

test('shows MERIT reach identifier, stream order and length in the river popup', async ({ page }) => {
  await page.goto('/#/explore-map');
  const reach = page.locator('.map-river-pane path');
  await expect(reach).toHaveCount(1);
  await reach.dispatchEvent('click', { bubbles: true, clientX: 560, clientY: 390 });
  const popup = page.locator('.leaflet-popup');
  await expect(popup.getByRole('heading', { name: 'MERIT reach' })).toBeVisible();
  await expect(popup.getByText('123', { exact: true })).toBeVisible();
  await expect(popup.getByText('Stream order')).toBeVisible();
  await expect(popup.getByText('4.25 km')).toBeVisible();
  await expect(popup.getByText('Source')).toHaveCount(0);
  const details = await popup.locator('.map-popup').boundingBox();
  expect(details.width).toBeGreaterThanOrEqual(220);
  expect(details.height).toBeLessThan(180);
});

test('offers individual thematic layers and commune values from the operational profiles', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/#/explore-map');
  const layers = page.getByRole('complementary', { name: 'Layers' });
  if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();
  await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('checkbox', { name: 'Show advanced layers' }).check();

  const metrics = [
    ['Population', '88,673 people'], ['Population density', '1,315 people/km²'],
    ['Average altitude', '37.21 m'], ['Average terrain steepness', '5.01 °'], ['Urban land cover (%)', '12.82 %'],
    ['Tree cover (%)', '18.29 %'], ['Vegetation cover (%)', '72.11 %'], ['River network density', '0.228 km/km²'],
    ['Average distance to rivers', '1,119 m'], ['Highest river branching order (Strahler)', '6'],
    ['Average upstream water collection area (MFD)', '2.294 km²'], ['Median upstream water collection area (MFD)', '0.00184 km²'],
    ['95th percentile of upstream water collection area (MFD)', '0.2014 km²'], ['99th percentile of upstream water collection area (MFD)', '9.3715 km²'],
    ['Upstream area data coverage (MFD)', '99.5 %'], ['Largest upstream water collection area (MFD)', '651.66 km²'],
  ];
  const legend = page.locator('.map-legend');
  for (const [label, value] of metrics) {
    await layers.getByRole('checkbox', { name: 'Show ' + label, exact: true }).check();
    await expect(legend.locator('.metric-legend')).toContainText(label);
    await expect(legend.locator('.metric-legend .legend-categories, .metric-legend .legend-categories + small')).not.toHaveCount(0);
  }
  await expect(layers.getByRole('button', { name: /Largest upstream water collection area/ })).toBeVisible();
  await layers.getByRole('button', { name: 'Close layers' }).click();
  await expect(legend.locator('.metric-legend')).toContainText('Largest upstream water collection area (MFD)');

  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill(code);
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  for (const [, value] of metrics) await expect(inspector.getByText(value, { exact: true })).toBeVisible();
});

for (const { fields, section, status } of [
  {
    fields: [['Cold-wave days (2001–2025)', '490 days'], ['Historical cold-wave events', '108 events'],
      ['Historical cold-wave day share', '5.37 %']],
    section: 'Cold-wave indicators · 2001–2025', status: 'Historical',
  },
  {
    fields: [['Average historical fire danger index (FWI)', '11.113'], ['Highest historical fire danger index (FWI)', '74.449'],
      ['Past days with high or higher fire danger', '1,941 days'], ['Share of past days with high or higher fire danger', '21.33 %'],
      ['Past days with extreme fire danger', '36 days']],
    section: 'Wildfire FWI baseline · 2001–2025', status: 'Provisional',
  },
]) {
  test(`maps and inspects ${section}`, async ({ page }) => {
    await page.goto('/#/explore-map');
    const layers = page.getByRole('complementary', { name: 'Layers' });
    if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();
    await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('checkbox', { name: 'Show advanced layers' }).check();
    for (const [label, value] of fields) {
      await layers.getByRole('checkbox', { name: 'Show ' + label, exact: true }).check();
      await expect(page.locator('.map-legend .metric-legend')).toContainText(label);
      await expect(page.locator('.map-legend .metric-legend')).not.toContainText(/unavailable|not loaded|No values available/i);
    }
    await expect(layers.getByRole('button', { name: fields.at(-1)[0] + (status === 'Provisional' ? '' : ' ' + status), exact: true })).toBeVisible();
    await layers.getByRole('button', { name: 'Close layers' }).click();
    await expect(page.locator('.map-indicator-pane path')).toHaveCount(1);

    const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
    await search.fill(code);
    await search.press('Enter');
    const inspector = page.getByRole('region', { name: section });
    for (const [, value] of fields) await expect(inspector.getByText(value, { exact: true })).toBeVisible();
  });
}

test('renders the published raster and vector overlays with map controls and attribution', async ({ page }) => {
  await page.goto('/#/explore-map');
  const layers = page.getByRole('complementary', { name: 'Layers' });
  if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();
  await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('checkbox', { name: 'Show advanced layers' }).check();
  const raster = layers.getByRole('checkbox', { name: 'Show Distance to rivers' });
  await raster.check();
  const image = page.getByAltText('Distance to rivers');
  await expect(image).toBeAttached();
  await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.map-legend').getByText('0–250 m', { exact: true })).toBeAttached();
  await layers.getByRole('slider', { name: 'Opacity for Distance to rivers' }).press('Home');
  await expect(image).toHaveCSS('opacity', '0');

  await layers.getByRole('checkbox', { name: 'Show Terrain elevation model' }).check();
  await expect(raster).not.toBeChecked();
  await layers.getByRole('checkbox', { name: 'Show Drainage basin boundaries' }).check();
  await expect(page.locator('.map-observations-pane path')).toHaveCount(5);
  await layers.getByRole('checkbox', { name: 'Show Past heat sources detected by satellite' }).check();
  await expect(page.locator('.map-observations-pane path')).toHaveCount(225);
  await layers.getByRole('checkbox', { name: 'Show Recent heat sources detected by satellite' }).check();
  await expect(page.locator('.map-observations-pane path')).toHaveCount(226);
  await layers.getByRole('button', { name: 'Close layers' }).click();
  await expect(page.locator('.map-legend').getByText(/Updated/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'NASA FIRMS' }).first()).toBeAttached();
});

test('uses the six monitoring views and keeps GeoAI on the current page', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Tangier dashboard navigation' });
  await expect(nav.getByRole('link')).toHaveCount(6);
  for (const name of ['Overview', 'Explore Map', 'Analytics',
    'Forecasts', '3D Simulation', 'Alerts']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(nav.getByRole('link', { name: 'Methodology' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Local weather forecast' }).getByText('17.8 °C')).toBeVisible();
  await expect(page.getByText('PostGIS')).toHaveCount(0);

  await nav.getByRole('link', { name: 'Analytics' }).click();
  const chart = page.getByRole('figure', { name: 'Monthly rainfall' });
  await expect(chart.locator('canvas').first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Compare with' }).selectOption('MA-01-511-0106');
  await expect(page.getByRole('button', { name: 'Souani' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Measure' }).selectOption('temperature_mean_c');
  await expect(page.getByRole('figure', { name: 'Monthly temperature' })).toBeVisible();

  await nav.getByRole('link', { name: 'Forecasts' }).click();
  await expect(page.getByRole('heading', { name: 'Regional forecast' })).toBeVisible();
  await page.getByRole('button', { name: 'Commune forecast', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Next 72 hours' })).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Hourly temperature' })).toBeVisible();
  await page.getByRole('button', { name: 'Humidity', exact: true }).click();
  await expect(page.getByRole('figure', { name: 'Hourly humidity' })).toBeVisible();
  await expect(page.getByText('7.8 mm')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Heatwaves and cold waves' })).toBeVisible();

  await page.route('**/api/environment/geoai', route => {
    expect(route.request().postDataJSON()).toMatchObject({ question: 'Historical cold waves', commune_code: code });
    return route.fulfill({ json: { contract, status: 'ok', answer: 'Gueznaia · 2001–2025 · 490 cold-wave days.' } });
  });
  await page.getByRole('button', { name: 'Open GeoAI' }).click();
  const assistant = page.getByRole('complementary', { name: 'GeoAI assistant' });
  await assistant.getByRole('textbox', { name: 'Ask GeoAI' }).fill('Historical cold waves');
  await assistant.getByRole('button', { name: 'Send question' }).click();
  await expect(assistant.getByText(/490 cold-wave days/)).toBeVisible();
  await expect(page).toHaveURL(/#\/forecasts$/);
  await page.keyboard.press('Escape');

  await nav.getByRole('link', { name: 'Alerts' }).click();
  await expect(page.getByText('No active alerts were reported.')).toBeVisible();
  await expect(page.locator('.alert-update-summary').getByText('Delayed update', { exact: true })).toBeVisible();
  await expect(page.locator('.alert-stage-list')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Data update status' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

test('carries GeoAI follow-up context and applies validated map actions', async ({ page }) => {
  await page.goto('/#/forecasts');
  let turn = 0;
  const context = { intent: 'weather', commune_codes: [code], start: '2026-11-30', end: '2026-11-30' };
  await page.route('**/api/environment/geoai', route => {
    const payload = route.request().postDataJSON();
    if (++turn === 1) {
      expect(payload.question).toBe('How is the weather tmrw?');
      return route.fulfill({ json: { contract, answer: 'Gueznaia · Tomorrow · 18 °C.', status: 'ok', context } });
    }
    if (turn === 2) {
      expect(payload.context).toEqual(context);
      return route.fulfill({ json: { contract, answer: 'Gueznaia · Tomorrow · 68 % humidity.', status: 'ok', context } });
    }
    return route.fulfill({ json: { contract, status: 'ok', answer: 'Terrain is available in Explore Map.',
      actions: [{ type: 'show_layer', layer_id: 'dem' }] } });
  });
  await page.getByRole('button', { name: 'Open GeoAI' }).click();
  const panel = page.getByRole('complementary', { name: 'GeoAI assistant' });
  await panel.getByRole('textbox', { name: 'Ask GeoAI' }).fill('How is the weather tmrw?');
  await panel.getByRole('button', { name: 'Send question' }).click();
  await expect(panel.getByText(/Tomorrow · 18 °C/)).toBeVisible();
  await panel.getByRole('textbox', { name: 'Ask GeoAI' }).fill('And humidity?');
  await panel.getByRole('button', { name: 'Send question' }).click();
  await expect(panel.getByText(/68 % humidity/)).toBeVisible();
  await panel.getByRole('textbox', { name: 'Ask GeoAI' }).fill('Show terrain');
  await panel.getByRole('button', { name: 'Send question' }).click();
  await expect(page).toHaveURL(/#\/explore-map$/);
  await expect(page.getByAltText('Terrain elevation model')).toBeAttached();
});

test('renders Markdown lists and tables, and rejects legacy GeoAI replies', async ({ page }) => {
  let call = 0;
  await page.route('**/api/environment/geoai', route => {
    if (++call === 1) return route.fulfill({ json: { status: 'ok', answer: '## Irrelevant wildfire methodology' } });
    return route.fulfill({ json: { contract, status: 'ok',
      answer: '## Population\\n\\n- **Verified commune**\\n\\n| Commune | People |\\n| --- | ---: |\\n| Bni Makada | 567,326 |' } });
  });
  await page.goto('/#/analytics');
  await page.getByRole('button', { name: 'Open GeoAI' }).click();
  const assistant = page.getByRole('complementary', { name: 'GeoAI assistant' });
  await assistant.getByRole('textbox', { name: 'Ask GeoAI' }).fill('How is the weather tmrw?');
  await assistant.getByRole('button', { name: 'Send question' }).click();
  await expect(assistant.getByText(/older or incompatible FastAPI process/)).toBeVisible();
  await expect(assistant.getByText(/Irrelevant wildfire/)).toHaveCount(0);
  await assistant.getByRole('textbox', { name: 'Ask GeoAI' }).fill('Population comparison');
  await assistant.getByRole('button', { name: 'Send question' }).click();
  await expect(assistant.getByRole('heading', { name: 'Population', exact: true })).toBeVisible();
  await expect(assistant.getByRole('listitem')).toContainText('Verified commune');
  await expect(assistant.getByRole('cell', { name: '567,326' })).toBeVisible();
});

test('applies the full GeoAI batch and blocks partially invalid actions', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/environment/status', route => route.fulfill({ json: {
    contract, state: 'active', model: 'qwen2.5:1.5b',
  } }));
  await page.route('**/api/environment/geoai', route => {
    const payload = route.request().postDataJSON();
    if (++calls === 1) return route.fulfill({ json: { contract, status: 'ok', answer: 'Opening map.', actions: [
      { type: 'show_layer', layer_id: 'dem' }, { type: 'show_layer', layer_id: 'unknown' },
    ] } });
    expect(payload.context).toBeNull();
    return route.fulfill({ json: { contract, status: 'ok', answer: 'Opening map.', actions: [
      { type: 'select_commune', commune_code: code }, { type: 'hide_layer', layer_id: 'rivers' },
      { type: 'show_layer', layer_id: 'dem' }, { type: 'show_layer', layer_id: 'rivers' },
    ] } });
  });
  await page.goto('/#/forecasts');
  await page.getByRole('button', { name: 'Open GeoAI' }).click();
  const panel = page.getByRole('complementary', { name: 'GeoAI assistant' });
  await expect(panel.getByText('Model active', { exact: true })).toBeVisible();
  await panel.getByRole('textbox', { name: 'Ask GeoAI' }).fill('Show both layers');
  await panel.getByRole('button', { name: 'Send question' }).click();
  await expect(panel.getByText('The requested view changes could not be validated.')).toBeVisible();
  await expect(page).toHaveURL(/#\/forecasts$/);
  await panel.getByRole('button', { name: 'New GeoAI conversation' }).click();
  await panel.getByRole('textbox', { name: 'Ask GeoAI' }).fill('Apply the verified batch');
  await panel.getByRole('button', { name: 'Send question' }).click();
  await expect(page).toHaveURL(/#\/explore-map$/);
  await expect(page.getByRole('combobox', {
    name: 'Find a commune in Tangier'
  })).toHaveValue('Gueznaia');
  await expect(panel.getByText('Map or chart updated', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Close GeoAI' }).click();
  await expect(page.getByRole('complementary', { name: 'Gueznaia' })).toBeVisible();
  await expect(page.getByAltText('Terrain elevation model')).toBeAttached();
  await expect(page.locator('.map-river-pane path')).toHaveCount(1);
});
