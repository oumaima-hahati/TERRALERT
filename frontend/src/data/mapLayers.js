const communeSource = 'TERRALERT official commune boundaries';
const meritSource = 'MERIT Hydro–Vector F6';
const profileSource = 'TERRALERT final commune indicators';
const notPublished = 'A map layer for this product has yet to be published.';
const rasterPending = 'The source raster is available to the project team. A published map layer is pending.';
const archivePending = 'The historical archive needs a published map layer.';

const floodDocs = 'https://github.com/oumaima-hahati/TERRALERT/blob/667592c/database/postgis/';
const scientificDocs = 'https://github.com/oumaima-hahati/TERRALERT/blob/667592c/docs/';

const metric = (id, label, field, unit, decimals = 2, options = {}) => ({
  id, label, field, unit, decimals, dataset: 'profiles', status: 'Operational',
  source: profileSource, href: floodDocs + 'README.md', ...options,
});
const overlay = (id, label, type, key, status = 'Operational') => ({ id, label, [type]: key, status });
const pending = (id, label, status, source, detail = notPublished) => ({
  id, label, status, source, detail,
});
const landCover = {
  detail: 'Published commune land-cover percentage. The source class mapping is pending independent verification.',
};
const merit = { source: profileSource + ' · ' + meritSource, href: floodDocs + 'MERIT_MFD_UPDATE.md' };
const mfd = {
  ...merit, status: 'Provisional', source: profileSource + ' · GRASS r.watershed MFD',
  detail: 'Estimated upstream land area draining toward locations in each commune, using the Multiple Flow Direction (MFD) method. The product has localized artifacts and uncertain upstream coverage.',
  legendLabel: 'Contributing area range',
};
const coldwave = {
  dataset: 'coldwave', status: 'Historical', source: 'TERRALERT cold-wave GIS product · NASA POWER',
  detail: '2001–2025 commune summaries. Internal consistency QA passed. Independent station validation is pending.',
  href: scientificDocs + 'WEATHER_EXTREMES_QA.md',
};
const fwi = {
  dataset: 'fwi', status: 'Provisional', source: 'Historical FWI · NASA POWER and CHIRPS v3',
  detail: '2001–2025 retrospective baseline with a previous-day rainfall approximation. Independent station calibration is pending.',
  href: scientificDocs + 'WILDFIRE_FWI_FINAL_VALIDATION.md',
};

export const territoryLayers = [
  metric('population', 'Population', 'population', 'people', 0,
    { detail: 'Population in the authoritative combined indicator snapshot. Reference year is unconfirmed.' }),
  metric('population-density', 'Population density', 'population_density', 'people/km²', 0,
    { detail: 'Population per square kilometre of commune area in the authoritative combined snapshot.' }),
  metric('elevation', 'Average altitude', 'avg_elevation', 'm', 2,
    { detail: 'Average height of the land above sea level, from the terrain elevation model.' }),
  metric('slope', 'Average terrain steepness', 'avg_slope', '°', 2,
    { detail: 'Average steepness of the terrain, in degrees.' }),
  metric('land-cover', 'Urban land cover (%)', 'urban_coverage', '%', 2, landCover),
  metric('tree-cover', 'Tree cover (%)', 'tree_coverage', '%', 2, landCover),
  metric('vegetation', 'Vegetation cover (%)', 'vegetation_coverage', '%', 2, landCover),
];

export const drainageLayers = [
  metric('drainage-density', 'River network density', 'drainage_density', 'km/km²', 3,
    { ...merit, detail: 'Total mapped river and stream length per square kilometre. Higher values indicate a denser mapped network.' }),
  metric('distance-to-rivers', 'Average distance to rivers', 'distance_to_river_mean', 'm', 0,
    { ...merit, detail: 'Mean distance from commune pixels to the MERIT Hydro–Vector network.' }),
  metric('stream-order', 'Highest river branching order (Strahler)', 'stream_order_max', '', 0,
    { ...merit, discrete: true, detail: 'Maximum Strahler order of reaches intersecting the commune. Souani has no mapped reach and its order is unavailable.' }),
];

export const mfdLayers = [
  metric('mfd', 'Average upstream water collection area (MFD)', 'mfd_mean_km2', 'km²', 4, mfd),
  metric('mfd-median', 'Median upstream water collection area (MFD)', 'mfd_median_km2', 'km²', 6, mfd),
  metric('mfd-p95', '95th percentile of upstream water collection area (MFD)', 'mfd_p95_km2', 'km²', 4, mfd),
  metric('mfd-p99', '99th percentile of upstream water collection area (MFD)', 'mfd_p99_km2', 'km²', 4, mfd),
  metric('mfd-max', 'Largest upstream water collection area (MFD)', 'mfd_max_km2', 'km²', 2, mfd),
  metric('mfd-coverage', 'Upstream area data coverage (MFD)', 'mfd_valid_pct', '%', 2, {
    ...mfd, detail: 'Share of commune pixels with valid MFD values. Measures data completeness.',
    legendLabel: 'Coverage range',
  }),
];

const coldwaveLayers = [
  metric('coldwave', 'Cold-wave days (2001–2025)', 'coldwave_days', 'days', 0, coldwave),
  metric('coldwave-events', 'Historical cold-wave events', 'coldwave_events', 'events', 0, coldwave),
  metric('coldwave-share', 'Historical cold-wave day share', 'coldwave_pct', '%', 2, coldwave),
];

const fwiLayers = [
  metric('fwi-history', 'Average historical fire danger index (FWI)', 'fwi_mean', '', 3,
    { ...fwi, legendLabel: 'Unitless FWI index' }),
  metric('fwi-max', 'Highest historical fire danger index (FWI)', 'fwi_max', '', 3,
    { ...fwi, legendLabel: 'Unitless FWI index' }),
  metric('fwi-high-days', 'Past days with high or higher fire danger', 'high_days', 'days', 0, fwi),
  metric('fwi-high-share', 'Share of past days with high or higher fire danger', 'high_pct', '%', 2, fwi),
  metric('fwi-extreme-days', 'Past days with extreme fire danger', 'extreme_days', 'days', 0, fwi),
];

const completeLayerGroups = [
  {
    label: 'Reference',
    layers: [
      {
        id: 'communes', label: 'Commune boundaries', dataset: 'communes',
        status: 'Operational', source: communeSource,
        detail: 'Official boundaries for the 11 monitored communes of Tangier.',
      },
      overlay('watersheds', 'Drainage basin boundaries', 'vector', 'watersheds', 'Provisional'),
      overlay('infrastructure', 'Mapped critical facilities', 'vector', 'facilities'),
    ],
  },
  {
    label: 'People and terrain',
    layers: [
      ...territoryLayers.filter(l=>!['population','population-density'].includes(l.id)),
      overlay('dem', 'Terrain elevation model', 'raster', 'elevation', 'Verified GIS'),
      overlay('slope-raster', 'Terrain steepness (map)', 'raster', 'slope', 'Verified GIS'),
      overlay('land-cover-raster', 'Land-cover types', 'raster', 'landcover', 'Provisional'),
      overlay('urban-raster', 'Built-up areas', 'raster', 'urban-landcover', 'Provisional'),
      overlay('tree-raster', 'Tree-covered areas', 'raster', 'tree-cover', 'Provisional'),
      overlay('vegetation-raster', 'Vegetation distribution', 'raster', 'vegetation-cover', 'Provisional'),
      metric('hcp-establishments','Economic establishments','establishments','establishments',0,{dataset:'hcp',source:'HCP CEE 2023-2024'}),
      metric('hcp-vulnerability','Social vulnerability','vulnerability','points',1,{dataset:'hcp',source:'TERRALERT / HCP RGPH 2024',detail:'Experimental CRITIC relative social vulnerability score, not a hazard probability or official HCP index.'}),
    ],
  },
  {
    label: 'Rivers and water flow',
    layers: [
      {
        id: 'rivers', label: 'River and stream network (MERIT)', dataset: 'rivers',
        status: 'Operational', source: meritSource,
        detail: 'Clipped to the 11 monitored communes of Tangier. Select a reach for its identifier, order and length.',
        href: 'https://doi.org/10.6084/m9.figshare.13256744.v1',
      },
      ...drainageLayers,
      overlay('river-distance-raster', 'Distance to rivers', 'raster', 'river-distance'),
      ...mfdLayers,
      overlay('mfd-raster', 'Upstream water collection area (map)', 'raster', 'mfd', 'Provisional'),
    ],
  },
  {
    label: 'Observations',
    layers: [
      pending('flood-observations', 'Historical flood observations', 'Unavailable', 'Shared flood event inventory', archivePending),
      overlay('wildfire-observations', 'Past heat sources detected by satellite', 'vector', 'fire-archive', 'Historical'),
      { ...overlay('firms', 'Recent heat sources detected by satellite', 'vector', 'firms'), dataset: 'liveFires' },
    ],
  },
  {
    label: 'Weather history',
    layers: [
      metric('historic-rainfall', 'Historical rainfall total', 'rainfall_mm', 'mm', 1, { dataset: 'weather', status: 'Historical' }),
      metric('historic-temperature', 'Historical mean temperature', 'temperature_mean_c', '°C', 1, { dataset: 'weather', status: 'Historical' }),
      metric('historic-humidity', 'Historical mean humidity', 'humidity_pct', '%', 1, { dataset: 'weather', status: 'Historical' }),
      metric('historic-wind', 'Historical mean wind speed', 'wind_speed_kmh', 'km/h', 1, { dataset: 'weather', status: 'Historical' }),
      metric('weather-anomalies', 'Share of days flagged as unusual', 'anomaly_share', '%', 1, { dataset: 'anomalies', status: 'Historical model' }),
      metric('weather-anomaly-score', 'Lowest weather anomaly score', 'anomaly_min_score', 'score', 3, { dataset: 'anomalies', status: 'Historical model' }),
    ],
  },
  {
    label: 'Hazard products',
    layers: [
      ...fwiLayers,
      pending('fwi-forecast', 'Fire danger index forecast (FWI)', 'Provisional', 'Open-Meteo FWI pipeline'),
      {
        id: 'heatwave', label: 'Heatwave exposure (2001–2025)', dataset: 'heatwave',
        field: 'potential_person_days_2024', unit: 'person-days', decimals: 0, status: 'Historical',
        source: 'TERRALERT heatwave GIS product · NASA POWER · HCP RGPH 2024',
        detail: 'Potential area-wide exposure for 2001–2025 using the 2024 population. Internal consistency QA passed. Independent station validation is pending.',
        legendLabel: 'Potential exposure',
        href: 'https://github.com/oumaima-hahati/TERRALERT/pull/27',
      },
      ...coldwaveLayers,
    ],
  },
  {
    label: 'Future products',
    layers: [
      pending('flood-susceptibility', 'Flood susceptibility', 'Unavailable', 'Flood modelling'),
      pending('flood-predictions', 'Flood predictions', 'Unavailable', 'Flood modelling'),
      pending('sentinel-2', 'Sentinel-2 products', 'Unavailable', 'Sentinel-2'),
    ],
  },
];

export const historicalProfiles = {
  weather: {
    title: 'Historical weather',
    fields: [
      { label: 'Mean temperature', field: 'temperature_mean_c', decimals: 1, unit: '°C' },
      { label: 'Total rainfall', field: 'rainfall_mm', decimals: 1, unit: 'mm' },
      { label: 'Mean humidity', field: 'humidity_pct', decimals: 1, unit: '%' },
      { label: 'Mean wind speed', field: 'wind_speed_kmh', decimals: 1, unit: 'km/h' },
      { label: 'Days covered', field: 'covered_days', decimals: 0, unit: 'days' },
    ],
  },
  anomalies: {
    title: 'Weather anomalies · Isolation Forest', status: 'Historical model',
    fields: [
      { label: 'Days flagged as unusual', field: 'anomaly_days', decimals: 0, unit: 'days' },
      { label: 'Share flagged as unusual', field: 'anomaly_share', decimals: 1, unit: '%' },
      { label: 'Lowest score', field: 'anomaly_min_score', decimals: 3, unit: '' },
      { label: 'Days scored', field: 'covered_days', decimals: 0, unit: 'days' },
    ],
  },
  heatwave: {
    title: 'Heatwave exposure · 2001–2025',
    source: 'Historical research · NASA POWER and HCP RGPH 2024',
    fields: [
      { label: 'Potential exposure', field: 'potential_person_days_2024', decimals: 0, unit: 'person-days' },
      { label: 'Heatwave days', field: 'heatwave_days', decimals: 0, unit: 'days' },
      { label: 'Population reference · 2024', field: 'population_2024', decimals: 0, unit: 'people' },
    ],
  },
  coldwave: {
    title: 'Cold-wave indicators · 2001–2025',
    source: coldwave.source,
    fields: [
      ...coldwaveLayers,
      { label: 'Mean elevation in cold-wave product', field: 'elevation_mean_m', decimals: 2, unit: 'm' },
      { label: 'DEM coverage', field: 'dem_coverage_pct', decimals: 2, unit: '%' },
    ],
  },
  fwi: {
    title: 'Wildfire FWI baseline · 2001–2025',
    provisional: true,
    source: 'Provisional historical research · NASA POWER and CHIRPS v3',
    fields: [
      ...fwiLayers,
      { label: 'FWI days with records', field: 'fwi_days', decimals: 0, unit: 'days' },
    ],
  },
};


const hiddenMapLayerIds = new Set([
  'coldwave-events',
  'elevation',
  'slope',
  'land-cover',
  'tree-cover',
  'vegetation',
  'distance-to-rivers',
  'stream-order',
  'mfd',
  'mfd-median',
  'mfd-p95',
  'mfd-p99',
  'mfd-max',
  'mfd-coverage',
  'weather-anomalies',
  'weather-anomaly-score',
  'fwi-history',
  'fwi-max',
  'fwi-high-days',
  'fwi-high-share',
  'fwi-extreme-days',
  'coldwave-share',
]);

export const layerGroups = completeLayerGroups
  .filter(group => group.label !== 'Observations')
  .map(group => ({
    ...group,
    layers: group.layers.filter(
      layer => !hiddenMapLayerIds.has(layer.id)
    ),
  }))
  .filter(group => group.layers.length);

export const advancedLayerGroups = completeLayerGroups
  .map(group => ({
    ...group,
    label: 'Advanced: ' + group.label,
    layers: group.layers.filter(layer =>
      (group.label === 'Observations' || hiddenMapLayerIds.has(layer.id)) &&
      (layer.dataset || layer.raster || layer.vector)
    ),
  }))
  .filter(group => group.layers.length);

export const mapLayers = [...layerGroups, ...advancedLayerGroups].flatMap(
  ({ layers }) => layers
);

export const layerById = Object.fromEntries(mapLayers.map(layer => [layer.id, layer]));

export const basemaps = [
  {
    id: 'topographic',
    label: 'Topographic',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles © <a href="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer" title="Basemap source and full provider credits">Esri and contributors</a>',
  },
  {
    id: 'street',
    label: 'Street',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  },
];
