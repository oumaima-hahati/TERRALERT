import { useState } from 'react';
import { ArrowUp, MapPin, Sparkles, X } from 'lucide-react';
import { studyArea } from '../../data/studyArea';
import { IconButton } from '../common/IconButton';
import { formatValue } from './popups';

const lookups = [
  {
    label: 'MERIT drainage',
    question: 'What is the MERIT drainage profile?',
    fields: [
      ['Clipped MERIT network', 'river_length', 2, 'km'],
      ['Drainage density', 'drainage_density', 3, 'km/km²'],
      ['Maximum stream order', 'stream_order_max', 0],
    ],
  },
  {
    label: 'Population and terrain',
    question: 'What are the population and terrain indicators?',
    fields: [
      ['Population', 'population', 0],
      ['Population density', 'population_density', 0, 'people/km²'],
      ['Mean elevation', 'avg_elevation', 2, 'm'],
    ],
  },
  {
    label: 'MFD coverage',
    question: 'What is the MFD valid pixel coverage?',
    fields: [['MFD valid pixel coverage', 'mfd_valid_pct', 2, '%']],
    note: 'Coverage is a quality measure for the provisional upstream-area raster.',
  },
];

const normalize = question => question.trim().toLowerCase().replace(/[?.!]$/, '');

export function GeoAiPanel({ entry, activeLayers, onClose }) {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);

  function lookup(prompt) {
    const match = lookups.find(item =>
      [item.label, item.question].some(value => normalize(value) === normalize(prompt)),
    );
    setResult({ prompt, match, code: entry?.code });
    setQuestion('');
  }

  const visibleResult = result?.code === entry?.code ? result : null;
  const profile = entry?.profile;

  return (
    <aside className="map-panel geoai" id="geoai-panel" aria-labelledby="geoai-title">
      <div className="panel-heading">
        <h2 id="geoai-title"><Sparkles size={20} aria-hidden="true" /> GeoAI</h2>
        <IconButton icon={X} label="Close GeoAI" onClick={onClose} />
      </div>
      <p className="scope-line">{studyArea.label}</p>
      <div className="context-chips" aria-label="Map context">
        <span><MapPin size={14} aria-hidden="true" />{entry?.name ?? 'Select a commune'}</span>
        {activeLayers.map(layer => <span key={layer.id}>{layer.label}</span>)}
      </div>
      <p className="muted">Look up published indicators for the selected commune.</p>
      <div className="question-suggestions" aria-label="Suggested questions">
        {lookups.map(({ label, question: prompt }) => (
          <button type="button" className="text-button" key={label} disabled={!profile} onClick={() => lookup(prompt)}>
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {!profile && <p className="muted">Select a commune with published indicators to start.</p>}
        {visibleResult && profile && (
          <div className="lookup-result">
            <p className="question">{visibleResult.prompt}</p>
            {visibleResult.match ? (
              <>
                <dl className="data-list">
                  {visibleResult.match.fields.map(([label, field, decimals, unit]) => (
                    <div key={field}><dt>{label}</dt><dd>{formatValue(profile[field], decimals, unit)}</dd></div>
                  ))}
                </dl>
                {visibleResult.match.note && <p className="muted">{visibleResult.match.note}</p>}
                <p className="source-note">Source · Final commune indicators · {entry.name}</p>
              </>
            ) : <p className="muted">This panel supports the three published indicator lookups above.</p>}
          </div>
        )}
      </div>
      <form className="question-form" onSubmit={event => {
        event.preventDefault();
        if (question.trim() && profile) lookup(question.trim());
      }}>
        <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={140}
          aria-label="Ask about the selected commune" placeholder="Ask about this commune…" disabled={!profile} />
        <IconButton icon={ArrowUp} label="Look up indicator" type="submit" disabled={!profile || !question.trim()} />
      </form>
    </aside>
  );
}
