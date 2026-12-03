


const defaults = {
  catchmentArea: 1,
  width: 12,
  slope: 0.005,
  roughness: 0.035
};


export default function HydraulicPanel({
  params, setParams, result
}) {
  const controls = [
    ['catchmentArea', 'Drainage area', 0.1, 10, 0.1, 'km²',
      'Larger areas collect more rainwater.'],
    ['width', 'River width', 8, 40, 1, 'm',
      'Wider rivers generally reduce water depth.'],
    ['slope', 'Riverbed slope', 0.002, 0.03, 0.001, '%',
      'Steeper rivers generally carry water faster.'],
    ['roughness', 'Flow resistance', 0.025, 0.075, 0.005, '',
      'Rocks and vegetation slow water down.']
  ];

  const metrics = [
    ['Estimated water depth',
      result.depth.toFixed(2), 'm'],
    ['Effective rainfall',
      result.effectiveRainfall.toFixed(1), 'mm'],
    ['Runoff volume',
      result.runoffVolume.toFixed(0), 'm³'],
    ['Incoming water flow',
      result.meanRunoffRate.toFixed(2), 'm³/s'],
    ['Water speed',
      result.velocity.toFixed(2), 'm/s'],
    ['Channel discharge',
      result.discharge.toFixed(2), 'm³/s'],
    ['Hydraulic radius',
      result.hydraulicRadius.toFixed(2), 'm'],
    ['Froude number',
      result.froude.toFixed(2), '']
  ];

  return (
    <>
      <section className="hydraulic-inputs workspace-panel">
        <details open>
          <summary>River characteristics</summary>
          <p className="panel-description">
            Adjust the assumed river properties.
          </p>

          {controls.map(
            ([key, label, min, max, step, unit, hint]) => (
              <div className="scenario-input" key={key}>
                <label htmlFor={'hydraulic-' + key}>
                  {label}
                  <strong>
                    {key === 'slope'
                      ? (params[key] * 100).toFixed(1)
                      : params[key]} {unit}
                  </strong>
                </label>
                <small>{hint}</small>
                <input
                  id={'hydraulic-' + key}
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={params[key]}
                  onChange={e => setParams(current => ({
                    ...current,
                    [key]: Number(e.target.value)
                  }))}
                />
              </div>
            )
          )}

          <button
            className="reset-button"
            onClick={() => setParams({...defaults})}
          >
            Reset river characteristics
          </button>
        </details>
      </section>

      <section className="hydraulic-results workspace-panel">
        <details open>
          <summary>Water flow analysis</summary>
          <p className="panel-description">
            Estimated water movement
          </p>


          {result.depth > 5 && (
            <div className="hydraulic-warning">
              Extreme scenario: estimated depth exceeds
              5 m. The assumed river geometry may no
              longer be realistic.
            </div>
          )}

<div className="hydraulic-metrics">
            {metrics.filter(([label]) => ![
  'Hydraulic radius', 'Froude number', 'Runoff volume'
].includes(label)).map(([label, value, unit]) => (
              <div className="hydraulic-metric" key={label}>
                <small>{label}</small>
                <strong>
                  {value} <span>{unit}</span>
                </strong>
              </div>
            ))}
          </div>


          <details className="technical-details">
            <summary>Technical details</summary>
            <div className="hydraulic-metrics">
              {metrics.filter(([label]) => [
                'Hydraulic radius',
                'Froude number',
                'Runoff volume'
              ].includes(label)).map(([label, value, unit]) => (
                <div className="hydraulic-metric" key={label}>
                  <small>{label}</small>
                  <strong>{value} {unit}</strong>
                </div>
              ))}
            </div>
            <p>Flow regime: {result.regime}</p>
          </details>

          <p className="panel-description">
            Estimates based on assumed river characteristics.
            Estimated water depth drives the illustrative water level.
          </p>
        </details>
      </section>
    </>
  );
}
