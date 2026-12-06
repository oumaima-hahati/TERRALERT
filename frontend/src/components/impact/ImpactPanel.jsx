import {t} from '../../i18n/ui.mjs';
import { useState } from 'react';
import { Users, Shield, Wallet, FileText, ChevronDown, Waves, Flame, Sun, Snowflake, House } from 'lucide-react';
import { useApiQuery } from '../../hooks/useApiQuery';
import { useFloodForecast } from '../map/FloodForecast';
import './impact.css';
import { EconomicScenario } from './EconomicScenario';
import { AutomaticEconomic } from './AutomaticEconomic';
const labels={flood:'Flood',wildfire:'Fire weather',heatwave:'Heatwave',coldwave:'Cold wave'};
const icons={flood:Waves,wildfire:Flame,heatwave:Sun,coldwave:Snowflake};
const fmt=n=>Number.isFinite(n)?new Intl.NumberFormat('en-GB',{maximumFractionDigits:1}).format(n):'Unavailable';
const moment=s=>s&&Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Casablanca'}).format(new Date(s)):'Unavailable';
const metrics=[['population','Legal population',Users],['children','Children under 15 (est.)',Users],['older','Seniors (60+, est.)',Users],['establishments','Economic establishments',Wallet],['households','Households',House]];
const method='Experimental relative social vulnerability (CRITIC): min-max normalization across 11 communes, weights derived from indicator variation and correlation. Age sensitivity 22.97%, disability 25.24%, precarious housing 28.30%, lack of running water 23.48%. Not a hazard probability or official HCP index.';
const sum=(ps,k)=>ps.length&&ps.every(p=>Number.isFinite(p[k]))?ps.reduce((n,p)=>n+p[k],0):null;
const maxV=ps=>ps.length&&ps.every(p=>Number.isFinite(p.vulnerability))?Math.max(...ps.map(p=>p.vulnerability)):null;
function Metric({icon:Icon,label,value}){return <div className="impact-metric"><Icon size={17} aria-hidden="true"/><span>{label}</span><strong>{value}</strong></div>}
function Coverage({status}){return status&&<small className="impact-coverage">Forecast available for {status.assessed}/{status.total} communes{status.partial?' · Some data missing':''}</small>}
function statusText(key,s){
 if(!s||s.state==='unavailable')return 'Forecast unavailable';
 if(s.state==='event')return {flood:'Elevated flood outlook',wildfire:'High fire danger',heatwave:'Possible heatwave',coldwave:'Possible cold wave'}[key];
 if(key==='flood')return s.state==='monitor'?'Rainfall warrants monitoring':'Rainfall below flood screening level';
 if(key==='wildfire')return 'Fire danger below High';
 if(s.state==='monitor')return key==='heatwave'?'Unusually warm days, but no lasting event':'Unusually cold days, but no lasting event';
 return key==='heatwave'?'No unusual heat expected':'No unusual cold expected';
}
export function useImpactAssessment({code,validAt,runId,includeFlood=true,enabled=true}={}){
 return useApiQuery('/impact/assessment',{query:{commune_code:code,valid_at:validAt,run_id:runId,include_flood:includeFlood},enabled,pollMs:60000});
}
function Profile({profiles,regional=false}){
 if(!profiles.length)return <p className="impact-note">Population data unavailable.</p>;
 const p=Object.fromEntries(metrics.map(([k])=>[k,sum(profiles,k)]));
 return <div className="impact-profile"><h3>{regional?'Population and economy — 11 monitored communes':'Population and economy'}</h3><div className="impact-grid">
 {metrics.map(([k,label,Icon])=><Metric key={k} icon={Icon} label={label} value={fmt(p[k])}/>)}
 <Metric icon={Shield} label={regional?'Highest vulnerability':'Vulnerability index'} value={maxV(profiles)===null?'Unavailable':fmt(maxV(profiles))+'/100'}/>
 </div><p className="impact-note">HCP RGPH 2024 · CEE 2023–2024. Age counts are estimates.</p><details><summary>About the vulnerability index</summary><p className="impact-note">{method}</p></details></div>;
}
function Ranking({profiles}){
 const [measure,setMeasure]=useState('vulnerability');
 const rows=[...profiles].filter(p=>Number.isFinite(p[measure])).sort((a,b)=>b[measure]-a[measure]);
 const scale=measure.startsWith('vulnerability')?100:Math.max(1,...rows.map(p=>p[measure]));
 return <div className="impact-ranking"><label>{t("Compare")} <select value={measure} onChange={e=>setMeasure(e.target.value)}>{[...metrics.map(([k,label])=>[k,label]),['vulnerability','Social vulnerability (CRITIC)'],['vulnerability_equal_normalized','Social vulnerability (equal-weight comparison)']].map(([k,l])=><option value={k} key={k}>{l}</option>)}</select></label>
 {rows.map(p=><div key={p.commune_code} className="impact-rank-row"><span>{p.name}</span><div className="impact-rank-track"><i style={{width:100*p[measure]/scale+'%'}}/></div><strong>{fmt(p[measure])}{measure.startsWith('vulnerability')?'/100':''}</strong></div>)}
 <p className="impact-note">{measure==='vulnerability'?method:measure==='vulnerability_equal_normalized'?'Comparison only: equal weights after normalization.':'HCP RGPH 2024 / CEE 2023–2024. Bars compare commune totals.'}</p></div>;
}
export function HcpComparison(){const h=useApiQuery('/impact/profiles',{pollMs:60000});return <details className="impact-card panel"><summary>HCP population, economy and vulnerability comparisons</summary>{h.status==='ready'?<Ranking profiles={h.data.data}/>:<p className="impact-note">{h.status==='loading'?'Loading census data…':'Census data unavailable.'}</p>}</details>}
function report(data,filter,profiles,code){
 const summary=data.summary[filter];const signals=data.signals.filter(s=>filter==='all'||s.hazard===filter);const popup=window.open('','_blank','width=920,height=800');
 if(!popup){alert('Allow popups to open the report.');return;} popup.opener=null;
 const d=popup.document;d.title='TERRALERT | Impact report';
 const style=d.createElement('style');style.textContent='body{font:14px system-ui;max-width:800px;margin:35px auto;padding:22px;color:#183b37}h1{font-size:30px;margin:8px 0}h2{font-size:18px;margin-top:26px}small,p{line-height:1.5}header{border-bottom:3px solid #398f83;padding-bottom:15px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d8e5e0;padding:9px;text-align:left}th{background:#eef5f2}button{padding:10px 15px;background:#17675e;color:white;border:0;border-radius:6px}@media print{button{display:none}body{margin:0;max-width:none}tr{break-inside:avoid}}';d.head.append(style);
 function el(tag,txt,parent=d.body){const e=d.createElement(tag);e.textContent=txt;parent.append(e);return e;}
 const header=el('header','');el('small','TERRALERT · HCP POPULATION AND ECONOMY',header);el('h1','Territorial impact report',header);el('p',(filter==='all'?'All hazards':labels[filter])+' · '+(code?profiles.find(p=>p.commune_code===code)?.name??code:'11 monitored communes'),header);el('p','Generated: '+new Date().toISOString(),header);
 el('h2','Current forecast coverage');for(const k of Object.keys(labels).filter(k=>filter==='all'||k===filter)){const s=data.status[k];el('p',labels[k]+': '+statusText(k,s)+' ('+s.assessed+'/'+s.total+' communes assessed)');}
 if(data.flood_time&&(filter==='all'||filter==='flood'))el('p','Flood forecast time: '+moment(data.flood_time)+' (Tangier)');
 el('h2','People and establishments in concerned communes');
 el('p','Communes: '+summary.communes+' · Census profiles matched: '+summary.matched);
 for(const [k,label] of metrics)el('p',label+': '+fmt(summary[k]));el('p','Highest vulnerability: '+fmt(summary.vulnerability)+(summary.vulnerability==null?'':'/100'));
 const table=el('table','');const head=el('tr','',table);['Commune','Hazard','Forecast period'].forEach(v=>el('th',v,head));for(const s of signals){const row=el('tr','',table);[s.name,labels[s.hazard],s.period+(s.current_day?' (includes today)':'')].forEach(v=>el('td',v,row));}
 if(filter==='flood'){el('h2','Conditional flood damage');const loss=summary.damage;el('p',loss?fmt(loss.low)+' – '+fmt(loss.high)+' MAD':'Not estimated. Reviewed asset values and damage assumptions are required.');if(loss){if(loss.central!=null)el('p','Central scenario: '+fmt(loss.central)+' MAD');for(const x of loss.scenarios)el('p',x.label+' · '+x.source);}}
 el('h2','Potential financial losses — conditional scenarios');
 for(const k of Object.keys(labels).filter(k=>filter==='all'||k===filter)){
   const s=data.summary[k], e=s?.economic;
   el('h3',labels[k]);
   if(!s?.communes){el('p','No qualifying event in assessed forecasts; financial losses not estimated.');continue;}
   el('p','Residents in concerned areas: '+fmt(s.population)+' · Establishments: '+fmt(s.establishments));
   el('p','Conditional loss range: '+(Number.isFinite(e?.low)&&Number.isFinite(e?.high)?fmt(e.low)+' – '+fmt(e.high)+' DH':'Not estimated'));
   if(Number.isFinite(e?.central))el('p','Central scenario: '+fmt(e.central)+' DH');
   if(Number.isFinite(e?.output_proxy))el('p','Economic activity proxy over event period: '+fmt(e.output_proxy)+' DH');
   if(e?.rates)el('p','Assumed output reductions: '+e.rates.map(r=>fmt(r*100)+'%').join(', '));
   if(e?.person_days)el('p','Population-days: '+fmt(e.person_days));
   if(e?.gdp_per_person)el('p','Regional GDP per capita benchmark: '+fmt(e.gdp_per_person)+' DH/year ('+e.base_year+')');
   el('p',e?.reason||'Required economic inputs unavailable.');
   if(e?.source)el('p','Source: '+e.source);
   if(e?.source_url){const a=el('a',e.source_url);a.href=e.source_url;}
 }
 el('p','Separate hazard scenarios must not be added together; overlapping effects may be double counted.');
 el('h2','Sources and limitations');el('p',data.source+'. '+method);el('p','Counts refer to entire administrative areas, not confirmed affected people. No official emergency warning is issued. Missing forecasts do not imply safety. Financial scenarios are conditional, not predictions.');const b=el('button','Print / Save as PDF');b.onclick=()=>popup.print();
}
export function ImpactPanel({code,compact=false,regionalSummary=false,flood,forecastTime,forecastRun}){
 const ref=useApiQuery('/impact/profiles',{pollMs:60000});const ps=ref.data?.data??[];
 const [filter,setFilter]=useState('all');const [details,setDetails]=useState(false);
 const time=forecastTime||flood?.time;const run=forecastRun||flood?.meta?.run_id;
 const assessment=useImpactAssessment({code,validAt:time,runId:run,includeFlood:!flood||Boolean(time&&run&&flood.meta?.freshness==='fresh')});
 const data=assessment.data;const selected=ps.filter(p=>p.commune_code===code);const s=data?.summary?.[filter];const active=data?.signals?.filter(x=>filter==='all'||x.hazard===filter)??[];
 const has=s?.communes>0;const selectedStatus=filter==='all'?null:data?.status?.[filter];
 return <section className={'impact-card '+(compact?'impact-compact':'panel')} aria-label="HCP population and potential impact">
 <div className="impact-heading"><div><h3>{compact?'Forecast impact':'Potential impact'}</h3></div><Shield size={22} aria-hidden="true"/></div>
 {code&&!compact&&<Profile profiles={selected}/>}
 {code&&compact&&selected.length===1&&<dl className="data-list"><div><dt>{t("Economic establishments")}</dt><dd>{fmt(selected[0].establishments)}</dd></div><div><dt>{t("Social vulnerability")}</dt><dd>{fmt(selected[0].vulnerability)} / 100</dd></div></dl>}
 {code&&compact&&selected.length===1&&<details><summary>About social vulnerability</summary><p className="impact-note">{method} Higher values indicate greater relative sensitivity, not a probability of damage.</p></details>}
 {!code&&regionalSummary&&<details className="impact-regional"><summary>{t("Regional population and vulnerability")}</summary><Profile profiles={ps} regional/><Ranking profiles={ps}/></details>}
 {code&&!compact&&<h3 className="impact-divider">{t("Forecast impact")}</h3>}
 {!compact&&<div className="impact-tabs" role="group" aria-label="Hazard filter">{[['all','All hazards'],...Object.entries(labels)].map(([k,label])=>{const Icon=icons[k];return <button key={k} type="button" aria-pressed={filter===k} onClick={()=>setFilter(k)}>{Icon&&<Icon size={15} aria-hidden="true"/>}{label}</button>})}</div>}
 {assessment.status==='loading'?<div className="impact-skeleton" role="status">{t("Checking forecasts…")}</div>:!data?<p className="impact-note">Impact assessment unavailable. Census profiles remain available.</p>:<>
 {(compact||!has)&&<div className="impact-status-list">{Object.keys(labels).filter(k=>filter==='all'||k===filter).map(k=>{const st=data.status[k];const Icon=icons[k];return <div key={k} data-state={st.state}><Icon size={18}/><div><strong>{labels[k]} · {statusText(k,st)}</strong><Coverage status={st}/></div>{st.concerned>0&&<span>{st.concerned}</span>}</div>})}</div>}
 {has&&<><div className="impact-lead"><strong>{s.communes} commune{s.communes===1?'':'s'} concerned</strong><small>{s.matched}/{s.communes} HCP profiles matched</small></div>
 {!code&&<div className="impact-grid">{metrics.filter(([k])=>k!=='households').map(([k,label,Icon])=><Metric key={k} icon={Icon} label={k==='population'?'Residents in concerned areas':label} value={fmt(s[k])}/>)}<Metric icon={Shield} label="Highest vulnerability" value={s.vulnerability==null?'Unavailable':fmt(s.vulnerability)+'/100'}/></div>}
 <AutomaticEconomic data={data} filter={filter}/>
 {active.some(x=>x.current_day)&&<p className="impact-note">Thermal event includes today. Further monitoring is needed.</p>}
 <p className="impact-note">Counts cover entire communes, not confirmed affected people.</p>
 <button className="impact-more" type="button" aria-expanded={details} onClick={()=>setDetails(v=>!v)}><ChevronDown size={16}/>{details?'Hide':'View'} details</button>
 {details&&<div className="impact-details">{active.map((x,i)=><p key={i}>{x.name} · {labels[x.hazard]} · {x.period}{x.current_day?' (includes today)':''}</p>)}<p>{method}</p>{selectedStatus&&<Coverage status={selectedStatus}/>}<p>Source: {data.source} · {data.storage}</p></div>}
 </>}
 {!has&&<p className="impact-note">No impact total is calculated without a qualifying forecast. This does not establish absence of danger.</p>}
 <button type="button" className="impact-report" onClick={()=>report(data,filter,ps,code)}><FileText size={16}/>{t("View impact report")}</button>
 {Object.values(data.status).some(x=>x.partial)&&<p className="impact-note">Some forecast data may be unavailable; exposure totals only cover identified events.</p>}
 </>}
 {!compact&&!regionalSummary&&filter==='flood'&&<EconomicScenario/>}
 {ref.status==='error'&&<p className="impact-note">HCP data unavailable.</p>}
 </section>;
}
export function InspectorImpact({entry,forecastTime,forecastRun}){
 // If Explore Map has a selected flood frame, use that exact frame and run.
 const fallback=useFloodForecast(!forecastTime);
 return <ImpactPanel code={entry.code} compact flood={forecastTime?undefined:fallback} forecastTime={forecastTime} forecastRun={forecastRun}/>;
}
