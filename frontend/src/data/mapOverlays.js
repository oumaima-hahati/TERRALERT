import manifest from '../assets/gis/manifest.json';
import elevation from '../assets/gis/elevation.png?url';
import slope from '../assets/gis/slope.png?url';
import riverDistance from '../assets/gis/river-distance.png?url';
import mfd from '../assets/gis/mfd.png?url';


import landcover from '../assets/gis/landcover.png?url';
import urbanLandcover from '../assets/gis/urban-landcover.png?url';
import treeCover from '../assets/gis/tree-cover.png?url';
import vegetationCover from '../assets/gis/vegetation-cover.png?url';

export const rasters = Object.fromEntries(Object.entries({
  elevation, slope, 'river-distance': riverDistance, mfd,
  landcover,
  'urban-landcover': urbanLandcover,
  'tree-cover': treeCover,
  'vegetation-cover': vegetationCover,
}).map(([id, url]) => {
  const { bounds, breaks, unit, colors, categories } = manifest[id];
  return [id, { url, bounds, breaks, unit, colors, categories }];
}));

export const vectors = {
  watersheds: {
    load: () => import('../assets/gis/watersheds.geojson?raw').then(payload => JSON.parse(payload.default)),
    color: '#a6632b', symbol: 'line',
  },
  facilities: {
    load: () => import('../assets/gis/facilities.geojson?raw').then(payload => JSON.parse(payload.default)),
    color: '#5f58a6',
    attribution: 'Facilities © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  },
  'fire-archive': {
    load: () => import('../assets/gis/fire-archive.geojson?raw').then(payload => JSON.parse(payload.default)),
    color: '#b44a27',
    attribution: 'Historical thermal detections · <a href="https://firms.modaps.eosdis.nasa.gov/">NASA FIRMS</a>',
  },
  firms: {
    color: '#c0332b',
    attribution: 'Recent thermal detections · <a href="https://firms.modaps.eosdis.nasa.gov/">NASA FIRMS</a>',
  },
};
