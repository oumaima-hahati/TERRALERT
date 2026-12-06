import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
const key='test-only-key-not-a-real-secret-123456789';
test('production settings require admin authorization and same-origin writes; restart preserves recipients',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'notification-service-'));
 const config=join(dir,'sender.json');
 await writeFile(config,JSON.stringify({adminKey:key}),{mode:0o600});
 const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 const base='http://127.0.0.1:'+port;
 let child;
 async function start(){
  child=spawn(process.execPath,['server/notification-service.mjs'],{env:{...process.env,NOTIFICATION_CONFIG_PATH:config,NOTIFICATION_STATE_DIR:dir,NOTIFICATION_PORT:String(port),TERRALERT_API_URL:'http://127.0.0.1:1'},stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,30))}
  throw Error('Service failed to start');
 }
 async function stop(){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done}}
 const headers={'X-Terralert-Admin':key,'X-Terralert-Lab':'1','Content-Type':'application/json',Origin:base};
 const post=(body,h=headers)=>fetch(base+'/notification-lab',{method:'POST',headers:h,body:JSON.stringify(body)});
 try{
  await start();
  assert.equal((await fetch(base+'/notification-lab')).status,401);
  assert.equal((await fetch(base+'/notification-lab',{headers:{'X-Terralert-Admin':'wrong'}})).status,401);
  assert.equal((await post({action:'automatic-settings',enabled:true,confirm:true},{...headers,Origin:'https://untrusted.example'})).status,403);
  assert.equal((await post({action:'recipient',name:'Example',address:'example@example.org',channel:'email',hazards:['Flood'],deliveryMode:'automatic',authorized:true})).status,200);
  const state=JSON.parse(await readFile(join(dir,'state.json'),'utf8'));
  assert.equal(state.automaticEnabled,false);
  await stop();await start();
  const response=await fetch(base+'/notification-lab',{headers});
  assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.recipients.length,1);assert.equal(data.automaticEnabled,false);assert.equal(data.adminKey,undefined);assert.equal(data.history,undefined);
 }finally{await stop();await rm(dir,{recursive:true,force:true})}
});
