export function calculateHydraulics({
  rainfall,
  duration,
  infiltration,
  catchmentArea,
  width,
  depth,
  slope,
  roughness
}) {
  // Simplified rectangular channel.
  const g = 9.81;

  // Effective rainfall (mm).
  const effectiveRainfall =
    rainfall * duration * (1 - infiltration / 100);

  // Effective rainfall volume (m3).
  const runoffVolume =
    (effectiveRainfall / 1000) * catchmentArea * 1e6;

  // Mean runoff rate over the rainfall duration (m3/s).
  const meanRunoffRate =
    runoffVolume / (duration * 3600);

  // Wetted cross-sectional area (m2).
  const area = width * depth;

  // Wetted perimeter (m).
  const perimeter = width + 2 * depth;

  // Hydraulic radius (m).
  const hydraulicRadius = area / perimeter;

  // Manning equation: mean uniform-flow velocity (m/s).
  const velocity =
    (1 / roughness) *
    Math.pow(hydraulicRadius, 2 / 3) *
    Math.sqrt(slope);

  // Continuity equation: Q = A * v.
  const discharge = area * velocity;

  // Froude number for a rectangular channel.
  const froude = velocity / Math.sqrt(g * depth);

  const regime =
    froude < 0.99 ? 'Subcritical' :
    froude > 1.01 ? 'Supercritical' :
    'Near-critical';

  return {
    effectiveRainfall,
    runoffVolume,
    meanRunoffRate,
    area,
    hydraulicRadius,
    velocity,
    discharge,
    froude,
    regime
  };
}

export function solveNormalDepth({
  discharge, width, slope, roughness
}) {
  if (discharge <= 0) return 0;

  function capacity(depth) {
    const area = width * depth;
    const radius = area / (width + 2 * depth);

    return area *
      Math.pow(radius, 2 / 3) *
      Math.sqrt(slope) / roughness;
  }

  let low = 0;
  let high = 1;

  while (capacity(high) < discharge) {
    high *= 2;
  }

  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;

    if (capacity(mid) < discharge) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return (low + high) / 2;
}

export function calculateConnectedScenario(params) {
  const effectiveRainfall =
    params.rainfall * params.duration *
    (1 - params.infiltration / 100);

  const runoffVolume =
    effectiveRainfall * params.catchmentArea * 1000;

  const inflow =
    runoffVolume / (params.duration * 3600);

  const depth = solveNormalDepth({
    ...params,
    discharge: inflow
  });

  if (depth === 0) {
    return {
      effectiveRainfall,
      runoffVolume,
      meanRunoffRate: 0,
      hydraulicRadius: 0,
      velocity: 0,
      discharge: 0,
      froude: 0,
      regime: 'No flow',
      depth: 0
    };
  }

  return {
    ...calculateHydraulics({...params, depth}),
    depth
  };
}
