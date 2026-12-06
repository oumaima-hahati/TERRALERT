import {facilityCriterion,rankFacilities} from '../../geoai/facility-ranking.mjs';
import {vectors} from '../../data/mapOverlays';
import {delegatedActions} from '../../geoai/compound-actions.mjs';
import {contextReply,pageNames,pageNow} from '../../geoai/live-context.mjs';
import {t,uiLanguage} from '../../i18n/ui.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, MapPin, RotateCcw, Sparkles, X } from 'lucide-react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import Markdown from 'react-markdown';
import { GeoAiInsight } from './GeoAiInsight';
import remarkGfm from 'remark-gfm';
import { useMapState } from '../../context/MapState';
import { useApiQuery } from '../../hooks/useApiQuery';
import { layerById, mapLayers, basemaps } from '../../data/mapLayers';
import { studyArea } from '../../data/studyArea';
import { ApiError, endpoints, readGeoAiReply, request } from '../../services/api';
import { measures as chartMeasures } from '../../pages/Analytics';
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
  content = content.replaceAll('\\r\\n', '\n').replaceAll('\\n', '\n');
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

const workspaceTargets = {
  climate: { product: 'climate', measure: 'precipitation_mean_monthly_mm' },
  history: { product: 'observations', measure: 'temperature_mean_c', period: 'daily' },
  comparisons: { product: 'indicators', measure: 'population', regional: true },
  anomalies: { product: 'anomalies', measure: 'score' },
  hazards: { product: 'indicators', measure: 'heatwave_days', regional: true },
  operations: { product: 'operations' },
};
const dashboardPages = new Set(["overview", "explore-map", "analytics", "forecasts", "simulation", "alerts"]);
const chartPeriods = { climate: ['monthly', 'seasonal'], observations: ['daily', 'monthly', 'seasonal', 'annual'], anomalies: ['monthly', 'annual'] };

export function validateMapActions(actions, communes) {
  if (!Array.isArray(actions)) return [];
  const codes = new Set(communes.map(entry => entry.code));
  if (actions.length > 8) return [];
  const approved = actions.flatMap(action => {
    if (action?.type === 'set_basemap' && basemaps.some(b => b.id === action.target)) return [{ type: action.type, target: action.target }];
    if (action?.type === 'navigate' && dashboardPages.has(action.target)) return [{ type: action.type, target: action.target }];
    if (action?.type === 'set_theme' && ['light','dark'].includes(action.target)) return [{ type: action.type, target: action.target }];
    if (['set_flood_overlay','set_territory_focus'].includes(action?.type) && ['on','off'].includes(action.target)) return [{ type: action.type, target: action.target }];
    if (action?.type === 'clear_period') return [{ type: action.type }];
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
    if (action?.type === 'open_workspace' && Object.hasOwn(workspaceTargets, action.workspace)) {
      return [{ type: action.type, workspace: action.workspace, ...workspaceTargets[action.workspace] }];
    }
    if (action?.type === 'show_chart' && Object.hasOwn(chartMeasures, action.product) && Object.hasOwn(chartMeasures[action.product], action.measure) &&
        codes.has(action.commune_code) && (!action.period || chartPeriods[action.product]?.includes(action.period))) {
      const compare = action.compare_communes ?? [];
      if (!Array.isArray(compare) || compare.length > 4 || new Set(compare).size !== compare.length ||
          !compare.every(code => codes.has(code) && code !== action.commune_code)) return [];
      return [{ type: action.type, product: action.product, measure: action.measure, code: action.commune_code,
        period: action.period, compare, regional: action.regional === true && action.product === 'indicators' }];
    }
    return [];
  });
  return approved.length === actions.length ? approved : [];
}

function actionView(action) {
  if (action.type === 'navigate' || action.type === 'set_theme') return action.type;
  return ['show_chart', 'open_workspace'].includes(action.type) || action.view === 'analytics' ? 'analytics' : 'explore-map';
}

function actionBatches(actions) {
  const batches = [];
  for (const action of actions) {
    const view = actionView(action);
    const last = batches.at(-1);
    const replacesView = ['navigate','set_theme'].includes(action.type) || action.type === 'select_commune' && last?.actions.some(item => item.type === action.type) ||
      ['show_chart', 'open_workspace'].includes(action.type) && last?.actions.some(item => ['show_chart', 'open_workspace'].includes(item.type));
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
    if (action.type === 'set_basemap') next.basemap = action.target;
    else if (action.type === 'set_flood_overlay') next.geoAiFlood = { value: action.target === 'on', token };
    else if (action.type === 'set_territory_focus') next.territoryFocus = action.target === 'on';
    else if (action.type === 'clear_period') next.dateRange = { start: null, end: null };
    else if (action.type === 'select_commune') {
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
      if (['drainage-density','river-distance-raster'].includes(layer.id)) next.layers.rivers = true;
    } else if (action.type === 'show_chart' || action.type === 'open_workspace') {
      if (action.code) next.selectedCommuneCode = action.code;
      next.chartTarget = action;
      next.chartActionToken = token;
    } else {
      next.dateRange = { start: action.start, end: action.end };
      if (action.view === 'analytics') next.chartActionToken = token;
    }
  }
  return next;
}

export function GeoAiPanel({ entry, entries, boundaryEntries=[], activeLayers, onClose }) {
  const [question, setQuestion] = useState('');
  const scroll = useRef(null);
  const reduced = useReducedMotion();
  const { state, setState, conversation, setConversation, conversationContext, setConversationContext, geoAiRequest } = useMapState();
  const pending = conversation.at(-1)?.loading;
  const page=pageNow(), lang=uiLanguage(), fr=lang==='fr';
  const forecast=page==='explore-map'?state.viewContext?.mapForecast:page==='forecasts'?(state.viewContext?.forecastMap||state.viewContext?.forecast):null;
  const [notificationStatus,setNotificationStatus]=useState(null);
  useEffect(()=>{
    if(page!=='alerts'){setNotificationStatus(null);return;}
    let alive=true;
    async function refresh(){try{
      const r=await fetch(import.meta.env.VITE_TERRALERT_NOTIFICATIONS==='1'?'/notification-summary':'/notification-lab',{cache:'no-store'});
      if(!r.ok)throw Error();
      const d=await r.json();
      if(alive)setNotificationStatus({enabled:d.automaticEnabled===true,email:d.configured?.email===true,telegram:d.configured?.telegram===true,lastScan:d.lastScan,scanError:Boolean(d.scanError),candidates:d.summary?.candidates,acceptedToday:d.summary?.acceptedToday});
    }catch{if(alive)setNotificationStatus(null)}}
    void refresh();const timer=setInterval(refresh,15000);
    return ()=>{alive=false;clearInterval(timer)};
  },[page]);
  const chartView=page==='analytics'?state.viewContext?.chartSummary:null;
  const liveContext={page,commune:chartView?(chartView.regional?(fr?'Toutes les communes':'All communes'):chartView.commune):forecast?.selectedCode?entries.find(e=>e.code===forecast.selectedCode)?.name:state.selectedCommuneCode?entry?.name:null,code:chartView?chartView.code:forecast?.selectedCode||state.selectedCommuneCode,forecast,simulation:page==='simulation'?state.viewContext?.simulation:null,chartSummary:page==='analytics'?state.viewContext?.chartSummary:null,notifications:page==='alerts'?notificationStatus:null};
  const suggestions=page==='simulation'?[fr?'Pourquoi l’eau monte-t-elle ?':'Why is the water rising?']:page==='alerts'?[fr?'Pourquoi je ne reçois pas d’alertes aujourd’hui ?':'Why have I not received alerts today?']:page==='analytics'?[fr?'Explique ce graphique':'Explain this chart',fr?'Explique le pic de ce graphique':'Explain this chart peak']:forecast?.time?[fr?'Explique cette prévision':'Explain this forecast']: [fr?'Quel est mon contexte ?':'What is my current context?'];

  const status = useApiQuery(endpoints.geoAiStatus, { pollMs: 15_000 });
  const provider = status.data?.state ?? (status.status === 'error' ? 'unavailable' : 'fallback');
  const reference = conversationContext?.referenced_communes;
  const discussed = page!=='analytics' && reference?.length === 1 && entries.find(item => item.code === reference[0] && item.code !== entry?.code);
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
    if (target) target.scrollTop = target.scrollHeight;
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
      const local=contextReply(prompt,liveContext,lang);
      if(local){resolve({...local,context:conversationContext});return;}
      const pendingSelection=conversation.at(-1)?.response?.needsCommune===true;
      const criterion=facilityCriterion(prompt);
      let facilityResponse=null;
      if(criterion&&(criterion.ranked||pendingSelection)){
        const askWhich=fr?'Quelle commune souhaitez-vous sélectionner ?':'Which commune would you like to select?';
        if(criterion.kind==='university'){
          facilityResponse={status:'ok',actions:[],needsCommune:pendingSelection,answer:(fr?'Les universités ne sont pas classées séparément dans les données OSM de TERRALERT. Je ne peux pas les classer de manière fiable. Je peux comparer les écoles, hôpitaux, cliniques, casernes ou tous les équipements cartographiés.':'Universities are not separately classified in TERRALERT’s OSM dataset. I cannot rank them reliably. I can compare schools, hospitals, clinics, fire stations or all mapped facilities.')+(pendingSelection?'\n\n'+askWhich:'')};
        }else{
          const layer=await vectors.facilities.load();
          const ranking=rankFacilities(layer.features,boundaryEntries,criterion);
          if(!ranking||ranking.unmatched>0){
            facilityResponse={status:'ok',actions:[],needsCommune:pendingSelection,answer:fr?'Le classement fiable nécessite les limites des 11 communes et une attribution spatiale complète des équipements.':'A reliable ranking requires all 11 commune boundaries and complete spatial assignment of the mapped facilities.'};
          }else{
            const winner=ranking.winners[0];
            const select=pendingSelection||/select|zoom|focus|selectionne|choisis/i.test(prompt);
            const label=criterion.kind==='all'?(fr?'équipements cartographiés':'mapped facilities'):({school:fr?'écoles':'schools',hospital:fr?'hôpitaux':'hospitals',clinic:fr?'cliniques':'clinics',fire_station:fr?'casernes':'fire stations'})[criterion.kind];
            facilityResponse={status:'ok',actions:select&&ranking.winners.length===1?[{type:'select_commune',commune_code:winner.code}]:[],needsCommune:select&&ranking.winners.length!==1,answer:ranking.winners.map(r=>r.name).join(', ')+' — '+winner.count+' '+label+'. '+(fr?'Source : couche OpenStreetMap de TERRALERT ; ce classement ne constitue pas un recensement exhaustif.':'Source: TERRALERT’s OpenStreetMap layer; this is not a comprehensive census.')+(ranking.winners.length>1&&select?'\n\n'+askWhich:'')};
          }
        }
      }
      const delegated=delegatedActions(prompt,entries,liveContext.code,conversation.at(-1)?.response?.needsCommune===true);
      const response = facilityResponse??(delegated?{status:'ok',language:lang,answer:delegated.actions.map(a=>a.type==='select_commune'?(fr?'Sélectionner ':'Select ')+entries.find(e=>e.code===a.commune_code)?.name:a.type==='navigate'?(fr?'Ouvrir la carte interactive':'Open Explore Map'):a.type==='show_layer'?(fr?'Afficher le réseau hydrographique':'Show river network'):(fr?'Afficher la prévision d’inondation':'Show flood forecast')).join(' · ')+(delegated.needsCommune?(delegated.actions.length?'\n\n':'')+(fr?'Quelle commune souhaitez-vous sélectionner ?':'Which commune would you like to select?'):'') ,actions:delegated.actions,needsCommune:delegated.needsCommune}:readGeoAiReply(await request(endpoints.geoAi, { signal: controller.signal, body: {
        question: prompt,
        preferred_language:lang, current_page:page, selected_forecast_time:forecast?.time||null, selected_forecast_hazard:forecast?.hazard||null,
        history: conversation
          .filter(turn => !turn.loading && turn.response?.answer)
          .slice(-12)
          .map(turn => ({
            user: turn.prompt.slice(0, 500),
            assistant: turn.response.answer.slice(0, 1500)
          })),
        commune_code: liveContext.code ?? entry?.code ?? state.selectedCommuneCode,
        selected_commune_code: liveContext.code,
        layers: activeLayers.map(layer => layer.id), bounds: state.bounds,
        dashboard_flood_open: state.dashboardFloodOpen === true,
        start_date: state.dateRange.start, end_date: state.dateRange.end, context: page==='analytics'&&state.chart?{...conversationContext,chart:state.chart,commune_codes:state.chart.commune_codes,referenced_communes:state.chart.commune_codes}:conversationContext, chart: page==='analytics'?state.chart:null,
      } })));
      if (controller.signal.aborted) return;
      const validated = response.status === 'ok' ? validateMapActions(response.actions, entries) : [];
      const actions = page==='explore-map'&&!validated.some(a=>a.type==='navigate')?validated.filter(a=>a.type!=='select_commune'||a.code!==state.selectedCommuneCode):validated;
      setConversationContext(response.context ?? conversationContext);
      if (response.actions?.length && response.status === 'ok' && !validated.length) {
        resolve({ ...response, answer: 'The requested view changes could not be validated.' });
        return;
      }
      const batches = actionBatches(actions);
      for (const [index, batch] of batches.entries()) {
        if (controller.signal.aborted) return;
        const token = id + '-' + index;
        if (batch.view === 'navigate' || batch.view === 'set_theme') {
          const action = batch.actions[0];
          if (batch.view === 'navigate') window.location.hash = '/' + action.target;
          else setState(current => ({ ...current, geoAiTheme: { value: action.target, token } }));
          const selector = batch.view === 'navigate' ? `.top-nav a[href="#/${action.target}"][aria-current="page"]` : `html[data-theme="${action.target}"]`;
          if (!await waitForView(selector, controller.signal)) {
            if (!controller.signal.aborted) resolve({ ...response, answer: 'I could not confirm the requested dashboard change.' });
            return;
          }
          continue;
        }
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
        resolve({ ...response, needsCommune: response.needsCommune ?? (pendingSelection && !actions.some(a=>a.type==='select_commune')), mapUpdated: actions.length > 0 });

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
      <h2 id="geoai-title"><Sparkles size={20} aria-hidden="true" /> {t("GeoAI assistant")}</h2>
      <div className="geoai-heading-actions">
        <IconButton icon={RotateCcw} label="New GeoAI conversation" disabled={!conversation.length}
          onClick={resetConversation} />
        <IconButton icon={X} label="Close GeoAI" onClick={onClose} />
      </div>
    </div>
    <p className="scope-line">{t(studyArea.label)}</p>
    <p className="muted geoai-provider" role="status" title={status.data?.model}>{status.status === 'loading' ? 'Checking model…' : providerLabel[provider]}</p>
    <div className="context-chips" aria-label={fr?'Contexte actuel':'Current context'}>
      <span>● {fr?'Contexte actif':'Live context'}</span><span>{pageNames[page]?.[fr?1:0]||page}</span><span>{lang.toUpperCase()}</span>
      {forecast?.time&&<span>{clock.format(new Date(forecast.time))} · {forecast.hazard}</span>}
      {page==='simulation'&&liveContext.simulation&&<span>{liveContext.simulation.rainfall} mm/h · {liveContext.simulation.duration} h</span>}
      {page==='analytics'&&state.chart&&<span>{t(state.viewContext?.chartSummary?.label||state.chart.measure)}</span>}
      {page==='alerts'&&notificationStatus&&<span>{notificationStatus.enabled?(fr?'Envoi actif':'Sending enabled'):(fr?'En pause':'Paused')}</span>}

      <span><MapPin size={14} aria-hidden="true" />{liveContext.commune??(fr?'Aucune commune sélectionnée':'No commune selected')}</span>
      {discussed && <span>Discussing {discussed.name}</span>}
      {state.dateRange.start && <span>{state.dateRange.start}–{state.dateRange.end}</span>}
    </div>
    <div className="geoai-conversation" ref={scroll} role="log" aria-label="Conversation">
      {!conversation.length && <p className="muted geoai-introduction">{t("Ask what a map layer, weather trend or hazard assessment means for a commune.")}</p>}
      {conversation.map(turn => <div className="geoai-turn" key={turn.id}>
        <m.p className="geoai-prompt" variants={rise} initial={reduced ? false : 'initial'} animate="enter">
          <span className="visually-hidden">You. </span>{turn.prompt}
        </m.p>
        <AnimatePresence initial={false} mode="wait">
          {turn.loading ? <m.div className="geoai-reply typing" key="pending" exit={{ opacity: 0 }} role="status">
            <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>{t("Checking…")}</span>
          </m.div> : <m.div className="geoai-reply" key="answer" variants={rise} initial={reduced ? false : 'initial'} animate="enter">
            <span className="visually-hidden">GeoAI. </span>
            <GeoAiInsight visual={turn.response?.visual} />
            <div className="geoai-answer"><SmartText text={turn.response?.answer} /></div>
            {turn.response?.generated_explanation &&
              <div className="geoai-explanation"><SmartText text={turn.response.generated_explanation} /></div>}
            {Array.isArray(turn.response?.references) && turn.response.references.some(ref => ref?.file) && <details className="geoai-sources">
              <summary>{turn.response.language === 'fr' ? 'Sources scientifiques' : 'Scientific sources'}</summary>
              <ul>{turn.response.references.filter(ref => typeof ref?.file === 'string' && ref.file.length).map(({ file, section, starting_line }) => {
                const line = Number.isInteger(starting_line) && starting_line > 0 ? starting_line : null;
                const href = '/api/environment/science/source?file=' + encodeURIComponent(file) + (line ? '#L' + line : '');
                return <li key={file + section + starting_line}><strong>{section || file.split('/').at(-1)}</strong>
                  <a href={href} target="_blank" rel="noopener noreferrer"><code>{file}{line ? ':' + line : ''}</code></a></li>;
              })}</ul>
            </details>}
            {turn.response?.mapUpdated && <p className="muted freshness">{t("Map or chart updated")}</p>}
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
    <div className="context-chips">{suggestions.map(q=><button type="button" className="text-button" disabled={pending} key={q} onClick={()=>ask(q)}>{q}</button>)}</div>
    {false && state.chart && <button className="text-button geoai-explain-button" type="button" disabled={pending}
      onClick={() => ask('Explain this chart')}>{t("Explain current chart")}</button>}
    <form className="question-form" onSubmit={event => { event.preventDefault(); ask(question.trim()); }}>
      <input value={question} onChange={event => setQuestion(event.target.value)} maxLength={500}
        aria-label={t("Ask GeoAI")} placeholder="Ask about weather or a commune…" />
      <IconButton icon={ArrowUp} label="Send question" type="submit" disabled={!question.trim() || pending} />
    </form>
  </m.aside>;
}
