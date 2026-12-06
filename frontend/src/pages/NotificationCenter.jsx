import {t,uiLanguage} from '../i18n/ui.mjs';
import {useCallback,useEffect,useState} from 'react';
import {BellRing,Mail,Send,Plus,Trash2,Settings2,ChevronDown,ChevronUp} from 'lucide-react';
import './notification-center.css';
import {localizedSimulation} from '../i18n/alert-language.mjs';

const production=import.meta.env.VITE_TERRALERT_NOTIFICATIONS==='1';
const hazards=['Flood','Wildfire','Heatwave','Cold wave'];
const initial={name:'',channel:'email',address:'',hazards,minimumPriority:'High priority',language:'en',authorized:false};
export function NotificationCenter(){
 const [adminKey,setAdminKey]=useState(''),[keyInput,setKeyInput]=useState(''),[locked,setLocked]=useState(production);
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [simulation,setSimulation]=useState(null);
 const [open,setOpen]=useState(false),[form,setForm]=useState(null),[notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{if(production&&!adminKey)return;try{
  const r=await fetch('/notification-lab',{cache:'no-store',headers:production?{'X-Terralert-Admin':adminKey}:{}});
  if(r.status===401||r.status===403){setLocked(true);setData(null);setError('Invalid administrator key or access denied.');return;}
  if(!r.ok)throw Error('Notification service unavailable');
  setLocked(false);setError('');
  setData(await r.json());
 }catch{setError('Notification service unavailable.')}} ,[adminKey]);
 useEffect(()=>{void refresh();const t=setInterval(refresh,15000);return()=>clearInterval(t)},[refresh]);
 async function act(body){
  setBusy(true);setError('');setNotice('');
  try{
   const r=await fetch('/notification-lab',{method:'POST',headers:{'Content-Type':'application/json','X-Terralert-Lab':'1',...(production?{'X-Terralert-Admin':adminKey}:{})},body:JSON.stringify(body)});
   const v=await r.json();if(!r.ok)throw Error(v.error||'Request failed');
   setData(v);return v;
  }catch(e){setError(e.message);return null}finally{setBusy(false)}
 }
 const pending=r=>r.channel==='telegram'&&Boolean(r.linkCode);
 const patch=values=>setForm(f=>({...f,...values}));
 const count=data?.recipients.length??0;
 const ready=Object.values(data?.configured??{}).some(Boolean);
 const status=!data?'Connecting…':!data.automaticEnabled?'Paused':!ready?'Sender setup required':data.scanError?'Some forecasts unavailable':'Monitoring active';
 async function save(e){
  e.preventDefault();
  if((form.channel!=='telegram'&&!form.authorized)||!form.hazards.length)return;
  const payload={...form,deliveryMode:'automatic',autoDraft:false,name:form.name.trim()||form.address.trim()};
  const result=await act({...payload,action:form.id?'recipient-policy':'recipient'});
  if(result){setForm(null);setNotice(form.channel==='telegram'?'Recipient saved. Share the connection link if authorization is pending.':'Recipient saved. Matching advisories will be sent automatically when the channel is ready.')}
 }
 async function simulate(e){
  e.preventDefault();
  if(!simulation||!window.confirm(t("Send a clearly labeled fictional alert to this authorized recipient?")))return;
  const result=await act({action:'recipient-test',recipientId:simulation.id,simulation:true,hazard:simulation.hazard,language:simulation.language});
  if(result){setSimulation(null);setNotice(result.testResult==='provider-accepted'?'Simulation accepted by the messaging provider. Check the recipient chat or inbox.':'Simulation delivery could not be confirmed.')}
 }
 if(production&&locked)return <section className="panel notification-center"><h2>{t('Notifications')}</h2><p className="panel-note">{t('Administrator access required to manage notification recipients.')}</p><form className="notification-form" onSubmit={e=>{e.preventDefault();setAdminKey(keyInput);setKeyInput('')}}><label>{t('Notification administrator key')}<input type="password" autoComplete="off" value={keyInput} onChange={e=>setKeyInput(e.target.value)} required/></label><button className="text-button" type="submit">{t('Unlock settings')}</button></form>{error&&<p role="alert">{t(error)}</p>}</section>;
 return <section className="panel notification-center" aria-labelledby="notification-title">
  <div className="notification-header">
   <div className="notification-heading"><BellRing size={22} aria-hidden="true"/><div><h2 id="notification-title">{t("Notifications")}</h2><p>{t("Automatic email and Telegram research advisories.")}</p></div></div>
   <div className="notification-header-actions"><span className="notification-state"><i data-active={Boolean(data?.automaticEnabled&&ready)}/>{t(status)}</span>
    <button className="text-button notification-manage" type="button" aria-expanded={open} aria-controls="notification-settings" onClick={()=>{setOpen(v=>!v);setNotice('')}}><Settings2 size={16}/> {t("Manage")}{open?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button></div>
  </div>
  {!open&&<p className="notification-summary">{uiLanguage()==='fr'?count+' destinataire(s) configuré(s) · Aucune validation individuelle requise.':count+' '+(count===1?'recipient':'recipients')+' configured · No approval required for matching advisories.'}</p>}
  {open&&<div id="notification-settings" className="notification-settings">
   <div className="notification-controls">{production&&<button className="text-button" type="button" onClick={()=>{setAdminKey('');setData(null);setLocked(true);setOpen(false)}}>{t("Lock settings")}</button>}
    <label className="notification-toggle"><input type="checkbox" checked={Boolean(data?.automaticEnabled)} disabled={!data||busy} onChange={e=>{const enabled=e.target.checked;if(!enabled||window.confirm(t("Enable automatic research advisories for authorized recipients?")))void act({action:'automatic-settings',enabled,confirm:true})}}/> {t("Automatic sending")}</label>
    <div className="notification-channels"><span><Mail size={14}/> {t("Email")} · {t(data?.configured.email?'Ready':'Setup needed')}</span><span><Send size={14}/> Telegram · {t(data?.configured.telegram?'Ready':'Setup needed')}</span></div>
    <button type="button" className="text-button" disabled={busy||!data} onClick={()=>{setForm({...initial,language:uiLanguage()==='fr'?'fr':'en',hazards:[...hazards]});setNotice('');setError('')}}><Plus size={16}/> {t("Add recipient")}</button>
   </div>
   {data?.configured.telegram&&!data.recipients.some(r=>r.channel==='telegram')&&<p className="panel-note">{t("Telegram is ready. Add a Telegram recipient and connect their account to unlock Simulate alert.")}</p>}
   {!ready&&<p className="panel-note">{t("Email and Telegram sender accounts have not been connected yet.")}</p>}
   {data?.scanError&&<p className="panel-note">{data.scanError}</p>}
   {data?.recipients.length>0?<div className="notification-recipients">{data.recipients.map(r=><div className="notification-recipient" key={r.id}>
    <div className="notification-recipient-icon">{r.channel==='email'?<Mail size={17}/>:<Send size={17}/>}</div>
    <div className="notification-recipient-info"><strong>{r.name}</strong><small>{r.telegramUsername?'@'+r.telegramUsername:r.address} · {r.hazards.length===4?t('All hazards'):r.hazards.map(t).join(', ')} · {t(r.minimumPriority==='Urgent'?'Urgent only':'High + urgent')} · {r.language==='fr'?'FR':'EN'}{pending(r)?' · '+t('Awaiting Start'):r.deliveryMode!=='automatic'||!r.authorized?' · '+t('Not activated'):''}</small></div>
    {pending(r)&&<button type="button" className="text-button" onClick={async()=>{try{await navigator.clipboard.writeText('https://t.me/'+(data.botUsername||'TERRALERT_Alerts_bot')+'?start='+r.linkCode);setNotice('Connection link copied. Send it to @'+r.telegramUsername+' and ask them to press Start.')}catch{setError('Could not copy connection link.')}}}>{t("Copy invite")}</button>}
    {pending(r)&&<a className="text-button" href={'https://t.me/'+(data.botUsername||'TERRALERT_Alerts_bot')+'?start='+r.linkCode} target="_blank" rel="noreferrer">{t("Open bot")}</a>}
    {!pending(r)&&data.configured[r.channel]&&r.authorized&&r.deliveryMode==='automatic'&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setSimulation({id:r.id,name:r.name,hazards:r.hazards,hazard:r.hazards[0],language:r.language||'en'});setNotice('')}}>{t("Simulate alert")}</button>}
    <button type="button" className="text-button" disabled={busy} onClick={()=>{setForm({...r,language:r.language||'en',hazards:[...r.hazards]});setNotice('')}}>{t("Edit")}</button>
    <button type="button" className="text-button notification-remove" aria-label={'Remove '+r.name} disabled={busy} onClick={()=>{if(window.confirm(t("Remove this notification recipient?")))void act({action:'remove',id:r.id});if(form?.id===r.id)setForm(null)}}><Trash2 size={16}/></button>
   </div>)}</div>:<p className="panel-note">{t("No recipients yet. Add an authorized email address or Telegram chat.")}</p>}
   {simulation&&<form className="notification-form" onSubmit={simulate}>
    <h3>{t("Simulate alert")}</h3>
    <p className="panel-note">{uiLanguage()==='fr'?'Envoyer un avis fictif à '+simulation.name+'. Aucune prévision réelle n’est modifiée.':'Send a fictional research advisory to '+simulation.name+'. No real forecast is changed.'}</p>
    <div className="notification-form-grid"><label>{t("Hazard")}<select value={simulation.hazard} onChange={e=>setSimulation(v=>({...v,hazard:e.target.value}))}>{simulation.hazards.map(h=><option key={h} value={h}>{t(h)}</option>)}</select></label><label>{t("Message language")}<select value={simulation.language} onChange={e=>setSimulation(v=>({...v,language:e.target.value}))}><option value="en">English</option><option value="fr">Français</option></select></label></div>
    <div className="notification-message-preview"><strong>{t("Message preview")}</strong><pre>{localizedSimulation(simulation.hazard,simulation.language)}</pre></div>
    <div className="notification-form-actions"><button className="text-button" type="submit" disabled={busy}>{t("Send simulation")}</button><button className="text-button" type="button" onClick={()=>setSimulation(null)}>{t("Cancel")}</button></div>
   </form>}
   {form&&<form className="notification-form" onSubmit={save}>
    <h3>{t(form.id?'Edit recipient':'New recipient')}</h3>
    <div className="notification-form-grid">
     <label>{t("Channel")}<select value={form.channel} disabled={Boolean(form.id)} onChange={e=>patch({channel:e.target.value,address:''})}><option value="email">{t("Email")}</option><option value="telegram">Telegram</option></select></label>
     <label>{t(form.channel==='email'?'Email address':'Telegram username')}<input required type={form.channel==='email'?'email':'text'} value={form.address} disabled={Boolean(form.id)} pattern={form.channel==='telegram'&&!form.id?'@?[A-Za-z][A-Za-z0-9_]{4,31}':undefined} maxLength={254} onChange={e=>patch({address:e.target.value})} placeholder={form.channel==='email'?'recipient@example.org':'@username'}/></label>
     <label>{t("Label (optional)")}<input maxLength={80} value={form.name} onChange={e=>patch({name:e.target.value})} placeholder="e.g. Civil Protection"/></label>
     <label>{t("Message language")}<select value={form.language||'en'} onChange={e=>patch({language:e.target.value})}><option value="en">English</option><option value="fr">Français</option></select></label>
     <label>{t("Notify when")}<select value={form.minimumPriority} onChange={e=>patch({minimumPriority:e.target.value})}><option value="High priority">{t("High priority or urgent")}</option><option value="Urgent">{t("Urgent only")}</option></select></label>
    </div>
    <fieldset><legend>{t("Hazards")}</legend><div className="notification-checks">{hazards.map(h=><label key={h}><input type="checkbox" checked={form.hazards.includes(h)} onChange={e=>patch({hazards:e.target.checked?[...form.hazards,h]:form.hazards.filter(x=>x!==h)})}/>{t(h)}</label>)}</div></fieldset>
    {form.channel==='telegram'&&!form.id&&<p className="panel-note">{t("Share the invitation link after saving. The recipient must press Start to authorize and connect their account.")}</p>}
    {(form.channel==='email'||Boolean(form.id&&!pending(form)))&&<label className="notification-toggle"><input type="checkbox" checked={form.authorized} onChange={e=>patch({authorized:e.target.checked})}/> {t("Recipient agrees to receive research advisories.")}</label>}
    <div className="notification-form-actions"><button type="submit" className="text-button" disabled={busy||(form.channel==='email'&&!form.authorized)||!form.hazards.length}>{t("Save recipient")}</button><button type="button" className="text-button" onClick={()=>setForm(null)}>{t("Cancel")}</button></div>
   </form>}
   <p className="panel-note">{t("Messages use fresh qualifying forecasts and are not official emergency warnings. No per-alert approval is needed.")}</p>
  </div>}
  {error&&<p className="notification-error" role="alert">{t(error)}</p>}{notice&&<p className="notification-notice" role="status">{t(notice)}</p>}
 </section>;
}
