import {t} from '../i18n/ui.mjs';
import {Flame,Waves,Sun,Snowflake,ArrowRight,CheckCircle2} from 'lucide-react';
import {collectAdvisories,thermalIsCurrent} from './alert-advisories.mjs';
const presentation={
 Wildfire:{title:'Wildfire danger',Icon:Flame,color:'#e16c4d',reason:'Fire-weather conditions may support fire spread if ignition occurs.'},
 Flood:{title:'Flood risk',Icon:Waves,color:'#438dc9',reason:'Rainfall and the experimental flood model meet elevated screening criteria.'},
 Heatwave:{title:'Heatwave',Icon:Sun,color:'#d99a35',reason:'Unusually high temperatures meet the consecutive-day criteria.'},
 'Cold wave':{title:'Cold wave',Icon:Snowflake,color:'#7197d9',reason:'Unusually low temperatures meet the consecutive-day criteria.'}
};
export function AlertAdvisories({rows,flood,inspect,regionStatus,simulated=false}) {
 const items=collectAdvisories(rows,flood);
 const complete=rows.length===11&&rows.every(r=>r.wildfire?.freshness==='fresh'&&thermalIsCurrent(r.thermal))&&flood?.data?.freshness==='fresh'&&flood?.meta?.freshness==='fresh';
 const localTest=import.meta.env.VITE_TERRALERT_LOCAL_ALERT_TEST==='1'&&['127.0.0.1','localhost'].includes(window.location.hostname);
 return <section className="panel simple-alerts" aria-labelledby="advisory-title">
  <div className="monitor-section-heading"><h2 id="advisory-title">{t(simulated?'Alert simulation':'Risk alerts')}</h2>
  {localTest&&<div className="simple-alert-actions">{simulated?<><a className="alert-test-link inline-link" href="/?alertTest=all#/alerts">{t("All hazards")}</a><a className="alert-test-link inline-link" href="/?alertTest=below-threshold#/alerts">No-risk test</a><a className="alert-test-link inline-link" href="/#/alerts">Exit simulation</a></>:<a className="alert-test-link inline-link" href="/?alertTest=all#/alerts">Test alerts</a>}</div>}</div>
  {simulated&&<p className="simulation-mode-label">SIMULATION MODE — NOT REAL WARNINGS</p>}
  {items.length?<div className="simple-alert-grid">{items.map(item=>{
    const {title,Icon,color,reason}=presentation[item.hazard];
    const severity=item.hazard==='Wildfire'?item.classification:item.hazard==='Flood'?item.classification:'Duration rule met';
    return <article className="simple-alert-card" data-hazard={{Wildfire:'wildfire',Flood:'flood',Heatwave:'heatwave','Cold wave':'coldwave'}[item.hazard]} key={item.code+item.hazard}>
     <div className="simple-alert-head"><Icon size={26} color={color} aria-hidden="true"/><div><h3>{t(title)}</h3><p className="muted">{item.name} · {String(item.date??'Unavailable').replace('T',' ').replace('Z',' UTC')}</p></div><span className="simple-alert-severity">{t(severity)}</span></div>
     <p>{t(reason)}</p>
     {!simulated&&<button type="button" className="text-link" onClick={()=>inspect(item.code,'forecasts')}>{t("View forecast")} <ArrowRight size={14}/></button>}
    </article>;
  })}</div>:<div className="simple-alert-empty"><CheckCircle2 size={27} aria-hidden="true"/><div><h3>{t(regionStatus==='loading'?'Checking forecasts…':'No active risk alerts')}</h3><p className="muted">{t("Monitoring is ongoing.")}</p></div></div>}
  <p className="panel-note">{t(simulated?'Simulated examples — not real warnings.':complete?'Research assessments, not official warnings.':'Some forecast data may be unavailable. Research assessments, not official warnings.')}</p>
 </section>;
}
