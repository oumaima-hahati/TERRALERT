const missing = 'Not available';

function formatValue(value, decimals = 2, unit = '') {
  if (value === null || value === undefined || value === '') return missing;
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('en-US', { maximumFractionDigits: decimals }) + unit
    : missing;
}

function popupContent(title, rows) {
  const container = document.createElement('div');
  container.className = 'map-popup';

  const heading = document.createElement('h3');
  heading.textContent = title;
  container.appendChild(heading);

  const list = document.createElement('dl');
  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    list.append(term, description);
  }
  container.appendChild(list);
  return container;
}

export function communePopup(props) {
  return popupContent(props.commune_name || 'Commune', [
    ['Population', formatValue(props.population, 0)],
    ['Area', formatValue(props.area, 2, ' km²')],
    ['Population density', formatValue(props.population_density, 2, ' /km²')],
    ['Average elevation', formatValue(props.avg_elevation, 2, ' m')],
    ['Average slope', formatValue(props.avg_slope, 2, '°')],
    ['River network', formatValue(props.river_length, 2, ' km')],
    ['Drainage density', formatValue(props.drainage_density, 3, ' km/km²')],
    ['Urban coverage', formatValue(props.urban_coverage, 2, '%')],
    ['Tree coverage', formatValue(props.tree_coverage, 2, '%')],
    ['Vegetation coverage', formatValue(props.vegetation_coverage, 2, '%')],
    ['Hazard assessment', 'Data pending'],
  ]);
}

export function riverPopup(props) {
  const rows = [['Length', formatValue(props.length_km, 3, ' km')]];
  if (props.fclass?.trim()) rows.push(['Classification', props.fclass]);
  if (props.stream_type?.trim()) rows.push(['Stream type', props.stream_type]);
  if (props.osm_id) rows.push(['OSM ID', props.osm_id]);
  return popupContent(props.name?.trim() || 'River segment', rows);
}
