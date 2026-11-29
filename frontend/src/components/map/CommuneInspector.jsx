import { X } from 'lucide-react';
import { studyArea } from '../../data/studyArea';
import { IconButton } from '../common/IconButton';
import { LayerStatus } from '../common/LayerStatus';
import { formatValue } from './popups';

const sections = [
  ['Territory', [
    ['Population', 'population', 0],
    ['Area', 'area', 2, 'km²'],
    ['Population density', 'population_density', 0, 'people/km²'],
    ['Mean elevation', 'avg_elevation', 2, 'm'],
    ['Mean slope', 'avg_slope', 2, '°'],
    ['Urban land cover', 'urban_coverage', 2, '%'],
    ['Tree cover', 'tree_coverage', 2, '%'],
    ['Vegetation cover', 'vegetation_coverage', 2, '%'],
  ]],
  ['MERIT drainage', [
    ['Clipped network', 'river_length', 2, 'km'],
    ['Drainage density', 'drainage_density', 3, 'km/km²'],
    ['Mean distance to rivers', 'distance_to_river_mean', 0, 'm'],
    ['Maximum stream order', 'stream_order_max', 0],
  ]],
];

export function CommuneInspector({ entry, result, heatwaveExposure, onClose }) {
  const profile = entry.profile;

  return (
    <aside className="map-panel inspector" id="commune-inspector" aria-labelledby="inspector-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Commune profile</p>
          <h2 id="inspector-title">{entry.name}</h2>
        </div>
        <IconButton icon={X} label="Close commune inspector" onClick={onClose} />
      </div>
      <p className="inspector-identity"><code>{entry.code}</code><span>{studyArea.name}</span></p>
      {!profile && (
        result.status === 'ready'
          ? <p className="muted">No indicators were returned for this commune.</p>
          : <LayerStatus label="commune indicators" result={result} onRetry={result.retry} />
      )}
      {heatwaveExposure?.potential_person_days_2024 != null && (
        <section className="inspector-section" aria-label="Historical heatwave exposure">
          <h3>Heatwave exposure · 2001–2025</h3>
          <dl className="data-list">
            <div><dt>Potential exposure</dt><dd>{formatValue(heatwaveExposure.potential_person_days_2024, 0, 'person-days')}</dd></div>
            <div><dt>Heatwave days</dt><dd>{formatValue(heatwaveExposure.heatwave_days, 0, 'days')}</dd></div>
            <div><dt>Population reference · 2024</dt><dd>{formatValue(heatwaveExposure.population_2024, 0, 'people')}</dd></div>
          </dl>
          <p className="source-note">Historical research · NASA POWER and HCP RGPH 2024</p>
        </section>
      )}
      {profile && (
        <>
          <span className="data-badge operational">Operational</span>
          {sections.map(([title, fields]) => (
            <section className="inspector-section" key={title}>
              <h3>{title}</h3>
              <dl className="data-list">
                {fields.map(([label, field, decimals, unit]) => (
                  <div key={field}>
                    <dt>{label}</dt><dd>{formatValue(profile[field], decimals, unit)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <section className="inspector-section">
            <span className="data-badge provisional">Provisional</span>
            <dl className="data-list">
              <div><dt>MFD valid pixel coverage</dt><dd>{formatValue(profile.mfd_valid_pct, 2, '%')}</dd></div>
            </dl>
          </section>
          <p className="source-note">
            Final commune indicators
            {profile.hydrology_source && <><br />{profile.hydrology_source} {profile.hydrology_version}</>}
          </p>
        </>
      )}
    </aside>
  );
}
