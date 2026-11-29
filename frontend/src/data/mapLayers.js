const communeSource = 'TERRALERT official commune boundaries';
const meritSource = 'MERIT Hydro–Vector F6';
const profileSource = 'TERRALERT final commune indicators';
const notPublished = 'A map layer for this product has yet to be published.';
const rasterPending = 'The source raster is available to the project team. A published map layer is pending.';
const archivePending = 'The historical archive needs a published map layer.';

const metric = (id, label, field, unit, decimals = 2) => ({
  id, label, field, unit, decimals, dataset: 'profiles', status: 'Operational',
  source: profileSource, detail: 'Commune-level summary for the monitored communes of Tangier.',
});
const pending = (id, label, status, source, detail = notPublished) => ({
  id, label, status, source, detail,
});

export const layerGroups = [
  {
    label: 'Reference',
    layers: [
      {
        id: 'communes', label: 'Commune boundaries', dataset: 'communes',
        status: 'Operational', source: communeSource,
        detail: 'Official boundaries for the 11 monitored communes of Tangier.',
      },
      pending('watersheds', 'Watershed boundaries', 'Unavailable', 'Shared GIS inventory'),
      pending('infrastructure', 'Critical infrastructure', 'Unavailable', 'Shared GIS inventory'),
    ],
  },
  {
    label: 'People and terrain',
    layers: [
      metric('population', 'Population', 'population', 'people', 0),
      metric('population-density', 'Population density', 'population_density', 'people/km²', 0),
      metric('elevation', 'Mean elevation', 'avg_elevation', 'm'),
      metric('slope', 'Mean slope', 'avg_slope', '°'),
      metric('land-cover', 'Urban land cover', 'urban_coverage', '%'),
      metric('vegetation', 'Vegetation cover', 'vegetation_coverage', '%'),
      pending('dem', 'DEM, elevation and slope rasters', 'Unavailable', 'Shared terrain rasters', rasterPending),
      pending('land-cover-raster', 'Land cover and vegetation rasters', 'Unavailable', 'Shared land-cover rasters', rasterPending),
    ],
  },
  {
    label: 'Drainage',
    layers: [
      {
        id: 'rivers', label: 'MERIT Hydro–Vector', dataset: 'rivers',
        status: 'Operational', source: meritSource,
        detail: 'Clipped to the 11 monitored communes of Tangier. Select a reach for its identifier, order and length.',
        href: 'https://doi.org/10.6084/m9.figshare.13256744.v1',
      },
      metric('drainage-density', 'Drainage density', 'drainage_density', 'km/km²', 3),
      metric('distance-to-rivers', 'Mean distance to rivers', 'distance_to_river_mean', 'm', 0),
      metric('stream-order', 'Maximum stream order', 'stream_order_max', '', 0),
      pending('mfd', 'MFD flow accumulation', 'Provisional', profileSource,
        'Provisional upstream-area statistics appear in commune profiles. The raster is pending publication.'),
    ],
  },
  {
    label: 'Observations',
    layers: [
      pending('flood-observations', 'Historical flood observations', 'Unavailable', 'Shared flood event inventory', archivePending),
      pending('wildfire-observations', 'Historical wildfire observations', 'Unavailable', 'Shared wildfire event inventory', archivePending),
    ],
  },
  {
    label: 'Hazard products',
    layers: [
      pending('fwi-history', 'Wildfire FWI baseline', 'Historical', 'NASA POWER and CHIRPS FWI summary'),
      pending('fwi-forecast', 'Wildfire FWI forecast', 'Provisional', 'Open-Meteo FWI pipeline'),
      {
        id: 'heatwave', label: 'Heatwave exposure', dataset: 'heatwave',
        field: 'potential_person_days_2024', unit: 'person-days', decimals: 0, status: 'Historical',
        source: 'TERRALERT heatwave GIS product · NASA POWER · HCP RGPH 2024',
        detail: 'Potential area-wide exposure for 2001–2025 using the 2024 population. Internal consistency QA passed. Independent station validation is pending.',
        legendLabel: 'Potential exposure',
        href: 'https://github.com/oumaima-hahati/TERRALERT/pull/27',
      },
      pending('coldwave', 'Cold-wave indicators', 'Historical', 'TERRALERT cold-wave elevation layer'),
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

export const mapLayers = layerGroups.flatMap(({ layers }) => layers);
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
