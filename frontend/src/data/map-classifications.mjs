// Descriptive cartographic classes, not scientific hazard thresholds.
const blue = ['#dbeafe', '#9ec5e8', '#649acb', '#326caa', '#153f78'];
const green = ['#e2efe8', '#b3d6c4', '#77b69a', '#3e8b70', '#1b5845'];
const slate = ['#e2e8f0', '#becddd', '#899fb6', '#58738e', '#304c69'];
export const missingColor = '#949ca6';
const fixed = (breaks, colors = blue, domain = [0, Infinity], method = 'fixed') => ({method, breaks, colors, domain});
const pct = (breaks, colors = blue) => fixed(breaks, colors, [0, 100]);
export const registry = {
  'hcp-children': fixed([1000,5000,20000,50000],green),
  'hcp-seniors': fixed([1000,5000,15000,30000],green),
  'hcp-establishments': fixed([100,500,2000,10000],green),
  'hcp-vulnerability': fixed([15,30,45,60], ['#e9e5f5','#c8bde4','#a28aca','#7755a6','#4e287a'], [0,100]),
  population: fixed([10000, 50000, 100000, 250000], slate),
  'population-density': fixed([100, 500, 1000, 5000], slate),
  elevation: fixed([25, 50, 100, 200], slate, [-Infinity, Infinity]),
  slope: fixed([5, 10, 15, 30], slate, [0, 90]),
  'land-cover': pct([5, 15, 30, 60], slate),
  'tree-cover': pct([5, 15, 30, 60], green),
  vegetation: pct([20, 40, 60, 80], green),
  'drainage-density': fixed([0.1, 0.25, 0.5, 0.75]),
  'distance-to-rivers': fixed([250, 500, 1000, 2000]),
  'stream-order': {method: 'discrete', domain: [1, Infinity], colors: blue},
  mfd: fixed([0.1, 0.3, 1, 3], blue, [0, Infinity], 'logarithmic'),
  'mfd-median': fixed([0.0019, 0.0021, 0.0026, 0.003], blue),
  'mfd-p95': fixed([0.17, 0.21, 0.25, 0.35], blue),
  'mfd-p99': fixed([3, 6, 12, 24], blue),
  'mfd-max': fixed([25, 100, 250, 500], blue),
  'mfd-coverage': pct([90, 95, 99, 100], slate),
  'historic-rainfall': {method: 'quantile', colors: blue, domain: [0, Infinity]},
  'historic-temperature': fixed([5, 10, 15, 20], blue, [-Infinity, Infinity]),
  'historic-humidity': pct([40, 60, 75, 90]),
  'historic-wind': fixed([5, 10, 15, 25]),
  'weather-anomalies': pct([1, 3, 5, 10], slate),
  'weather-anomaly-score': fixed([-0.7, -0.6, -0.5, -0.4], [...slate].reverse(), [-Infinity, Infinity]),
  heatwave: fixed([10000, 100000, 1000000, 10000000], slate),
  coldwave: fixed([100, 250, 500, 1000]),
  'coldwave-events': fixed([10, 25, 50, 100]),
  'coldwave-share': pct([1, 3, 5, 10]),
  'fwi-history': fixed([5, 10, 20, 40], slate),
  'fwi-max': fixed([10, 25, 50, 100], slate),
  'fwi-high-days': fixed([100, 250, 500, 1000], slate),
  'fwi-high-share': pct([1, 5, 10, 20], slate),
  'fwi-extreme-days': fixed([10, 50, 100, 250], slate),
};
export function metricNumber(raw, spec) {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
  const n = Number(raw);
  const [lo, hi] = spec.domain ?? [-Infinity, Infinity];
  return Number.isFinite(n) && n >= lo && n <= hi && (spec.method !== 'discrete' || Number.isInteger(n)) ? n : null;
}
// Jenks partitions sorted distinct values using weighted within-class variance.
function jenks(values, count) {
  const unique = [...new Set(values)];
  const n = unique.length;
  const k = Math.min(count, n);
  const w = [0], sum = [0], sq = [0];
  const freq = new Map();
  values.forEach(x => freq.set(x, (freq.get(x) ?? 0) + 1));
  for (const x of unique) {
    const f = freq.get(x);
    w.push(w.at(-1) + f); sum.push(sum.at(-1) + f*x); sq.push(sq.at(-1) + f*x*x);
  }
  const dp = Array.from({length:k+1}, () => Array(n+1).fill(Infinity));
  const prev = Array.from({length:k+1}, () => Array(n+1).fill(0));
  dp[0][0] = 0;
  for (let c=1;c<=k;c++) for(let j=c;j<=n;j++) for(let i=c-1;i<j;i++) {
    const v = Math.max(0, sq[j]-sq[i]-(sum[j]-sum[i])**2/(w[j]-w[i]));
    if(dp[c-1][i]+v<dp[c][j]) {dp[c][j]=dp[c-1][i]+v;prev[c][j]=i;}
  }
  const breaks=[]; let j=n;
  for(let c=k;c>1;c--){j=prev[c][j];breaks.unshift(unique[j]);}
  return breaks;
}
function derivedBreaks(values, spec) {
  if (!values.length || values[0] === values.at(-1)) return [];
  const k = spec.colors.length;
  if (spec.method === 'jenks') return jenks(values,k);
  const candidates = Array.from({length:k-1}, (_,i) => spec.method === 'equal'
    ? values[0]+(values.at(-1)-values[0])*(i+1)/k
    : values[Math.floor(values.length*(i+1)/k)]);
  return [...new Set(candidates)].filter(v => v > values[0]);
}
const fmt = n => n.toLocaleString('en-GB', {maximumSignificantDigits: 12});
export function classification(layer, dataset) {
  const spec = registry[layer.id] ?? {method:'quantile', colors:blue, domain:[-Infinity,Infinity]};
  const raw = (dataset?.features ?? []).map(f => metricNumber(f.properties?.[layer.field],spec));
  const values = raw.filter(v=>v!==null).sort((a,b)=>a-b);
  const missing = raw.some(v=>v===null);
  const unit = layer.unit ? ' '+layer.unit : '';
  if (spec.method === 'discrete') {
    const classes = [...new Set(values)].map(v=>({value:v, label:fmt(v)+unit, color:spec.colors[Math.min(v-1,spec.colors.length-1)]}));
    return {spec,classes,missing,hasValues:values.length>0,note:'Discrete Strahler orders present',color: v=>classes.find(c=>c.value===metricNumber(v,spec))?.color ?? missingColor};
  }
  const breaks = spec.breaks ?? derivedBreaks(values,spec);
  const colors = breaks.length ? Array.from({length:breaks.length+1},(_,i)=>spec.colors[Math.round(i*(spec.colors.length-1)/breaks.length)]) : [spec.colors[2]];
  const classes = colors.map((color,i)=>({color,label: (breaks.length===0 ? (values.length ? fmt(values[0]) : 'All values') : i===0 ? '< '+fmt(breaks[0]) : i===breaks.length ? '≥ '+fmt(breaks[i-1]) : fmt(breaks[i-1])+' – < '+fmt(breaks[i]))+unit}));
  const note = layer.id==='hcp-vulnerability' ? 'Experimental score · descriptive classes, not risk levels' : spec.method==='quantile' ? 'Relative classes · selected date range' : spec.method==='logarithmic' ? 'Fixed, log-spaced descriptive classes' : 'Fixed descriptive classes';
  return {spec,classes,missing,hasValues:values.length>0,note,color:raw=>{const v=metricNumber(raw,spec);return v===null?missingColor:colors[breaks.filter(b=>v>=b).length];}};
}
