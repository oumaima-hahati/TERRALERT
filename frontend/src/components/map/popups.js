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
    ['Source', props.source || 'Not available'],
  ];

  return popupContent('MERIT reach', rows);
}
