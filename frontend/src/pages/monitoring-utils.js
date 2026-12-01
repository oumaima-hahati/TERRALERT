export const number = (value, places = 2) => Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : null;

export function utcDay(date) {
  return new Date(date + 'T00:00:00Z');
}

export function monthEnd(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function aggregateObservations(rows, period, field) {
  if (period === 'daily') return rows.map(row => [row.date, number(row[field])]);
  const bins = new Map();
  for (const row of rows) {
    const [year, month] = row.date.split('-').map(Number);
    const season = month === 12 || month < 3 ? 'DJF' : month < 6 ? 'MAM' : month < 9 ? 'JJA' : 'SON';
    const seasonYear = year + Number(month === 12);
    const key = period === 'annual' ? String(year) : period === 'seasonal' ? seasonYear + ' ' + season : row.date.slice(0, 7);
    if (!bins.has(key)) bins.set(key, { values: [], year, month, season, seasonYear });
    if (Number.isFinite(row[field])) bins.get(key).values.push(row[field]);
  }
  return Array.from(bins, ([key, { values, year, month, season, seasonYear }]) => {
    let days = monthEnd(year, month);
    if (period === 'annual') days = 365 + Number(monthEnd(year, 2) === 29);
    if (period === 'seasonal') {
      days = { DJF: 62 + monthEnd(seasonYear, 2), MAM: 92, JJA: 92, SON: 91 }[season];
    }
    // Only publish a rainfall total when every day in the bucket has a measurement.
    const sum = values.reduce((total, item) => total + item, 0);
    return [key, !values.length || field === 'rainfall_mm' && values.length !== days ? null :
      number(field === 'rainfall_mm' ? sum : field === 'temperature_min_c' ? Math.min(...values) :
        field === 'temperature_max_c' ? Math.max(...values) : sum / values.length)];
  }).sort(([a], [b]) => a.localeCompare(b));
}

export function exportCsv(name, headers, rows) {
  const encode = value => {
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : String(value ?? '');
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const records = [headers, ...rows].map(row => row.map(encode).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([records], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
