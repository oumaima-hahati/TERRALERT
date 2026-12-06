import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLab,eligible,eventKey,message,testAdvisory} from './notification-lab.mjs';

const now=Date.now(), tomorrow=new Date(now+86400000).toISOString().slice(0,10);
const region=high=>({data:Array.from({length:11},(_,i)=>({code:'c'+i,name:'Commune '+i,wildfire:{freshness:'fresh',retrieved_at:new Date(now-1000).toISOString(),data:[{date:tomorrow,index:high&&i===0?35:5,level:high&&i===0?'High':'Low'}]}}))});
function setup(t,{high=true,env={},fail=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'terralert-notif-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let current=high, calls=0, unavailable=fail;
 const fetcher=async url=>{
  if(url.startsWith('https://api.telegram.org/')){calls++;return {ok:true,json:async()=>({ok:true})}}
  if(unavailable)return {ok:false};
  return {ok:true,json:async()=>url.includes('regional-outlook')?region(current):{freshness:'expired'}};
 };
 const lab=createLab({dir,env,fetcher,clock:()=>now});
 return {lab,dir,fetcher,calls:()=>calls,setHigh:x=>current=x,setFail:x=>unavailable=x};
}
const add=async(lab,channel='email',autoDraft=false,address=channel==='email'?'test@example.invalid':'123456')=>{
 const s=await lab.action({action:'recipient',name:'Test operator',channel,address,hazards:['Flood','Wildfire'],autoDraft});return s.recipients[0].id;
};
const queue=async(lab,id,mode='test',key)=>{const s=await lab.action({action:'queue',recipientId:id,hazard:'Flood',mode,key});return s.queue[0]};
test('synthetic examples are explicitly labeled and expired assessments are excluded',()=>{
 const a=testAdvisory();assert.match(message(a,'test'),/SIMULATED EXAMPLE/);
 assert.equal(eligible([{...a,date:'2001-01-01'}],now).length,0);
 assert.equal(eventKey(a),eventKey({...a,reason:'changed'}));
});
test('valid subscription, approval and persistent dry-run history',async t=>{
 const {lab,dir,fetcher,calls}=setup(t);const id=await add(lab);
 const q=await queue(lab,id);assert.equal(q.status,'pending');
 assert.equal(lab.snapshot().history.length,0);
 await assert.rejects(lab.action({action:'approve',id:q.id,confirm:false}),/explicit approval/);
 const s=await lab.action({action:'approve',id:q.id,confirm:true,transport:'dry-run'});
 assert.equal(s.history[0].status,'simulated');assert.equal(calls(),0);
 assert.equal(createLab({dir,env:{},fetcher}).snapshot().history.length,1);
 await assert.rejects(queue(lab,id),/Duplicate/);
});
test('auto-draft scans current qualifying advisories exactly once and never sends',async t=>{
 const {lab,calls}=setup(t);await add(lab,'email',true);
 await lab.scan();await lab.scan();
 const s=lab.snapshot();assert.equal(s.candidates.length,1);assert.equal(s.queue.length,1);assert.equal(s.queue[0].status,'pending');assert.equal(calls(),0);
});
test('changed live forecast invalidates approval',async t=>{
 const {lab,setHigh}=setup(t);const id=await add(lab);
 await lab.scan();const q=await queue(lab,id,'live',lab.snapshot().candidates[0].key);
 setHigh(false);await assert.rejects(lab.action({action:'approve',id:q.id,confirm:true}),/changed or expired/);
 assert.equal(lab.snapshot().queue[0].status,'expired');
});
test('unavailable data blocks live approval; no invented advisory',async t=>{
 const {lab,setFail}=setup(t);const id=await add(lab);await lab.scan();
 const q=await queue(lab,id,'live',lab.snapshot().candidates[0].key);setFail(true);
 await assert.rejects(lab.action({action:'approve',id:q.id,confirm:true}),/changed or expired/);assert.equal(lab.snapshot().candidates.length,0);
});
test('real send rejects unconfigured and non-allowlisted destinations',async t=>{
 const {lab,calls}=setup(t,{env:{TERRALERT_TEST_CHAT_ID:'999999',TERRALERT_TELEGRAM_TOKEN:'mock'}});
 const id=await add(lab,'telegram');const q=await queue(lab,id);
 await assert.rejects(lab.action({action:'approve',id:q.id,confirm:true,transport:'test-send'}),/configured test recipients/);
 assert.equal(calls(),0);assert.equal(lab.snapshot().queue[0].status,'pending');
});
test('Telegram provider acceptance is tested with mocked transport; double approvals cannot send twice',async t=>{
 const {lab,calls}=setup(t,{env:{TERRALERT_TEST_CHAT_ID:'123456',TERRALERT_TELEGRAM_TOKEN:'mock'}});
 const id=await add(lab,'telegram');const q=await queue(lab,id);
 const body={action:'approve',id:q.id,confirm:true,transport:'test-send'};
 const results=await Promise.allSettled([lab.action(body),lab.action(body)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(calls(),1);assert.equal(lab.snapshot().history[0].status,'provider-accepted');
});
test('even configured test transport cannot send real forecast',async t=>{
 const {lab,calls}=setup(t,{env:{TERRALERT_TEST_CHAT_ID:'123456',TERRALERT_TELEGRAM_TOKEN:'mock'}});
 const id=await add(lab,'telegram');await lab.scan();
 const q=await queue(lab,id,'live',lab.snapshot().candidates[0].key);
 await assert.rejects(lab.action({action:'approve',id:q.id,confirm:true,transport:'test-send'}),/configured test recipients/);
 assert.equal(calls(),0);
});
test('recipient deletion blocks pending approval',async t=>{
 const {lab}=setup(t);const id=await add(lab);const q=await queue(lab,id);
 await lab.action({action:'remove',id});await assert.rejects(lab.action({action:'approve',id:q.id,confirm:true}),/subscription removed/);
 assert.equal(lab.snapshot().queue[0].status,'cancelled');
});

function autoSetup(t,{configured=true,level='High'}={}){
 const dir=mkdtempSync(join(tmpdir(),'terralert-auto-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let danger=level, stale=false, down=false;
 const telegram=[],emails=[];
 const env=configured?{TERRALERT_TELEGRAM_TOKEN:'mock',TERRALERT_TEST_CHAT_ID:'123456',TERRALERT_SMTP_HOST:'smtp.invalid',TERRALERT_SMTP_USER:'sender@example.invalid',TERRALERT_SMTP_PASSWORD:'mock',TERRALERT_TEST_EMAIL:'test@example.invalid'}:{};
 const fetcher=async(url,options)=>{
  if(url.startsWith('https://api.telegram.org/')){telegram.push(JSON.parse(options.body));return {ok:true,json:async()=>({ok:true})}}
  if(down)return {ok:false};
  return {ok:true,json:async()=>url.includes('regional-outlook')?{data:Array.from({length:11},(_,i)=>({code:'c'+i,name:'Commune '+i,wildfire:{freshness:stale?'stale':'fresh',retrieved_at:new Date(now-1000).toISOString(),data:[{date:tomorrow,index:i===0?35:5,level:i===0?danger:'Low'}]}}))}:{freshness:'expired'}};
 };
 const lab=createLab({dir,env,fetcher,clock:()=>now,emailTransport:async q=>emails.push(q)});
 const subscribe=async(channel,address,minimumPriority='High priority',authorized=true)=>lab.action({action:'recipient',name:'Authorized test',channel,address,hazards:['Wildfire'],deliveryMode:'automatic',minimumPriority,authorized});
 const enable=()=>lab.action({action:'automatic-settings',enabled:true,confirm:true});
 return {lab,subscribe,enable,telegram,emails,setLevel:x=>danger=x,setStale:x=>stale=x,setDown:x=>down=x};
}
test('configured automatic delivery sends to multiple authorized channels without approval',async t=>{
 const x=autoSetup(t);
 await x.subscribe('email','first@example.invalid');
 await x.subscribe('email','second@example.invalid');
 await x.subscribe('telegram','123456');
 assert.equal(x.emails.length,0);
 await x.enable();
 assert.equal(x.emails.length,2);assert.equal(x.telegram.length,1);
 assert.ok(x.lab.snapshot().history.every(h=>h.automatic&&h.status==='provider-accepted'));
 assert.match(x.emails[0].text,/NOT AN OFFICIAL EMERGENCY WARNING/);
 await x.lab.scan();assert.equal(x.telegram.length,1);assert.equal(x.emails.length,2);
});
test('urgent-only recipients receive no high priority message, escalation notifies exactly once',async t=>{
 const x=autoSetup(t);
 await x.subscribe('telegram','123456','Urgent');await x.subscribe('email','test@example.invalid');
 await x.enable();assert.equal(x.telegram.length,0);assert.equal(x.emails.length,1);
 x.setLevel('Very High');await x.lab.scan();await x.lab.scan();
 assert.equal(x.telegram.length,1);assert.equal(x.emails.length,2);
});
test('automatic delivery requires consent, enabled setting and configured provider',async t=>{
 const x=autoSetup(t,{configured:false});
 await assert.rejects(x.subscribe('email','test@example.invalid','Urgent',false),/agreed/);
 await x.subscribe('email','test@example.invalid');await x.enable();
 assert.equal(x.emails.length,0);assert.equal(x.lab.snapshot().history.length,0);
});
test('automatic delivery fails closed for stale or unavailable forecast, pause prevents new sends',async t=>{
 const x=autoSetup(t);x.setStale(true);
 await x.subscribe('telegram','123456');await x.enable();assert.equal(x.telegram.length,0);
 x.setStale(false);x.setDown(true);await x.lab.scan();assert.equal(x.telegram.length,0);
 x.setDown(false);await x.lab.scan();assert.equal(x.telegram.length,1);
 await x.lab.action({action:'automatic-settings',enabled:false});x.setLevel('Extreme');await x.lab.scan();
 assert.equal(x.telegram.length,1);
});
test('automatic synthetic test needs no per-alert approval and never sends in dry run',async t=>{
 const x=autoSetup(t);
 const s=await x.subscribe('telegram','123456');
 const id=s.recipients[0].id;
 await x.lab.action({action:'automatic-test',recipientId:id,hazard:'Wildfire',transport:'dry-run'});
 assert.equal(x.telegram.length,0);
 await x.lab.action({action:'automatic-test',recipientId:id,hazard:'Wildfire',transport:'test-send'});
 assert.equal(x.telegram.length,1);assert.match(x.telegram[0].text,/SIMULATED EXAMPLE/);
 assert.ok(x.lab.snapshot().history.every(h=>h.automatic));
});

test('automatic flood scanner checks future horizon, validates frames and selects urgent peak once per commune/day',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'terralert-flood-auto-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const times=[tomorrow+'T12:00:00Z',tomorrow+'T13:00:00Z',tomorrow+'T14:00:00Z'];
 const meta={run_id:'test-run',model_version:'test-model',generated_at_utc:new Date(now-1000).toISOString(),freshness:'fresh',public_alerts_enabled:false,future_timestamps:times};
 const sent=[];let maps=0;
 const fetcher=async(url,options)=>{
  if(url.startsWith('https://api.telegram.org/')){sent.push(JSON.parse(options.body));return {ok:true,json:async()=>({ok:true})}}
  let value;
  if(url.includes('regional-outlook'))value=region(false);
  else if(url.includes('/latest'))value=meta;
  else{
   maps++;const time=new URL(url).searchParams.get('valid_at');
   value={type:'FeatureCollection',run_id:meta.run_id,valid_at_utc:time,freshness:'fresh',public_alerts_enabled:false,
    features:Array.from({length:11},(_,i)=>({geometry:{type:'Polygon',coordinates:[]},properties:{commune_code:'c'+i,public_alert_enabled:false,valid_at_utc:time,model_version:meta.model_version,hazard_display_status:i===0?(time===times[0]?'MONITORING':time===times[1]?'ELEVATED_EXPERIMENTAL':'EXTREME_EXPERIMENTAL'):'NO_RAINFALL_TRIGGER'}}))};
  }
  return {ok:true,json:async()=>value};
 };
 const lab=createLab({dir,env:{TERRALERT_TELEGRAM_TOKEN:'mock'},fetcher,clock:()=>now});
 await lab.action({action:'recipient',name:'Test',channel:'telegram',address:'123456',hazards:['Flood'],deliveryMode:'automatic',authorized:true,minimumPriority:'Urgent'});
 await lab.action({action:'automatic-settings',enabled:true,confirm:true});
 assert.equal(sent.length,1);assert.match(sent[0].text,/Extreme experimental/);assert.match(sent[0].text,/14:00:00Z/);
 await lab.scan();assert.equal(sent.length,1);assert.equal(maps,3);
});

test('compact recipient connection test sends a clearly labeled message once and throttles repeat clicks',async t=>{
 const x=autoSetup(t);
 const s=await x.subscribe('telegram','123456');
 const id=s.recipients[0].id;
 const result=await x.lab.action({action:'recipient-test',recipientId:id});
 assert.equal(result.testResult,'provider-accepted');
 assert.equal(x.telegram.length,1);
 assert.match(x.telegram[0].text,/TEST NOTIFICATION/);
 assert.match(x.telegram[0].text,/not a real hazard/);
 await assert.rejects(x.lab.action({action:'recipient-test',recipientId:id}),/Wait one minute/);
 assert.equal(x.telegram.length,1);
});
test('recipient policy can update hazard subscriptions without changing address',async t=>{
 const x=autoSetup(t);
 const s=await x.subscribe('email','test@example.invalid');
 const id=s.recipients[0].id;
 await x.lab.action({action:'recipient-policy',id,deliveryMode:'automatic',authorized:true,name:'Updated',hazards:['Flood'],minimumPriority:'Urgent'});
 await x.enable();
 assert.equal(x.emails.length,0);
 const r=x.lab.snapshot().recipients[0];
 assert.deepEqual(r.hazards,['Flood']);assert.equal(r.name,'Updated');assert.equal(r.address,'test@example.invalid');
});
