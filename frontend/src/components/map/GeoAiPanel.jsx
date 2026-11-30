import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, MapPin, RotateCcw, Sparkles, X } from 'lucide-react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useMapState } from '../../context/MapState';
import { useApiQuery } from '../../hooks/useApiQuery';
import { layerById, mapLayers } from '../../data/mapLayers';
import { studyArea } from '../../data/studyArea';
import { ApiError, endpoints, readGeoAiReply, request } from '../../services/api';
import { IconButton } from '../common/IconButton';
import { panel, quietPanel, rise } from '../motion/transitions';

let requestSequence = 0;

const clock = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca',
});

function cleanMarkdown(text) {
  if (!text) return '';
  let content = text;
  if (content.startsWith('"') && content.endsWith('"')) {
    try {
      const decoded = JSON.parse(content);
      if (typeof decoded === 'string') content = decoded;
    } catch { /* ordinary quoted text */ }
  }
  if (!content.includes('\n')) content = content.replaceAll('\\r\\n', '\n').replaceAll('\\n', '\n');
  return content.replaceAll('\r\n', '\n').replace(/^\\(?=#{1,6}\s)/gm, '');
}

function SmartText({ text }) {
  return <div className="geoai-rich"><Markdown remarkPlugins={[remarkGfm]} skipHtml
    disallowedElements={['img', 'video', 'audio', 'iframe', 'form']}
    components={{
      a: ({ href, children }) => /^https:\/\//i.test(href ?? '') ?
        <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      table: ({ children }) => <div className="geoai-table"><table>{children}</table></div>,
    }}>{cleanMarkdown(text)}</Markdown></div>;
}

function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

const chartMeasures = {
  anomalies: ['score', 'flagged'],
  indicators: ['drainage', 'river_length', 'population'],
  climate: ['temperature_mean_c', 'precipitation_mean_monthly_mm', 'humidity_mean_pct', 'wind_mean_kmh'],
  observations: ['temperature_mean_c', 'rainfall_mm', 'humidity_pct', 'wind_speed_kmh'],
};

export function validateMapActions(actions, communes) {
  if (!Array.isArray(actions)) return [];
  const codes = new Set(communes.map(entry => entry.code));
  if (actions.length > 8) return [];
  const approved = actions.flatMap(action => {
    if (action?.type === 'select_commune' && codes.has(action.commune_code)) {
      return [{ type: action.type, code: action.commune_code }];
    }
    if (['show_layer', 'hide_layer'].includes(action?.type) && Object.hasOwn(layerById, action.layer_id)) {
      const layer = layerById[action.layer_id];
      if (layer.field || layer.raster || layer.vector || layer.dataset) return [{ type: action.type, layer }];
    }
    if (action?.type === 'set_period' && validDay(action.start) && validDay(action.end) && action.start <= action.end &&
        Date.parse(action.end) - Date.parse(action.start) <= 30 * 366 * 86_400_000) {
      return [{ type: action.type, start: action.start, end: action.end, view: action.view === 'analytics' ? 'analytics' : 'map' }];
    }
    if (action?.type === 'show_chart' && Object.hasOwn(chartMeasures, action.product) && chartMeasures[action.product].includes(action.measure) &&
        codes.has(action.commune_code)) {
      return [{ type: action.type, product: action.product, measure: action.measure, code: action.commune_code }];
    }
    return [];
  });
  return approved.length === actions.length ? approved : [];
}

function actionView(action) {
  return action.type === 'show_chart' || action.view === 'analytics' ? 'analytics' : 'explore-map';
}

function actionBatches(actions) {
  const batches = [];
  for (const action of actions) {
    const view = actionView(action);
    const last = batches.at(-1);
    const replacesView = ['select_commune', 'show_chart'].includes(action.type) &&
      last?.actions.some(item => item.type === action.type);
    if (last?.view === view && !replacesView) last.actions.push(action);
    else batches.push({ view, actions: [action] });
  }
  return batches;
}

async function waitForView(selector, signal) {
  const expires = performance.now() + 5500;
  while (!signal.aborted && performance.now() < expires) {
    if (document.querySelector(selector)) return true;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return false;
}

function runActions(actions, initial, token) {
  const next = { ...initial, layers: { ...initial.layers } };
  for (const action of actions) {
    if (action.type === 'select_commune') {
      next.selectedCommuneCode = action.code;
      next.focusCommune = (next.focusCommune ?? 0) + 1;
      next.focusToken = token;
    } else if (action.type === 'hide_layer') {
      delete next.layers[action.layer.id];
    } else if (action.type === 'show_layer') {
      const layer = action.layer;
      if (layer.field || layer.raster) {
        for (const candidate of mapLayers) if (candidate.field || candidate.raster) delete next.layers[candidate.id];
      }
      next.layers[layer.id] = true;
    } else if (action.type === 'show_chart') {
      next.selectedCommuneCode = action.code;
      next.chartTarget = { product: action.product, measure: action.measure };
      next.chartActionToken = token;
    } else {
      next.dateRange = { start: action.start, end: action.end };
      if (action.view === 'analytics') next.chartActionToken = token;
    }
  }
  return next;
}

export function GeoAiPanel({ entry, entries, activeLayers, onClose }) {
  const [question, setQuestion] = useState('');
  const scroll = useRef(null);
  const reduced = useReducedMotion();
  const { state, setState, conversation, setConversation, conversationContext, setConversationContext, geoAiRequest } = useMapState();
  const pending = conversation.at(-1)?.loading;
  const status = useApiQuery(endpoints.geoAiStatus, { pollMs: 15_000 });
  const provider = status.data?.state ?? (status.status === 'error' ? 'unavailable' : 'fallback');
  const reference = conversationContext?.referenced_communes;
  const discussed = reference?.length === 1 && entries.find(item => item.code === reference[0] && item.code !== entry?.code);
  const providerLabel = { active: 'Model active', unavailable: 'Model unavailable · fallback active', fallback: 'Fallback mode' };

  function resetConversation() {
    geoAiRequest.current?.abort();
    geoAiRequest.current = null;
    setConversationContext(null);
    setConversation([]);
    setQuestion('');
  }

  const revealLatest = useCallback(() => {
    const target = scroll.current;
    if (target) target.scrollTo({ top: target.scrollHeight, behavior: reduced ? 'instant' : 'smooth' });
  }, [reduced]);

  useEffect(() => { revealLatest(); }, [conversation, revealLatest]);

  async function ask(prompt) {
    if (!prompt || geoAiRequest.current) return;
    const controller = new AbortController();
    geoAiRequest.current = controller;
    const id = String(++requestSequence);
    setQuestion('');
    setConversation(current => [...current.slice(-19), { id, prompt, loading: true }]);
    const resolve = response => setConversation(current => current.map(turn =>
      turn.id === id ? { ...turn, loading: false, response } : turn));
    try {
      const response = readGeoAiReply(await request(endpoints.geoAi, { signal: controller.signal, body: {
        question: prompt, commune_code: entry?.code ?? state.selectedCommuneCode,
        selected_commune_code: state.selectedCommuneCode,
        layers: activeLayers.map(layer => layer.id), bounds: state.bounds,
        start_date: state.dateRange.start, end_date: state.dateRange.end, context: conversationContext, chart: state.chart,
      } }));
      if (controller.signal.aborted) return;
      const actions = response.status === 'ok' ? validateMapActions(response.actions, entries) : [];
      setConversationContext(response.context ?? conversationContext);
      if (response.actions?.length && response.status === 'ok' && !actions.length) {
        resolve({ ...response, answer: 'The requested view changes could not be validated.' });
        return;
      }
      const batches = actionBatches(actions);
      for (const [index, batch] of batches.entries()) {
        if (controller.signal.aborted) return;
        const token = id + '-' + index;
        setState(current => runActions(batch.actions, current, token));
        window.location.hash = '/' + batch.view;
        const focus = batch.actions.some(action => action.type === 'select_commune');
        const selector = batch.view === 'analytics' ? `#main-content .analytics-view[data-chart-action="${token}"][data-chart-pending="false"]`
          : focus ? `.map-workspace-full[data-completed-focus="${token}"]` : '.map-workspace-full';
        if (!await waitForView(selector, controller.signal)) {
          if (!controller.signal.aborted) resolve({ ...response, answer: 'I requested the view changes, but could not confirm that every view finished updating.' });
          return;
        }
      }
      if (!controller.signal.aborted) {
        resolve({ ...response, mapUpdated: actions.length > 0 });
        if (actions.length) onClose();
      }
    } catch (error) {
      if (!controller.signal.aborted) resolve({ answer: error instanceof ApiError ? error.message : 'GeoAI is temporarily unavailable.' });
    } finally {
      if (geoAiRequest.current === controller) geoAiRequest.current = null;
    }
  }

  return <m.aside variants={reduced ? quietPanel : panel} initial="initial" animate="enter" exit="exit"
    className="map-panel geoai" id="geoai-panel" aria-labelledby="geoai-title">
    <div className="panel-heading">
      <h2 id="geoai-title"><Sparkles size={20} aria-hidden="true" /> GeoAI</h2>
      <div className="geoai-heading-actions">
        <IconButton icon={RotateCcw} label="New GeoAI conversation" disabled={!conversation.length}
          onClick={resetConversation} />
        <IconButton icon={X} label="Close GeoAI" onClick={onClose} />
      </div>
    </div>
    <p className="scope-line">{studyArea.label}</p>
    <p className="muted geoai-provider" role="status" title={status.data?.model}>{status.status === 'loading' ? 'Checking model…' : providerLabel[provider]}</p>
    <div className="context-chips" aria-label="Map context">
      <span><MapPin size={14} aria-hidden="true" />{entry?.name ?? 'Select or name a commune'}</span>
      {discussed && <span>Discussing {discussed.name}</span>}
      {state.dateRange.start && <span>{state.dateRange.start}–{state.dateRange.end}</span>}
    </div>
    <div className="geoai-conversation" ref={scroll} role="log" aria-label="Conversation">
      {!conversation.length && <p className="muted geoai-introduction">Ask about a commune, weather trends, or a map layer.</p>}
      {conversation.map(turn => <div className="geoai-turn" key={turn.id}>
        <m.p className="geoai-prompt" variants={rise} initial={reduced ? false : 'initial'} animate="enter">
          <span className="visually-hidden">You. </span>{turn.prompt}
        </m.p>
        <AnimatePresence initial={false} mode="wait">
          {turn.loading ? <m.div className="geoai-reply typing" key="pending" exit={{ opacity: 0 }} role="status">
            <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>Checking…</span>
          </m.div> : <m.div className="geoai-reply" key="answer" variants={rise} initial={reduced ? false : 'initial'} animate="enter"
            ref={turn === conversation.at(-1) ? revealLatest : undefined}>
            <span className="visually-hidden">GeoAI. </span>
            <div className="geoai-answer"><SmartText text={turn.response?.answer} /></div>
            {turn.response?.generated_explanation &&
              <div className="geoai-explanation"><SmartText text={turn.response.generated_explanation} /></div>}
            {turn.response?.mapUpdated && <p className="muted freshness">View updated</p>}
            {turn.response?.retrieved_at && <p className="muted freshness">
              {turn.response.freshness === 'stale' ? 'Delayed update' : 'Updated'} · <time dateTime={turn.response.retrieved_at}>
                {clock.format(new Date(turn.response.retrieved_at))}
              </time>
            </p>}
            {turn.response?.valid_from && <p className="muted freshness">
              Valid {clock.format(new Date(turn.response.valid_from))}
              {turn.response.valid_until && ' – ' + clock.format(new Date(turn.response.valid_until))}
            </p>}
          </m.div>}
        </AnimatePresence>
      </div>)}
    </div>
    <form className="question-form" onSubmit={event => { event.preventDefault(); ask(question.trim()); }}>
      <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
        aria-label="Ask GeoAI" placeholder="Ask about weather or a commune…" />
      <IconButton icon={ArrowUp} label="Send question" type="submit" disabled={!question.trim() || pending} />
    </form>
  </m.aside>;
}
