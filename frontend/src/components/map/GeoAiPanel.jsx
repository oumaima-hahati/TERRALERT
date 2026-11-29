import { useEffect, useRef, useState } from 'react';
import { ArrowUp, MapPin, Sparkles, X } from 'lucide-react';
import { useMapState } from '../../context/MapState';
import { layerById, mapLayers } from '../../data/mapLayers';
import { studyArea } from '../../data/studyArea';
import { endpoints, request } from '../../services/api';
import { IconButton } from '../common/IconButton';

const suggestions = ['How is the weather tmrw?', 'Commune statistics', 'MERIT drainage'];
const clock = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca',
});

function actionLabel(action) {
  if (action.type === 'select_commune') return 'Open commune on map';
  if (action.type === 'show_layer') return 'Show layer';
  if (action.type === 'set_period') return 'Apply period';
  return null;
}

export function GeoAiPanel({ entry, activeLayers, onClose }) {
  const [question, setQuestion] = useState('');
  const scroll = useRef(null);
  const { state, setState, conversation, setConversation } = useMapState();
  const pending = conversation.at(-1)?.loading;
  const lastContext = conversation.findLast(item => item.response?.context)?.response.context;

  useEffect(() => {
    const target = scroll.current;
    if (target) target.scrollTop = target.scrollHeight;
  }, [conversation]);

  async function ask(prompt) {
    if (!prompt || pending) return;
    const id = Date.now();
    setQuestion('');
    setConversation(current => [...current.slice(-11), { id, prompt, loading: true }]);
    const resolve = update => setConversation(current => current.map(turn =>
      turn.id === id ? { ...turn, loading: false, ...update } : turn));
    try {
      const response = await request(endpoints.geoAi, { body: {
        question: prompt, commune_code: entry?.code ?? state.selectedCommuneCode,
        layers: activeLayers.map(layer => layer.id), bounds: state.bounds,
        start_date: state.dateRange.start, end_date: state.dateRange.end, context: lastContext,
      } });
      resolve({ response });
    } catch {
      resolve({ response: { answer: 'GeoAI is temporarily unavailable.' } });
    }
  }

  function apply(action) {
    if (!actionLabel(action)) return;
    if (action.type === 'show_layer' && layerById[action.layer_id]) {
      const layer = layerById[action.layer_id];
      setState(current => {
        const layers = { ...current.layers };
        if (layer.field || layer.raster) {
          for (const other of mapLayers) if (other.field || other.raster) delete layers[other.id];
        }
        return { ...current, layers: { ...layers, [layer.id]: true } };
      });
    } else if (action.type === 'select_commune' && /^MA-[0-9-]+$/.test(action.commune_code)) {
      setState(current => ({
        ...current, selectedCommuneCode: action.commune_code, focusCommune: (current.focusCommune ?? 0) + 1,
      }));
    } else if (action.type === 'set_period' && /^\d{4}-\d{2}-\d{2}$/.test(action.start) &&
      /^\d{4}-\d{2}-\d{2}$/.test(action.end) && action.start <= action.end) {
      setState(current => ({ ...current, dateRange: { start: action.start, end: action.end } }));
    } else return;
    onClose();
    window.location.hash = '/explore-map';
  }

  return <aside className="map-panel geoai" id="geoai-panel" aria-labelledby="geoai-title">
    <div className="panel-heading">
      <h2 id="geoai-title"><Sparkles size={20} aria-hidden="true" /> GeoAI</h2>
      <IconButton icon={X} label="Close GeoAI" onClick={onClose} />
    </div>
    <p className="scope-line">{studyArea.label}</p>
    <div className="context-chips" aria-label="Map context">
      <span><MapPin size={14} aria-hidden="true" />{entry?.name ?? 'Select or name a commune'}</span>
      {state.dateRange.start && <span>{state.dateRange.start}–{state.dateRange.end}</span>}
    </div>
    <div className="geoai-conversation" ref={scroll} role="log" aria-label="Conversation">
      {!conversation.length && <div className="question-suggestions" aria-label="Suggested questions">
        {suggestions.map(prompt => <button type="button" className="text-button" key={prompt} onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>}
      {conversation.map(turn => <div className="geoai-turn" key={turn.id}>
        <p className="geoai-prompt">{turn.prompt}</p>
        <div className="geoai-reply">
          <p className="geoai-answer">{turn.loading ? 'Checking…' : turn.response?.answer}</p>
          {turn.response?.retrieved_at && <p className="muted freshness">
            {turn.response.freshness === 'stale' ? 'Delayed update' : 'Updated'} · <time dateTime={turn.response.retrieved_at}>
              {clock.format(new Date(turn.response.retrieved_at))}
            </time>
          </p>}
          {turn.response?.valid_from && <p className="muted freshness">
            Valid {clock.format(new Date(turn.response.valid_from))}
            {turn.response.valid_until && ' – ' + clock.format(new Date(turn.response.valid_until))}
          </p>}
          {turn.response?.actions?.map((action, index) => actionLabel(action) &&
            <button className="text-button geoai-action" type="button" key={index} onClick={() => apply(action)}>{actionLabel(action)}</button>)}
        </div>
      </div>)}
    </div>
    <form className="question-form" onSubmit={event => { event.preventDefault(); ask(question.trim()); }}>
      <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
        aria-label="Ask GeoAI" placeholder="Ask about weather or a commune…" />
      <IconButton icon={ArrowUp} label="Send question" type="submit" disabled={!question.trim() || pending} />
    </form>
  </aside>;
}
