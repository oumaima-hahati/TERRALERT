export const floodScoreClasses = [
  { label: 'Very low', min: 0, max: 0.2, color: '#2ca25f' },
  { label: 'Low', min: 0.2, max: 0.4, color: '#99d594' },
  { label: 'Medium', min: 0.4, max: 0.6, color: '#e9cc45' },
  { label: 'High', min: 0.6, max: 0.8, color: '#f28e2b' },
  { label: 'Very high', min: 0.8, max: 1, color: '#d73027' },
];

export function floodScoreClass(score) {
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    return {
      label: 'Unavailable',
      color: '#777b83',
    };
  }

  return floodScoreClasses[
    Math.min(4, Math.floor(score * 5))
  ];
}

export function floodScoreColor(score) {
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    return '#777b83';
  }

  const stops = [
    '#2ca25f',
    '#99d594',
    '#e9cc45',
    '#f28e2b',
    '#d73027',
  ];

  const position = score * (stops.length - 1);
  const i = Math.floor(position);
  const j = Math.min(i + 1, stops.length - 1);
  const t = position - i;

  const rgb = color => [1, 3, 5].map(
    k => parseInt(color.slice(k, k + 2), 16)
  );

  const a = rgb(stops[i]);
  const b = rgb(stops[j]);

  const channels = a.map(
    (value, k) => Math.round(value + (b[k] - value) * t)
  );

  return `rgb(${channels.join(',')})`;
}
