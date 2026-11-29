import { expect, test } from '@playwright/test';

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
  '/api/health': { status: 'ok' },
  '/api/db-health': { status: 'ok', postgis_version: 'contract fixture' },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: api[new URL(route.request().url()).pathname] }));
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
  await expect(inspector.getByText(code, { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.getByRole('link', { name: 'Gueznaia profile' }).click();
  await expect(inspector).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const geoAi = page.getByRole('complementary', { name: 'GeoAI' });
  await page.locator('.header-actions').getByRole('button', { name: 'Open GeoAI' }).click();
  await expect(geoAi.getByText('Tangier — 11 monitored communes', { exact: true })).toBeVisible();
  await geoAi.getByRole('button', { name: 'MERIT drainage' }).click();
  await expect(geoAi.getByText('15.34 km', { exact: true })).toBeVisible();
  await expect(geoAi.getByText('Source · Final commune indicators · Gueznaia')).toBeVisible();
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
  await layers.getByRole('slider', { name: 'Opacity for MERIT Hydro–Vector' }).press('Home');
  await expect(riverPane).toHaveCSS('opacity', '0');
  await layers.getByRole('slider', { name: 'Opacity for MERIT Hydro–Vector' }).press('End');
  await expect(riverPane).toHaveCSS('opacity', '1');

  await layers.getByRole('button', { name: 'Catalog' }).click();
  await layers.getByRole('button', { name: /Flood predictions Unavailable/ }).click();
  await expect(layers.getByText('A map layer for this product has yet to be published.')).toBeVisible();
  await layers.getByRole('checkbox', { name: 'Show Drainage density' }).check();
  await expect(page.locator('.map-indicator-pane path')).toHaveCount(1);
  await layers.getByRole('checkbox', { name: 'Show Maximum stream order' }).check();
  await expect(layers.getByRole('checkbox', { name: 'Show Drainage density' })).not.toBeChecked();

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
  await layers.getByRole('checkbox', { name: 'Show Heatwave exposure' }).check();
  await expect(layers.getByText(/Independent station validation is pending/)).toBeVisible();
  await layers.getByRole('button', { name: 'Close layers' }).click();
  const legend = page.getByRole('complementary', { name: 'Map legend' });
  await expect(legend.getByText('39,815,524 person-days', { exact: true })).toBeVisible();
  await expect(page.locator('.map-indicator-pane path')).toHaveCount(1);

  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill(code);
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  await expect(inspector.getByText('39,815,524 person-days', { exact: true })).toBeVisible();
  await expect(inspector.getByText('449 days', { exact: true })).toBeVisible();
  await expect(inspector.getByText('88,676 people', { exact: true })).toBeVisible();
});

test('shows MERIT reach identifier, stream order, length and source in the river popup', async ({ page }) => {
  await page.goto('/#/explore-map');
  const reach = page.locator('.map-river-pane path');
  await expect(reach).toHaveCount(1);
  await reach.dispatchEvent('click', { bubbles: true, clientX: 560, clientY: 390 });
  const popup = page.locator('.leaflet-popup');
  await expect(popup.getByRole('heading', { name: 'MERIT reach' })).toBeVisible();
  await expect(popup.getByText('123', { exact: true })).toBeVisible();
  await expect(popup.getByText('Stream order')).toBeVisible();
  await expect(popup.getByText('4.25 km')).toBeVisible();
  await expect(popup.getByText('MERIT Hydro-Vector F6')).toBeVisible();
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

  const metrics = [
    ['Population', '88,673 people'], ['Population density', '1,315 people/km²'],
    ['Mean elevation', '37.21 m'], ['Mean slope', '5.01 °'], ['Urban land cover', '12.82 %'],
    ['Tree cover', '18.29 %'], ['Vegetation cover', '72.11 %'], ['Drainage density', '0.228 km/km²'],
    ['Mean distance to rivers', '1,119 m'], ['Maximum stream order', '6'],
    ['Mean MFD contributing area', '2.294 km²'], ['Median MFD contributing area', '0.00184 km²'],
    ['95th-percentile MFD contributing area', '0.2014 km²'], ['99th-percentile MFD contributing area', '9.3715 km²'],
    ['MFD valid pixel coverage', '99.5 %'], ['Maximum MFD contributing area', '651.66 km²'],
  ];
  const legend = page.locator('.map-legend');
  for (const [label, value] of metrics) {
    await layers.getByRole('checkbox', { name: 'Show ' + label, exact: true }).check();
    await expect(legend.getByText(value, { exact: true })).toBeAttached();
  }
  await expect(layers.getByRole('button', { name: 'Maximum MFD contributing area Provisional' })).toBeVisible();
  await expect(layers.getByText(/localized artifacts/)).toBeVisible();
  await layers.getByRole('button', { name: 'Close layers' }).click();
  await expect(legend.getByText('651.66 km²', { exact: true })).toBeVisible();

  const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
  await search.fill(code);
  await search.press('Enter');
  const inspector = page.getByRole('complementary', { name: 'Gueznaia' });
  for (const [, value] of metrics) await expect(inspector.getByText(value, { exact: true })).toBeVisible();
});

for (const { fields, section, provenance } of [
  {
    fields: [['Historical cold-wave days', '490 days'], ['Historical cold-wave events', '108 events'],
      ['Historical cold-wave day share', '5.37 %']],
    section: 'Cold-wave indicators · 2001–2025', provenance: /Independent station validation is pending/,
  },
  {
    fields: [['Historical mean FWI', '11.113'], ['Historical maximum FWI', '74.449'],
      ['Historical high-or-higher FWI days', '1,941 days'], ['Historical high-or-higher FWI day share', '21.33 %'],
      ['Historical extreme FWI days', '36 days']],
    section: 'Wildfire FWI baseline · 2001–2025', provenance: /previous-day rainfall approximation/,
  },
]) {
  test(`maps and inspects ${section}`, async ({ page }) => {
    await page.goto('/#/explore-map');
    const layers = page.getByRole('complementary', { name: 'Layers' });
    if (!(await layers.isVisible())) await page.getByRole('button', { name: 'Show layers' }).click();
    await layers.getByRole('button', { name: 'Catalog' }).click();
    for (const [label, value] of fields) {
      await layers.getByRole('checkbox', { name: 'Show ' + label, exact: true }).check();
      await expect(page.locator('.map-legend').getByText(value, { exact: true })).toBeAttached();
    }
    await expect(layers.getByText(provenance)).toBeVisible();
    await layers.getByRole('button', { name: 'Close layers' }).click();
    await expect(page.locator('.map-indicator-pane path')).toHaveCount(1);

    const search = page.getByRole('combobox', { name: 'Find a commune in Tangier' });
    await search.fill(code);
    await search.press('Enter');
    const inspector = page.getByRole('region', { name: section });
    for (const [, value] of fields) await expect(inspector.getByText(value, { exact: true })).toBeVisible();
  });
}
