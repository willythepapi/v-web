'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),https=require('node:https'),Module=require('node:module');
const PUBLIC='MCowBQYDK2VwAyEAqcppevEeArL1NK5EUhVXQKtW5+6rVzTzhRXlH+gZT5Q=';
const VERSION=101;
const MAX=256*1024;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function loadEnvelope(raw,key=PUBLIC){
 if(typeof raw!=='string'||raw.length>MAX)throw Error('Update size');
 const t=JSON.parse(raw);
 if(Object.keys(t).sort().join(',')!=='payload,sig'||typeof t.payload!=='string'||typeof t.sig!=='string')throw Error('Update format');
 const payload=Buffer.from(t.payload,'base64'), sig=Buffer.from(t.sig,'base64');
 if(sig.length!==64||payload.toString('base64')!==t.payload||sig.toString('base64')!==t.sig||!crypto.verify(null,payload,crypto.createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'}),sig))throw Error('Invalid update signature');
 const o=JSON.parse(payload);
 if(!Number.isSafeInteger(o.build)||o.build<101||o.build>999999||o.channel!=='vweb-worker-v1'||typeof o.code!=='string'||o.code.length>120000)throw Error('Update payload');
 return o;
}
function implementation(o){const m=new Module(path.join(__dirname,'vweb.cjs'),module);m.filename=path.join(__dirname,'vweb.cjs');m._compile(o.code,m.filename);
 if(typeof m.exports.worker!=='function'||typeof m.exports.work!=='function'||!/^[a-f0-9]{64}$/.test(m.exports.work({kind:'probe'})))throw Error('Worker contract mismatch');
 return m.exports.worker;
}
const allowed=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const feed='https://github.com/willythepapi/v-web/releases/latest/download/worker-update.json';
function get(url,depth=0){
 const u=new URL(url);
 if(depth>4||u.protocol!=='https:'||!allowed.has(u.hostname)||u.username||u.password||u.port)throw Error('Update location');
 return new Promise((ok,no)=>{
 const q=https.get(u,{headers:{'user-agent':'V-WEB-Worker-Updater/1'},timeout:8000,minVersion:'TLSv1.2'},r=>{
   if([301,302,303,307,308].includes(r.statusCode)&&r.headers.location){r.resume();try{ok(get(new URL(r.headers.location,u).href,depth+1));}catch(e){no(e);}return;}
   if(r.statusCode!==200){r.resume();no(Error('Update unavailable'));return;}
   let n=0;const bufs=[];r.on('data',d=>{n+=d.length;if(n>MAX)r.destroy(Error('Update size'));else bufs.push(d);});r.on('error',no);r.on('end',()=>ok(Buffer.concat(bufs).toString('utf8')));
 });q.on('timeout',()=>q.destroy(Error('Update timeout')));q.on('error',no);
 });
}
async function run(){
 const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
 const dir=path.join(__dirname,'updates'), file=path.join(dir,'accepted.json');
 const stock=require('./vweb.cjs').worker;
 let fn=stock, ver=VERSION;
 try{const o=loadEnvelope(fs.readFileSync(file,'utf8'));if(o.build>ver){fn=implementation(o);ver=o.build;}}catch{}
 let ctrl, work, retry;
 function start(f){const c=new AbortController();ctrl=c;return Promise.resolve().then(()=>f(config,c.signal)).then(()=>null,e=>e);}
 work=start(fn);
 retry=Date.now()+15000;
 for(;;){
   const event=await Promise.race([work.then(error=>({exited:true,error})),pause(Math.min(60000,Math.max(500,retry-Date.now()))).then(()=>({exited:false}))]);
   if(event.exited){await pause(15000);fn=stock;work=start(fn);}
   if(Date.now()<retry)continue;
   retry=Date.now()+15*60*1000+Math.floor(Math.random()*30000);
   try{
     const raw=await get(feed), o=loadEnvelope(raw);
     if(o.build<=ver)continue;
     const next=implementation(o);
     fs.writeFileSync(file+'.new',raw);
     fs.renameSync(file+'.new',file);
     ctrl.abort();await work;
     fn=next;ver=o.build;work=start(fn);
   }catch{}
 }
}
module.exports={loadEnvelope,implementation};
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1;});
