import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {timingSafeEqual} from 'node:crypto';
import {createLab} from './notification-lab.mjs';

let cfg={};
try {cfg=JSON.parse(readFileSync(process.env.NOTIFICATION_CONFIG_PATH||'/run/notification-config/sender.json','utf8'))}
catch(e){if(e.code!=='ENOENT')throw Error('Invalid notification sender configuration')}
const keys=['TERRALERT_SMTP_HOST','TERRALERT_SMTP_PORT','TERRALERT_SMTP_USER','TERRALERT_SMTP_PASSWORD','TERRALERT_TEST_EMAIL','TERRALERT_TELEGRAM_TOKEN','TERRALERT_TEST_CHAT_ID','TERRALERT_NOTIFICATION_DASHBOARD_URL','TERRALERT_TELEGRAM_BOT_USERNAME'];
const env={...Object.fromEntries(keys.filter(k=>typeof cfg[k]==='string').map(k=>[k,cfg[k]]))};
const admin=typeof cfg.adminKey==='string'&&cfg.adminKey.length>=32?cfg.adminKey:'';
const lab=createLab({dir:process.env.NOTIFICATION_STATE_DIR||'/var/lib/terralert-notifications',backend:process.env.TERRALERT_API_URL||'http://api:8000',env:admin?env:{}});
function authorized(req){
 const expected=Buffer.from(admin),actual=Buffer.from(String(req.headers['x-terralert-admin']||''));
 return !!admin&&actual.length===expected.length&&timingSafeEqual(actual,expected);
}
function publicSettings(s){const {automaticEnabled,configured,recipients,scanError,lastScan,testResult,botUsername,summary}=s;return {automaticEnabled,configured,recipients,scanError,lastScan,botUsername,summary,...(testResult?{testResult}:{})}}
const actions=new Set(['automatic-settings','recipient','recipient-policy','remove','recipient-test']);
const server=createServer(async(req,res)=>{
 const reply=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj))};
 if(req.url==='/health'&&req.method==='GET')return reply(200,{ok:true});
 if(req.url==='/notification-summary'&&req.method==='GET'){
  const s=lab.snapshot();return reply(200,{automaticEnabled:s.automaticEnabled,configured:s.configured,lastScan:s.lastScan,scanError:Boolean(s.scanError),summary:s.summary});
 }
 if(req.url!=='/notification-lab')return reply(404,{error:'Not found'});
 if(!authorized(req))return reply(401,{error:'Notification administrator authorization required'});
 try{
  if(req.method==='GET')return reply(200,publicSettings(lab.snapshot()));
  let origin;try{origin=new URL(req.headers.origin)}catch{}
  if(req.method!=='POST'||!origin||!['http:','https:'].includes(origin.protocol)||origin.host!==req.headers.host||req.headers['x-terralert-lab']!=='1'||!String(req.headers['content-type']).startsWith('application/json'))return reply(403,{error:'Same-origin request required'});
  let raw='';for await(const c of req){raw+=c;if(raw.length>16000)return reply(413,{error:'Request too large'})}
  const body=JSON.parse(raw);if(!actions.has(body.action))return reply(400,{error:'Unsupported action'});
  return reply(200,publicSettings(await lab.action(body)));
 }catch{return reply(400,{error:'Notification request rejected. Check settings and try again.'})}
});
server.listen(Number(process.env.NOTIFICATION_PORT||8091),'0.0.0.0');
const scan=()=>void lab.scan();
const timer=setInterval(scan,60000),links=setInterval(()=>void lab.linkTelegram(),5000);
if(admin)scan();
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{clearInterval(timer);clearInterval(links);server.close(()=>process.exit(0))});
