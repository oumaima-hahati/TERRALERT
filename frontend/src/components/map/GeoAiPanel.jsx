import { useEffect, useRef, useState } from 'react';
import { ArrowUp, MapPin, Sparkles, X } from 'lucide-react';
import { studyArea } from '../../data/studyArea';
import { IconButton } from '../common/IconButton';
import { formatValue } from './popups';
import { useMapState } from '../../context/MapState';
import { endpoints, request } from '../../services/api';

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
  },
];

const normalize = question => question.trim().toLowerCase().replace(/[?.!]$/, '');

export function GeoAiPanel({ entry, activeLayers, onClose }) {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const controller = useRef(null);
  const { state } = useMapState();

  useEffect(() => () => controller.current?.abort(), [entry?.code]);

  async function lookup(prompt) {
    const match = lookups.find(item =>
      [item.label, item.question].some(value => normalize(value) === normalize(prompt)),
    );
    controller.current?.abort();
    setQuestion('');
    const context = { prompt, code: entry?.code };
    if (match && entry?.profile) {
      setResult({ ...context, match });
      return;
    }
    const pending = new AbortController();
    controller.current = pending;
    setResult({ ...context, loading: true });
    try {
      const data = await request(endpoints.geoAi, { signal: pending.signal, body: {
        question: prompt, commune_code: entry?.code, layers: activeLayers.map(layer => layer.id),
        bounds: state.bounds, start_date: state.dateRange.start, end_date: state.dateRange.end,
      } });
      if (!pending.signal.aborted) setResult({ ...context, data });
    } catch {
      if (!pending.signal.aborted) setResult({ ...context, error: true });
    }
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
      <div className="question-suggestions" aria-label="Suggested questions">
        {lookups.map(({ label, question: prompt }) => (
          <button type="button" className="text-button" key={label} disabled={!profile} onClick={() => lookup(prompt)}>
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {visibleResult && (
          <div className="lookup-result">
            <p className="question">{visibleResult.prompt}</p>
            {visibleResult.match && profile && (
              <>
                <dl className="data-list">
                  {visibleResult.match.fields.map(([label, field, decimals, unit]) => (
                    <div key={field}><dt>{label}</dt><dd>{formatValue(profile[field], decimals, unit)}</dd></div>
                  ))}
                </dl>
              </>
            )}
            {visibleResult.loading && <p className="muted">Checking…</p>}
            {visibleResult.error && <p className="muted">GeoAI is unavailable right now.</p>}
            {visibleResult.data && <>
              <p className="geoai-answer">{visibleResult.data.answer}</p>
              {visibleResult.data.retrieved_at && <p className="muted freshness">
                {visibleResult.data.freshness === 'stale' ? 'Delayed update' : 'Updated'} · <time dateTime={visibleResult.data.retrieved_at}>
                  {new Date(visibleResult.data.retrieved_at).toLocaleString('en-GB', { timeZone: 'Africa/Casablanca' })}
                </time>
              </p>}
              {visibleResult.data.valid_from && <p className="muted freshness">
                Valid {new Date(visibleResult.data.valid_from).toLocaleString('en-GB', { timeZone: 'Africa/Casablanca' })}
                {visibleResult.data.valid_until && ' – ' + new Date(visibleResult.data.valid_until).toLocaleString('en-GB', { timeZone: 'Africa/Casablanca' })}
              </p>}
            </>}
          </div>
        )}
      </div>
      <form className="question-form" onSubmit={event => {
        event.preventDefault();
        if (question.trim()) lookup(question.trim());
      }}>
        <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
          aria-label="Ask GeoAI" placeholder="Ask about weather or a commune…" />
        <IconButton icon={ArrowUp} label="Send question" type="submit" disabled={!question.trim()} />
      </form>
    </aside>
  );
}
