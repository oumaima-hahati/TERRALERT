// Experimental, local-only advisory review. Never publishes official alerts.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { collectAdvisories } from '../src/pages/alert-advisories.mjs';
import { verifiedMap } from '../src/components/map/flood-display.mjs';

const hazards=['Flood','Wildfire','Heatwave','Cold wave'];
const disclaimer='RESEARCH ADVISORY — NOT AN OFFICIAL EMERGENCY WARNING. Review forecast evidence and follow official authorities.';
export function eventKey(item) {
 return createHash('sha256').update(JSON.stringify([item.code,item.hazard,String(item.date).slice(0,10)])).digest('hex');
}
const hazardEmoji={'Flood':'🌊','Wildfire':'🔥','Heatwave':'🌡️','Cold wave':'❄️'};
export function message(item,mode,dashboardUrl='') {
 return [mode==='test'?'🧪 TERRALERT | SIMULATED EXAMPLE — TEST ONLY':'🔔 TERRALERT | RESEARCH ADVISORY',
  (hazardEmoji[item.hazard]||'⚠️')+' '+item.hazard.toUpperCase(),
  '📍 Location: '+item.name,
  (item.priority==='Urgent'?'🔴':'🟠')+' Priority: '+item.priority,
  '📊 Classification: '+item.classification,
  '🕒 Forecast validity: '+item.date,
  '📋 Forecast details: '+item.reason,
  ...(item.publishedAt?['🗓️ Forecast published: '+item.publishedAt]:[]),
  ...(dashboardUrl?['🔎 Dashboard: '+dashboardUrl]:[]),
  '⚠️ '+disclaimer].join('\n\n');
}
export function testAdvisory(hazard='Flood') {
 if(!hazards.includes(hazard))throw Error('Unknown hazard');
 const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
 return {code:'TEST',name:'Demonstration commune',hazard,priority:'High priority',classification:'Simulated example',date:day,reason:'Synthetic test of notification delivery only.'};
}
export function eligible(items,now=Date.now()) {
 return items.filter(x=>['Urgent','High priority'].includes(x.priority)&&hazards.includes(x.hazard)&&typeof x.code==='string'&&
  Number.isFinite(Date.parse(String(x.date).split(' – ').at(-1)))&&
  Date.parse(String(x.date).split(' – ').at(-1))+ (String(x.date).split(' – ').at(-1).length===10?86400000:3600000)>now);
}
export function createLab({dir=join(homedir(),'.local','share','terralert-notification-experiment'),backend='http://127.0.0.1:8013',env=process.env,fetcher=fetch,clock=Date.now,emailTransport=null}={}) {
 mkdirSync(dir,{recursive:true,mode:0o700});
 const path=join(dir,'state.json');
 let state={recipients:[],queue:[],history:[],automaticEnabled:false};
 try{state=JSON.parse(readFileSync(path,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 state.automaticEnabled=state.automaticEnabled===true;
 for(const r of state.recipients){r.deliveryMode=r.deliveryMode==='automatic'?'automatic':'review';r.minimumPriority=r.minimumPriority==='Urgent'?'Urgent':'High priority';r.authorized=r.authorized===true;}
 function save(){const tmp=path+'.tmp';writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600});renameSync(tmp,path)}
 // Interrupted external delivery is ambiguous: do not auto-retry.
 for(const q of state.queue)if(q.status==='sending'){q.status='uncertain';q.finishedAt=new Date(clock()).toISOString();if(!state.history.some(h=>h.id===q.id))state.history.push({id:q.id,mode:q.mode,hazard:q.item.hazard,commune:q.item.name,channel:q.recipient.channel,recipient:q.recipient.name,status:'uncertain',automatic:q.automatic===true,at:q.finishedAt})}else if(q.status==='reviewing')q.status='pending';
 save();
 let candidates=[],lastScan=null,scanError=null,scanning=null,floodCache=null;
 const iso=()=>new Date(clock()).toISOString();
 const config=()=>({email:!!(env.TERRALERT_SMTP_HOST&&env.TERRALERT_SMTP_USER&&env.TERRALERT_SMTP_PASSWORD),telegram:!!env.TERRALERT_TELEGRAM_TOKEN});
 const priorityMatches=(r,item)=>r.hazards.includes(item.hazard)&&(r.minimumPriority!=='Urgent'||item.priority==='Urgent');
 const linked=r=>r.channel!=='telegram'||/^-?\d{5,20}$/.test(r.address);
 const autoReady=r=>linked(r)&&state.automaticEnabled&&r.deliveryMode==='automatic'&&r.authorized&&config()[r.channel];
 const allowed=(channel,address)=>channel==='email'?address.toLowerCase()===String(env.TERRALERT_TEST_EMAIL||'').toLowerCase():address===String(env.TERRALERT_TEST_CHAT_ID||'');
 async function get(path){const r=await fetcher(backend+'/api'+path,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Source unavailable');return r.json()}
 let linking=null;
 async function linkTelegram(){
  if(linking)return linking;
  if(!config().telegram||!state.recipients.some(r=>r.telegramUsername&&!linked(r)))return;
  linking=(async()=>{try{
   const response=await fetcher('https://api.telegram.org/bot'+env.TERRALERT_TELEGRAM_TOKEN+'/getUpdates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offset:state.telegramOffset||0,limit:100,timeout:0,allowed_updates:['message']}),signal:AbortSignal.timeout(10000)});
   const data=await response.json();
   if(!response.ok||!data.ok||!Array.isArray(data.result))return;
   for(const u of data.result){
    const m=u.message;
    if(m?.chat?.type==='private'&&m.from?.id===m.chat.id&&typeof m.text==='string'){
     const r=state.recipients.find(r=>!linked(r)&&r.telegramUsername===String(m.from.username||'').toLowerCase()&&m.text.trim()==='/start '+r.linkCode);
     const address=String(m.chat.id);
     if(r&&!state.recipients.some(x=>x!==r&&x.channel==='telegram'&&x.address===address)){
      r.address=address;r.authorized=true;delete r.linkCode;
     }
    }
    if(Number.isSafeInteger(u.update_id))state.telegramOffset=Math.max(state.telegramOffset||0,u.update_id+1);
   }
   save();
  }catch{}finally{linking=null}})();
  return linking;
 }
 async function scan(){
  if(scanning)return scanning;
  scanning=(async()=>{try{
   await linkTelegram();
   const region=await get('/environment/regional-outlook');
   if(!Array.isArray(region.data)||region.data.length!==11||new Set(region.data.map(r=>r.code)).size!==11)throw Error('Incomplete regional coverage');
   let flood=null;let floodWarning=null;
   try{
    const meta=await get('/flood/forecast/latest');
    const times=Array.isArray(meta.future_timestamps)?meta.future_timestamps.filter(t=>Date.parse(t)>clock()):[];
    if(meta.freshness==='fresh'&&meta.public_alerts_enabled===false&&times.length&&times.length<=72){
     // Fetch complete verified commune frames once per publication, then retain only
     // the properties needed for notification screening. Never change the live model.
     if(floodCache?.run!==meta.run_id||floodCache?.version!==meta.model_version||times.some(t=>!floodCache.frames.has(t))){
      const frames=new Map();
      for(let i=0;i<times.length;i+=4)await Promise.all(times.slice(i,i+4).map(async time=>{
       const data=verifiedMap(await get('/flood/forecast/map?'+new URLSearchParams({level:'commune',valid_at:time,run_id:meta.run_id})),meta,'commune',time);
       if(data?.freshness!=='fresh'||new Set(data.features.map(f=>f.properties.commune_code)).size!==11)throw Error('Incomplete flood horizon');
       frames.set(time,data.features.map(f=>({properties:f.properties})));
      }));
      const latest=await get('/flood/forecast/latest');
      if(latest.run_id!==meta.run_id||latest.freshness!=='fresh')throw Error('Flood publication changed');
      floodCache={run:meta.run_id,version:meta.model_version,frames};
     }
     flood={meta,data:{freshness:'fresh',features:times.flatMap(t=>floodCache.frames.get(t))}};
    }else floodWarning='Flood forecast not fresh';
   }catch{floodWarning='Flood forecast unavailable'}
   const matches=eligible(collectAdvisories(region.data,flood,clock()),clock());
   const best=new Map();
   for(const item of matches){const k=eventKey(item),old=best.get(k);if(!old||(old.priority!=='Urgent'&&item.priority==='Urgent')||(old.priority===item.priority&&String(item.date)<String(old.date)))best.set(k,item)}
   candidates=[...best.values()].map(x=>{
    const row=region.data.find(r=>r.code===x.code);
    const published=x.hazard==='Flood'?flood?.meta?.generated_at_utc:x.hazard==='Wildfire'?row?.wildfire?.retrieved_at:row?.thermal?.retrieved_at;
    return {...x,key:eventKey(x),publishedAt:published??null};
   });
   lastScan=iso();scanError=floodWarning;
   let dispatched=0;
   for(const item of candidates)for(const r of state.recipients){
    if(!priorityMatches(r,item))continue;
    if(r.deliveryMode==='automatic'){
     if(dispatched>=20||!autoReady(r)||!Number.isFinite(Date.parse(item.publishedAt))||Date.parse(item.publishedAt)>clock()||clock()-Date.parse(item.publishedAt)>6*3600000)continue;
     const q=draft(item,r,'live',false)||state.queue.find(q=>q.status==='pending'&&q.mode==='live'&&q.recipient.id===r.id&&eventKey(q.item)===eventKey(item)&&q.item.priority===item.priority);
     if(q){q.item=item;q.recipient={...r};q.text=message(item,'live',env.TERRALERT_NOTIFICATION_DASHBOARD_URL);save();await automaticSend(q);dispatched++}
    }else if(r.autoDraft)draft(item,r,'live',false);
   }
   return true;
  }catch{candidates=[];lastScan=iso();scanError='Regional forecast unavailable; automatic sending is blocked.';return false}
  finally{scanning=null}})();return scanning;
 }
 function snapshot(){return {mode:state.automaticEnabled?'automatic-enabled':'automatic-paused',automaticEnabled:state.automaticEnabled,lastScan,scanError,candidates,recipients:state.recipients,queue:state.queue.slice(-100).reverse(),history:state.history.slice(-100).reverse(),configured:config(),botUsername:env.TERRALERT_TELEGRAM_BOT_USERNAME||'TERRALERT_Alerts_bot'}}
 function recipient(body){
  const name=String(body.name||'').trim().slice(0,80),rawAddress=String(body.address||'').trim(),channel=body.channel;
  const username=channel==='telegram'&&/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(rawAddress)?rawAddress.replace(/^@/,'').toLowerCase():null;
  const address=username?'@'+username:rawAddress;
  const selected=Array.isArray(body.hazards)?[...new Set(body.hazards.filter(x=>hazards.includes(x)))]:[];
  if(!name||!selected.length||!['email','telegram'].includes(channel))throw Error('Provide recipient name, channel and hazards');
  if(channel==='email'?!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)||address.length>254:!username&&!/^\-?\d{5,20}$/.test(address))throw Error('Invalid recipient address');
  if(state.recipients.some(r=>r.channel===channel&&(r.address.toLowerCase()===address.toLowerCase()||username&&r.telegramUsername===username)))throw Error('Recipient already exists');
  if(state.recipients.length>=30)throw Error('Recipient limit reached');
  const deliveryMode=body.deliveryMode==='automatic'?'automatic':'review';
  if(!username&&deliveryMode==='automatic'&&body.authorized!==true)throw Error('Confirm this recipient has agreed to receive research advisories');
  state.recipients.push({id:randomUUID(),name,address,channel,hazards:selected,autoDraft:body.autoDraft===true,deliveryMode,minimumPriority:body.minimumPriority==='Urgent'?'Urgent':'High priority',authorized:!username&&body.authorized===true,...(username?{telegramUsername:username,linkCode:randomUUID().replaceAll('-','')}: {})});save();
 }
 async function enqueue(body){
  const r=state.recipients.find(x=>x.id===body.recipientId);if(!r)throw Error('Select a recipient');
  const mode=body.mode==='test'?'test':'live';
  if(mode==='live')await scan();
  const item=mode==='test'?testAdvisory(body.hazard):candidates.find(x=>x.key===body.key);
  if(!item)throw Error('Advisory no longer qualifies');
  if(!r.hazards.includes(item.hazard))throw Error('Recipient is not subscribed to this hazard');
  return draft(item,r,mode,true);
 }
 function draft(item,r,mode,manual,variant=''){
  const baseKey=mode+':'+eventKey(item)+':'+r.channel+':'+r.address.toLowerCase();
  const key=baseKey+':'+item.priority+(variant?':'+variant:'');
  if(mode==='live'&&item.priority==='High priority'&&state.queue.some(q=>q.key===baseKey+':Urgent'&&['sending','provider-accepted','uncertain','simulated'].includes(q.status))){if(manual)throw Error('Higher-priority advisory already recorded');return null;}
  if(state.queue.some(q=>q.key===key||(!variant&&q.key===key.slice(0,key.lastIndexOf(':'))))){if(manual)throw Error('Duplicate advisory blocked for this recipient and forecast day');return null;}
  const q={id:randomUUID(),key,mode,item,recipient:{...r},status:'pending',createdAt:iso(),text:message(item,mode,env.TERRALERT_NOTIFICATION_DASHBOARD_URL)};
  state.queue.push(q);save();return q;
 }
 async function deliver(q){
  if(q.recipient.channel==='telegram'){
   const r=await fetcher('https://api.telegram.org/bot'+env.TERRALERT_TELEGRAM_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:q.recipient.address,text:q.text}),signal:AbortSignal.timeout(15000)});
   const data=await r.json();if(!r.ok||data.ok!==true)throw Error('Telegram rejected the message');return;
  }
  if(emailTransport)return emailTransport(q);
  await new Promise((resolve,reject)=>{
   const p=spawn('python3',['-c',`import os,sys,json,smtplib,ssl
from email.message import EmailMessage
x=json.load(sys.stdin); e=EmailMessage()
e['Subject']=x['subject']; e['From']=os.environ['TERRALERT_SMTP_USER']; e['To']=x['to']; e.set_content(x['text'])
with smtplib.SMTP_SSL(os.environ['TERRALERT_SMTP_HOST'],int(os.environ.get('TERRALERT_SMTP_PORT','465')),timeout=15,context=ssl.create_default_context()) as s:
 s.login(os.environ['TERRALERT_SMTP_USER'],os.environ['TERRALERT_SMTP_PASSWORD'])
 if s.send_message(e): raise RuntimeError('Recipient refused')
`],{env,stdio:['pipe','ignore','ignore']});
   const timer=setTimeout(()=>p.kill('SIGKILL'),25000);timer.unref();
   p.stdin.on('error',()=>{});p.on('error',e=>{clearTimeout(timer);reject(e)});p.on('exit',c=>{clearTimeout(timer);c===0?resolve():reject(Error('SMTP delivery not confirmed'))});p.stdin.end(JSON.stringify({to:q.recipient.address,text:q.text,subject:q.mode==='test'?'TERRALERT — TEST notification':'TERRALERT research advisory — '+q.item.hazard+' — '+q.item.priority}));
  });
 }
 async function recordDelivery(q,real,automatic=false){
  q.status=real?'sending':'simulated';q.approvedAt=iso();q.automatic=automatic;save();
  if(real){try{await deliver(q);q.status='provider-accepted'}catch{q.status='uncertain'}}
  q.finishedAt=iso();
  state.history.push({id:q.id,mode:q.mode,hazard:q.item.hazard,commune:q.item.name,channel:q.recipient.channel,recipient:q.recipient.name,status:q.status,automatic,at:q.finishedAt});save();
 }
 async function automaticSend(q){
  // Recheck authorization immediately before dispatch, without waiting for a UI approval.
  const r=state.recipients.find(x=>x.id===q.recipient.id);
  if(q.status!=='pending'||!r||!autoReady(r)||!priorityMatches(r,q.item)||!eligible([q.item],clock()).length||!Number.isFinite(Date.parse(q.item.publishedAt))||Date.parse(q.item.publishedAt)>clock()||clock()-Date.parse(q.item.publishedAt)>6*3600000){q.status='cancelled';save();return}
  await recordDelivery(q,true,true);
 }
 async function automaticTest(body){
  const r=state.recipients.find(x=>x.id===body.recipientId);
  if(!r||r.deliveryMode!=='automatic'||!r.authorized)throw Error('Select an authorized automatic recipient');
  const item=testAdvisory(body.hazard);
  if(!r.hazards.includes(item.hazard))throw Error('Recipient not subscribed to this hazard');
  const real=body.transport==='test-send';
  if(real&&(!config()[r.channel]||!allowed(r.channel,r.address)))throw Error('Actual test delivery requires a configured test destination');
  const q=draft(item,r,'test',true,real?'automatic-send':'automatic-dry');
  await recordDelivery(q,real,true);
 }
 async function recipientTest(body){
  const r=state.recipients.find(x=>x.id===body.recipientId);
  if(!r||!linked(r)||!r.authorized||r.deliveryMode!=='automatic')throw Error('Select an authorized recipient');
  if(!config()[r.channel])throw Error('Sender not configured');
  const now=clock();
  const key='connection-test:'+r.channel+':'+r.address.toLowerCase();
  if(state.queue.some(q=>q.key===key&&(q.status==='sending'||now-Date.parse(q.createdAt)<60000)))throw Error('A test was just attempted. Wait one minute.');
  const simulation=body.simulation===true;
  const hazard=simulation?body.hazard:r.hazards[0];
  if(!r.hazards.includes(hazard))throw Error('Recipient is not subscribed to this hazard');
  const item={...testAdvisory(hazard),reason:simulation?'Fictional hazard scenario for delivery testing only.':'Notification connection check only.'};
  const q={id:randomUUID(),key,mode:'test',item,recipient:{...r},status:'pending',createdAt:iso(),text:simulation?['🧪 TERRALERT | SIMULATED EXAMPLE — TEST ONLY',(hazardEmoji[hazard]||'⚠️')+' '+hazard.toUpperCase(),'📍 Location: Al Manzla (example)','🟠 Priority: High (simulated)','📋 Scenario: '+({'Flood':'Heavy rainfall and elevated runoff risk.','Wildfire':'Elevated fire weather danger.','Heatwave':'Unusually high temperatures over consecutive days.','Cold wave':'Unusually low temperatures over consecutive days.'}[hazard]),'⚠️ Fictional scenario only. No real hazard detected by this test. Not an official emergency warning.'].join('\n\n'):'TERRALERT — TEST NOTIFICATION\n\nYour notification channel has been connected. This is a test message, not a real hazard or emergency warning.'};
  state.queue.push(q);save();await recordDelivery(q,true,false);return q.status;
 }
 async function approve(body){
  const q=state.queue.find(x=>x.id===body.id);
  if(!q||q.status!=='pending'||body.confirm!==true)throw Error('Pending advisory and explicit approval required');
  // Claim synchronously before network access; concurrent approval cannot send twice.
  q.status='reviewing';save();
  try{
   if(q.mode==='live'){
    await scan();
    const current=candidates.find(x=>eventKey(x)===eventKey(q.item));
    if(!current||message(current,'live',env.TERRALERT_NOTIFICATION_DASHBOARD_URL)!==q.text){q.status='expired';save();throw Error('Forecast changed or expired; review a new advisory')}
   }
   if(!state.recipients.some(r=>r.id===q.recipient.id&&r.hazards.includes(q.item.hazard))){q.status='cancelled';save();throw Error('Recipient subscription removed')}
   const real=body.transport==='test-send';
   if(real&&(q.mode!=='test'||!config()[q.recipient.channel]||!allowed(q.recipient.channel,q.recipient.address)))throw Error('Actual delivery is limited to configured test recipients');
   await recordDelivery(q,real);
  }catch(e){if(q.status==='reviewing')q.status='pending';save();throw e}
 }
 async function action(body){
  switch(body.action){
   case 'scan':await scan();break;
   case 'recipient':recipient(body);await scan();break;
   case 'automatic-settings':if(body.enabled===true&&body.confirm!==true)throw Error('Confirm automatic advisory delivery');state.automaticEnabled=body.enabled===true;save();if(state.automaticEnabled)await scan();break;
   case 'automatic-test':await automaticTest(body);break;
   case 'recipient-test':{const testResult=await recipientTest(body);return {...snapshot(),testResult};}
   case 'recipient-policy':{
    const r=state.recipients.find(x=>x.id===body.id);if(!r)throw Error('Recipient not found');
    const next=body.deliveryMode==='automatic'?'automatic':'review';
    if(linked(r)&&next==='automatic'&&body.authorized!==true)throw Error('Recipient consent required');
    if(Array.isArray(body.hazards)){
     const selected=[...new Set(body.hazards.filter(x=>hazards.includes(x)))];if(!selected.length)throw Error('Select at least one hazard');r.hazards=selected;
    }
    if(typeof body.name==='string')r.name=body.name.trim().slice(0,80)||r.address;
    r.deliveryMode=next;r.authorized=linked(r)&&body.authorized===true;r.minimumPriority=body.minimumPriority==='Urgent'?'Urgent':'High priority';r.autoDraft=next==='review';save();
    await scan();break;
   }
   case 'remove':state.recipients=state.recipients.filter(r=>r.id!==body.id);save();break;
   case 'queue':await enqueue(body);break;
   case 'approve':await approve(body);break;
   case 'cancel':{const q=state.queue.find(x=>x.id===body.id&&x.status==='pending');if(!q)throw Error('Not pending');q.status='cancelled';save();break}
   default:throw Error('Unknown action');
  }
  return snapshot();
 }
 return {scan,snapshot,action,linkTelegram};
}
function privateSenderEnv(){
 const path=join(homedir(),'.config','terralert-notification-experiment','sender.json');
 let file={};
 try{
  const info=statSync(path);
  if((info.mode&0o077)!==0||info.uid!==process.getuid())throw Error('Private sender configuration must be owned by this user and mode 0600');
  file=JSON.parse(readFileSync(path,'utf8'));
 }catch(e){if(e.code!=='ENOENT')throw e}
 const names=['TERRALERT_TEST_EMAIL','TERRALERT_SMTP_HOST','TERRALERT_SMTP_PORT','TERRALERT_SMTP_USER','TERRALERT_SMTP_PASSWORD','TERRALERT_TEST_CHAT_ID','TERRALERT_TELEGRAM_TOKEN'];
 return {...process.env,...Object.fromEntries(names.filter(k=>typeof file[k]==='string').map(k=>[k,file[k]]))};
}
function publicSettings(s){const {automaticEnabled,configured,recipients,scanError,lastScan,testResult}=s;return {automaticEnabled,configured,recipients,scanError,lastScan,...(testResult?{testResult}:{})}}
export function notificationLabPlugin(){
 return {name:'notification-lab-local-only',configureServer(server){
  const lab=createLab({env:privateSenderEnv()});
  const linkTimer=setInterval(()=>void lab.linkTelegram(),5000);linkTimer.unref();
  const timer=setInterval(()=>void lab.scan(),60000);timer.unref();void lab.scan();
  server.httpServer?.once('close',()=>{clearInterval(timer);clearInterval(linkTimer)});
  server.middlewares.use('/notification-lab',async(req,res)=>{
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   const reply=(status,obj)=>{res.statusCode=status;res.end(JSON.stringify(obj))};
   if(!['127.0.0.1:5180','localhost:5180'].includes(req.headers.host)||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return reply(403,{error:'Local preview only'});
   try{
    if(req.method==='GET')return reply(200,publicSettings(lab.snapshot()));
    if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||req.headers['x-terralert-lab']!=='1'||!String(req.headers['content-type']).startsWith('application/json'))return reply(403,{error:'Local same-origin request required'});
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)return reply(413,{error:'Request too large'})}
    const body=JSON.parse(raw);
    if(!['automatic-settings','recipient','recipient-policy','remove','recipient-test'].includes(body.action))return reply(400,{error:'Unsupported settings action'});
    return reply(200,publicSettings(await lab.action(body)));
   }catch(e){return reply(400,{error:String(e.message).slice(0,180)})}
  });
 }};
}
