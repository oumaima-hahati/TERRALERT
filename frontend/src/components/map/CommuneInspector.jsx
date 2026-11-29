import { X } from 'lucide-react';
import { drainageLayers, mfdLayers, territoryLayers } from '../../data/mapLayers';
import { studyArea } from '../../data/studyArea';
import { IconButton } from '../common/IconButton';
import { LayerStatus } from '../common/LayerStatus';
import { formatValue } from './popups';

const sections = [
  ['Territory', [...territoryLayers, { label: 'Area', field: 'area', decimals: 2, unit: 'km²' }]],
  ['MERIT drainage', [
    { label: 'Clipped network', field: 'river_length', decimals: 2, unit: 'km' },
    ...drainageLayers,
  ]],
];

function IndicatorValues({ values, fields }) {
  return (
    <dl className="data-list">
      {fields.map(({ label, field, decimals, unit }) => (
        <div key={field}><dt>{label}</dt><dd>{formatValue(values[field], decimals, unit)}</dd></div>
      ))}
    </dl>
  );
}

export function CommuneInspector({ entry, result, historical, onClose }) {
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
      {historical && (
        <section className="inspector-section" aria-label={historical.title}>
          <h3>{historical.title}</h3>
          <IndicatorValues values={historical.values} fields={historical.fields} />
          <p className="source-note">{historical.source}</p>
        </section>
      )}
      {profile && (
        <>
          <span className="data-badge operational">Operational</span>
          {sections.map(([title, fields]) => (
            <section className="inspector-section" key={title}>
              <h3>{title}</h3>
              <IndicatorValues values={profile} fields={fields} />
            </section>
          ))}
          <section className="inspector-section" aria-label="MFD contributing area">
            <h3>MFD contributing area</h3>
            <span className="data-badge provisional">Provisional</span>
            <IndicatorValues values={profile} fields={mfdLayers} />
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
