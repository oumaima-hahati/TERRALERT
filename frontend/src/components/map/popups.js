export function numericValue(value) {
  if (typeof value === 'string' && value.trim() !== '') value = Number(value);
  return Number.isFinite(value) ? value : null;
}

export function formatValue(value, decimals = 2, unit = '') {
  const number = numericValue(value);
  return number === null
    ? 'Not available'
    : number.toLocaleString('en-US', { maximumFractionDigits: decimals }) + (unit ? ' ' + unit : '');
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

export function riverPopup(props) {
  const rows = [
    ['Reach ID', props.linkno == null ? 'Not available' : String(props.linkno)],
    ['Stream order', formatValue(props.stream_order, 0)],
    ['Length', formatValue(props.length_km, 3, 'km')],
  ];

  return popupContent('MERIT reach', rows);
}

const facilityNames = { school: 'School', hospital: 'Hospital', clinic: 'Clinic', fire_station: 'Fire station' };

export function overlayPopup(layer, props) {
  if (layer === 'watersheds') return popupContent('Watershed boundary', [['Status', 'Provisional']]);
  if (layer === 'facilities') return popupContent(props.name || facilityNames[props.kind], [['Facility', facilityNames[props.kind]]]);
  const observed = new Date(props.detected_at);
  return popupContent('Satellite thermal detection', [
    ['Detected', observed.toLocaleString('en-GB', { timeZone: 'UTC' }) + ' UTC'],
    ['Satellite', props.satellite || 'Not available'],
    ['Fire radiative power', formatValue(props.frp_mw, 1, 'MW')],
    ['Confidence', props.confidence_label || formatValue(props.confidence_pct, 0, '%')],
  ]);
}
