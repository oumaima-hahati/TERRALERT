import {t} from '../../i18n/ui.mjs';
import { Wallet } from 'lucide-react';
const money=n=>Number.isFinite(n)?new Intl.NumberFormat('en-GB',{maximumFractionDigits:0}).format(n)+' DH':'Unavailable';
const labels={heatwave:'Heatwave',coldwave:'Cold wave',flood:'Flood',wildfire:'Fire weather'};
export function AutomaticEconomic({data,filter}){
 const kinds=Object.keys(labels).filter(k=>(filter==='all'||filter===k)&&data.summary[k]?.communes>0);
 if(!kinds.length)return null;
 return <div className="impact-economic-auto"><h3 className="impact-divider">{t("Potential financial losses")}</h3>
 {kinds.map(k=>{const s=data.summary[k],e=s.economic;return <div key={k} className="impact-money"><Wallet size={20}/><div>
 <span>{labels[k]} · {s.communes} communes</span>
 <strong>{e&&Number.isFinite(e.low)&&Number.isFinite(e.high)?money(e.low)+' – '+money(e.high):'Not estimated'}</strong>
 {e?.kind==='output_sensitivity'&&<><small>Conditional output loss · assumed 1–5% reduction</small><small>Central scenario (3%): {money(e.central)}</small><small>Economic activity over event period: {money(e.output_proxy)}</small></>}
 {e?.kind==='reviewed_building_scenario'&&<small>Reviewed conditional building damage</small>}
 <details><summary>{t("Sources and assumptions")}</summary><p className="impact-note">{e?.reason||'Economic inputs unavailable.'}</p>{e?.source_url&&<a href={e.source_url} target="_blank" rel="noreferrer">{e.source} · {money(e.gdp_per_person)}/person/year</a>}<p className="impact-note">Not a predicted loss or official warning.</p></details>
 </div></div>})}<p className="impact-note">Hazard amounts are separate; overlapping losses are not added together.</p></div>;
}
