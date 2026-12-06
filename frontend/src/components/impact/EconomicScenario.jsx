import {t} from '../../i18n/ui.mjs';
import { useState } from 'react';
import { Wallet } from 'lucide-react';
import './impact.css';

const price={low:4500,high:6000};
const money=n=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:0}).format(n)+' DH';
export function scenarioDamage(area,fraction){
  if(!Number.isFinite(area)||area<=0||area>1e9||!Number.isFinite(fraction)||fraction<0||fraction>100)return null;
  return {assetLow:area*price.low,assetHigh:area*price.high,low:area*price.low*fraction/100,high:area*price.high*fraction/100};
}
export function EconomicScenario(){
  const [area,setArea]=useState('1000');
  const [fraction,setFraction]=useState(20);
  const result=scenarioDamage(area.trim()?Number(area):NaN,fraction);
  return <section className="impact-card panel" aria-label="Flood economic scenario">
    <div className="impact-heading"><div><p className="eyebrow">Planning scenario · Flooding</p><h3>{t("Economic impact")}</h3></div><Wallet size={22} aria-hidden="true"/></div>
    <p className="impact-note">Explore potential building damage using Moroccan construction prices. Example inputs are assumptions, not a live forecast.</p>
    <div className="impact-scenario-controls">
      <label>Assumed affected floor area (m²)<input type="number" min="1" max="1000000000" value={area} onChange={e=>setArea(e.target.value)}/></label>
      <label>Assumed damage share: {fraction}%<input type="range" min="0" max="100" step="5" value={fraction} onChange={e=>setFraction(Number(e.target.value))}/></label>
    </div>
    <div className="impact-money" aria-live="polite"><Wallet size={22}/><div><span>Conditional building damage</span><strong style={{fontSize:'1.45rem'}}>{result?money(result.low)+' – '+money(result.high):'Enter a valid floor area'}</strong><small>Not predicted losses</small></div></div>
    <div className="impact-grid"><div className="impact-metric"><span>Construction benchmark</span><strong>4,500–6,000 DH/m²</strong></div><div className="impact-metric"><span>Conditional replacement cost</span><strong>{result?money(result.assetLow)+' – '+money(result.assetHigh):'Unavailable'}</strong></div></div>
    <details className="impact-note"><summary>Sources and calculation</summary><p>Area × construction cost per m² × assumed damage share. The benchmark is a national professional estimate for good-standard construction, not a Tangier-specific valuation or a calibrated maximum flood damage function.</p><p><a href="https://sigma-icc.ma/en/conseil-prix-construction-m2-maroc.html" target="_blank" rel="noreferrer">SIGMA ICC · 16 November 2026</a> · <a href="https://www.data.gov.ma/data/dataset/cout-de-construction-au-niveau-regional" target="_blank" rel="noreferrer">Official regional cost dataset (units to verify)</a></p><p>Land, business interruption, contents and infrastructure are excluded. The damage share is user-selected, not inferred from a flood score or water depth.</p></details>
  </section>;
}
