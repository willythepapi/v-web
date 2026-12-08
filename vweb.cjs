'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),https=require('node:https'),zlib=require('node:zlib');
const MAX=393216, LIMIT=8*1024*1024, CHUNK=256*1024, LEASE=120000;
const token=()=>crypto.randomBytes(32).toString('hex');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a,'ascii'),Buffer.from(b,'ascii'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function deny(message,code=400){throw Object.assign(new Error(message),{code});}
function decode(s,max=CHUNK){if(typeof s!=='string'||s.length>4*Math.ceil(max/3)||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s))deny('Invalid bytes');const b=Buffer.from(s,'base64');if(b.length>max||b.toString('base64')!==s)deny('Invalid bytes');return b;}
function object(x,keys){if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))deny('Invalid fields');return x;}
function read(f){return JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));}
function save(f,v){const t=f+'.new';fs.writeFileSync(t,JSON.stringify(v),{mode:0o600});fs.renameSync(t,f);}
function makeServer(dir){
  const c=read(path.join(dir,'relay.json'));
  if(!/^[a-f0-9]{64}$/.test(c.admin))deny('Invalid admin key');
  const db=path.join(dir,'workers.json');
  const workers=fs.existsSync(db)?read(db):{};
  const jobs=new Map(), seen=new Map(), lastAssign=new Map();
  function prune(){const now=Date.now(); for(const [id,j] of jobs)if(now-j.created>3600000)jobs.delete(id);}
  function reply(res,n,v){res.writeHead(n,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(v));}
  const srv=https.createServer({pfx:fs.readFileSync(path.join(dir,'relay.pfx')),passphrase:c.pfxPassword,minVersion:'TLSv1.2',maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    try{
      if(req.method!=='POST'||!/^\/(admin|worker)\/[a-z]+$/.test(req.url))return reply(res,404,{error:'Not found'});
      const key=req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
      if(!key)return reply(res,401,{error:'Unauthorized'});
      let workerId; const admin=req.url.startsWith('/admin/');
      if(admin&&!same(key,c.admin))return reply(res,403,{error:'Forbidden'});
      if(!admin){const h=hash(key);if(!Object.hasOwn(workers,h))return reply(res,403,{error:'Forbidden'});workerId=h;}
      let total=0; const parts=[];for await(const p of req){total+=p.length;if(total>MAX){reply(res,413,{error:'Too large'});return;}parts.push(p);}
      const b=JSON.parse(Buffer.concat(parts).toString('utf8')); prune();
      switch(req.url){
        case '/admin/enroll':{
          object(b,['name']);if(typeof b.name!=='string'||!/^[\p{L}0-9 _.-]{1,48}$/u.test(b.name))deny('Invalid name');
          if(Object.keys(workers).length>=256)deny('Worker cap');
          const k=token(), id=hash(k);workers[id]={name:b.name}; save(db,workers);
          return reply(res,200,{key:k,id});}
        case '/admin/revoke':{
          object(b,['id']);if(typeof b.id!=='string'||!/^[0-9a-f]{64}$/.test(b.id)||!Object.hasOwn(workers,b.id))deny('Unknown worker',404);
          delete workers[b.id];seen.delete(b.id);save(db,workers);
          for(const j of jobs.values())if(j.worker===b.id&&!j.done)j.until=0;
          return reply(res,200,{ok:true});}
        case '/admin/policy':{
          object(b,['id','level']);if(![0,25,50,100].includes(b.level)||typeof b.id!=='string'||!Object.hasOwn(workers,b.id))deny('Invalid policy');
          workers[b.id].level=b.level;save(db,workers);return reply(res,200,{ok:true});}
        case '/admin/status':
          object(b,[]);return reply(res,200,{workers:Object.entries(workers).map(([id,w])=>({id,name:w.name,...seen.get(id),completed:w.completed||0,level:w.level??100,lastCpuMs:w.lastCpuMs??null,busy:[...jobs.values()].some(j=>j.worker===id&&!j.done&&j.until>Date.now())})),queued:[...jobs.values()].filter(j=>!j.done).length});
        case '/admin/add':{
          object(b,['kind','data']);if(jobs.size>=96)deny('Queue full',429);
          if(!['gzip','sha256','probe'].includes(b.kind))deny('Unsupported job');
          const data=b.kind==='probe'?'':decode(b.data).toString('base64');
          const id=token();jobs.set(id,{id,kind:b.kind,data,created:Date.now(),until:0});return reply(res,200,{id});}
        case '/admin/result':{
          object(b,['id','consume']);const j=jobs.get(b.id);if(!j)deny('Unknown job',404);
          const out={done:!!j.done,output:j.output,worker:j.done?workers[j.worker]?.name:undefined};
          if(j.done&&b.consume===true)jobs.delete(b.id);return reply(res,200,out);}
        case '/worker/poll':{
          object(b,['ready','cores','memoryMiB','rssMiB']);if(typeof b.ready!=='boolean'||!Number.isInteger(b.cores)||!Number.isInteger(b.memoryMiB))deny('Invalid status');
          seen.set(workerId,{lastSeen:new Date().toISOString(),cores:Math.max(1,Math.min(256,b.cores)),memoryMiB:Math.max(0,Math.min(4194304,b.memoryMiB)),rssMiB:Number.isInteger(b.rssMiB)?Math.max(0,Math.min(4096,b.rssMiB)):null,ready:b.ready});
          const now=Date.now();
          const level=workers[workerId].level??100; if(!level||now-(lastAssign.get(workerId)||0)<({25:12000,50:6000,100:0}[level]))return reply(res,200,{});
          if(!b.ready||[...jobs.values()].some(j=>j.worker===workerId&&!j.done&&j.until>now))return reply(res,200,{});
          const j=[...jobs.values()].find(x=>!x.done&&x.until<=now);
          if(!j)return reply(res,200,{});
          lastAssign.set(workerId,now);j.worker=workerId;j.lease=token();j.until=now+LEASE;return reply(res,200,{id:j.id,kind:j.kind,data:j.data,lease:j.lease});}
        case '/worker/result':{
          object(b,['id','lease','output','cpuMs']);const j=jobs.get(b.id);
          if(!j||j.worker!==workerId||!same(b.lease,j.lease)||j.until<Date.now()||j.done)deny('Lease expired',409);
          if(j.kind==='gzip'){const v=decode(b.output,CHUNK+256);let orig;try{orig=zlib.gunzipSync(v,{maxOutputLength:CHUNK});}catch{deny('Invalid gzip');}if(!orig.equals(decode(j.data)))deny('Result mismatch');}
          else if(j.kind==='sha256'&&!same(b.output,hash(decode(j.data))))deny('Result mismatch');
          else if(j.kind==='probe'&&!/^[a-f0-9]{64}$/.test(b.output||''))deny('Invalid probe');
          if(typeof b.cpuMs==='number'&&Number.isFinite(b.cpuMs)&&b.cpuMs>=0&&b.cpuMs<120000)workers[workerId].lastCpuMs=b.cpuMs;
          j.output=b.output;j.done=true;workers[workerId].completed=(workers[workerId].completed||0)+1;return reply(res,200,{ok:true});}
        default:return reply(res,404,{error:'Not found'});
      }
    }catch(e){if(!res.headersSent)reply(res,typeof e.code==='number'?e.code:e instanceof SyntaxError?400:500,{error:typeof e.code==='number'?e.message:'Request failed'});}
  });srv.maxConnections=64;return srv;
}
function request(c,endpoint,body){
  const u=new URL(c.url);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||typeof c.ca!=='string'||c.ca.length>16000)deny('HTTPS origin and trusted certificate required');
  return new Promise((resolve,reject)=>{
    const payload=JSON.stringify(body);
    const q=https.request(new URL(endpoint,u),{method:'POST',ca:c.ca,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false,headers:{authorization:'Bearer '+c.key,'content-type':'application/json','content-length':Buffer.byteLength(payload)}},r=>{
      let n=0;const bufs=[];r.on('data',p=>{n+=p.length;if(n>MAX)r.destroy(new Error('Response too large'));else bufs.push(p);});r.on('error',reject);r.on('end',()=>{try{const v=JSON.parse(Buffer.concat(bufs));if(r.statusCode!==200)throw Error('HTTP '+r.statusCode+': '+v.error);resolve(v);}catch(e){reject(e);}});
    });q.setTimeout(8000,()=>q.destroy(Error('Network timeout')));q.on('error',reject);q.end(payload);
  });
}
function cap(){const cores=os.availableParallelism(),free=Math.floor(os.freemem()/1048576),total=Math.floor(os.totalmem()/1048576),loads=os.cpus().map(x=>x.times);return {cores,free,total,loads};}
function idle(prev,next){let busy=0,total=0;for(let i=0;i<next.length;i++){for(const k of Object.keys(next[i])){const d=Math.max(0,next[i][k]-(prev[i]?.[k]||0));total+=d;if(k!=='idle')busy+=d;}}return !total||busy/total<0.45;}
function work(j){object(j,['id','kind','data','lease']);if(j.kind==='probe'){let b=Buffer.alloc(8192);for(let i=0;i<512;i++)b=crypto.createHash('sha256').update(b).digest();return b.toString('hex');}
  const data=decode(j.data);if(j.kind==='gzip')return zlib.gzipSync(data,{level:3}).toString('base64');if(j.kind==='sha256')return hash(data);deny('Unsupported job');}
async function worker(c,signal){let last=cap(),wait=2500;os.setPriority(0,os.constants.priority.PRIORITY_LOW);while(!signal?.aborted){await delay(wait);if(signal?.aborted)return;try{const a=cap(),ready=a.free>=Math.max(384,a.total*0.08)&&idle(last.loads,a.loads);last=a;
  const j=await request(c,'/worker/poll',{ready,cores:a.cores,memoryMiB:a.free,rssMiB:Math.round(process.memoryUsage.rss()/1048576)});if(j.id){const start=process.cpuUsage(),output=work(j),d=process.cpuUsage(start);await request(c,'/worker/result',{id:j.id,lease:j.lease,output,cpuMs:(d.user+d.system)/1000});}wait=2500;
  }catch{wait=Math.min(wait*2,30000);}}}
async function run(){
 const [cmd,arg,one,two]=process.argv.slice(2);
 if(cmd==='relay'){const dir=path.resolve(arg);const cfg=read(path.join(dir,'relay.json'));makeServer(dir).listen(cfg.port,cfg.host,()=>console.log('V-WEB relay ready: '+cfg.host+':'+cfg.port));return;}
 const c=read(path.resolve(arg));
 if(cmd==='worker')return worker(c);
 if(cmd==='check')return console.log(await request(c,'/worker/poll',{ready:false,cores:os.availableParallelism(),memoryMiB:Math.floor(os.freemem()/1048576)}));
 if(cmd==='panel')return require('./panel.cjs')(c);
 if(cmd==='status')return console.log(JSON.stringify(await request(c,'/admin/status',{}),null,2));
 if(cmd==='revoke')return console.log(await request(c,'/admin/revoke',{id:one}));
 if(cmd==='enroll'){const info=await request(c,'/admin/enroll',{name:one});save(path.resolve(two),{url:c.url,ca:c.ca,key:info.key});console.log('Worker ID: '+info.id);return;}
 if(!['probe','gzip'].includes(cmd))deny('Unknown command');
 const input=cmd==='probe'?Buffer.alloc(0):(()=>{const st=fs.statSync(one);if(!st.isFile()||st.size>LIMIT)deny('File up to 8 MiB');return fs.readFileSync(one);})();
 const chunks=[]; if(!input.length)chunks.push(Buffer.alloc(0));else for(let i=0;i<input.length;i+=CHUNK)chunks.push(input.subarray(i,i+CHUNK));
 const jobs=await Promise.all(chunks.map(x=>request(c,'/admin/add',{kind:cmd,data:x.toString('base64')})));
 const parts=await Promise.all(jobs.map(async(j,i)=>{for(let a=0;a<90;a++){const r=await request(c,'/admin/result',{id:j.id,consume:true});if(r.done){console.log('Part '+(i+1)+' : '+(r.worker||'worker'));return cmd==='gzip'?decode(r.output,CHUNK+256):r.output;}await delay(2000);}deny('No available worker or time limit exceeded');}));
 if(cmd==='gzip')fs.writeFileSync(two,Buffer.concat(parts),{flag:'wx'});else console.log('Probe completed: '+parts[0]);
}
module.exports={makeServer,request,work,hash,delay,worker};
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1;});
