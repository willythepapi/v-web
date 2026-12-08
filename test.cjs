'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),zlib=require('node:zlib'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),vm=require('node:vm');
const {request,work,delay}=require('./vweb.cjs');
const dir=path.join(__dirname,'qa-state'), admin=JSON.parse(fs.readFileSync(path.join(dir,'relay-private','controller.json')));
const adminQ=(p,b={})=>request(admin,'/admin/'+p,b);
const stat={ready:true,cores:4,memoryMiB:2048,rssMiB:46};
async function run(){
 const a=await adminQ('enroll',{name:'Kafe Pilot A'}),b=await adminQ('enroll',{name:'Kafe Pilot B'});
 let wa={...admin,key:a.key},wb={...admin,key:b.key};
 await assert.rejects(request(wa,'/admin/status',{}),/403/);
 await assert.rejects(request({...wb,key:'1'.repeat(64)},'/worker/poll',stat),/403/);
 await assert.rejects(request({...admin,ca:''},'/admin/status',{}),/certificate|self.signed/i);
 await assert.rejects(adminQ('add',{kind:'shell',data:''}),/Unsupported/);
 const j=await adminQ('add',{kind:'gzip',data:crypto.randomBytes(256*1024).toString('base64')});
 await adminQ('policy',{id:a.id,level:0});
 assert.deepEqual(await request(wa,'/worker/poll',stat),{});
 let job=await request(wb,'/worker/poll',stat);assert.equal(job.id,j.id);
 await assert.rejects(request(wa,'/worker/result',{id:job.id,lease:job.lease,output:work(job),cpuMs:0.01}),/409/);
 await assert.rejects(request(wb,'/worker/result',{id:job.id,lease:job.lease,output:zlib.gzipSync('wrong').toString('base64'),cpuMs:1}),/mismatch/);
 await request(wb,'/worker/result',{id:job.id,lease:job.lease,output:work(job),cpuMs:1.55});
 const observed=(await adminQ('status')).workers.find(w=>w.id===b.id);assert.equal(observed.completed,1);assert.equal(observed.rssMiB,46);assert.equal(observed.lastCpuMs,1.55);
 const done=await adminQ('result',{id:j.id,consume:true});assert.equal(done.worker,'Kafe Pilot B');assert.equal(zlib.gunzipSync(Buffer.from(done.output,'base64')).toString('base64'),job.data);
 await adminQ('revoke',{id:a.id}); await assert.rejects(request(wa,'/worker/poll',stat),/403/);
 const workerConf=path.join(dir,'real-worker.json');
 const actual=await adminQ('enroll',{name:'Gerçek Windows İşçisi'});
 fs.writeFileSync(workerConf,JSON.stringify({...admin,key:actual.key}));
 const fixture=path.join(dir,'available-machine.cjs'); fs.writeFileSync(fixture, "const os=require('node:os');const clock=Date.now();os.freemem=()=>2*1024**3;os.cpus=()=>[{times:{user:0,nice:0,sys:0,idle:Date.now()-clock,irq:0}}];");
 const proc=spawn(process.execPath,['--require',fixture,path.join(__dirname,'vweb.cjs'),'worker',workerConf],{windowsHide:true,stdio:['ignore','ignore','inherit']});
 try{
  const p=await adminQ('add',{kind:'probe',data:''});let found;
  for(let i=0;i<45;i++){found=await adminQ('result',{id:p.id,consume:true});if(found.done)break;await delay(1000);}
  assert.equal(found.done,true);assert.equal(found.worker,'Gerçek Windows İşçisi');
 }finally{proc.kill();await adminQ('revoke',{id:actual.id});}
 const ui=spawn(process.execPath,[path.join(__dirname,'vweb.cjs'),'panel',path.join(dir,'relay-private','controller.json')],{windowsHide:true,stdio:['ignore','pipe','inherit']});
 try{
  const address=await new Promise((ok,no)=>{const timeout=setTimeout(()=>no(Error('No panel')),5000);ui.stdout.once('data',d=>{clearTimeout(timeout);ok(String(d).match(/http:\/\/\S+/)[0])});ui.once('error',no)});
  const page=await(await fetch(address)).text();assert.match(page,/Görev sıklığı/);
  const inline=page.match(/<script>([\s\S]+)<\/script>/)[1];new vm.Script(inline);
  assert.equal((await fetch(address+'/status',{method:'POST',body:'{}'})).status,403);
  const answer=await fetch(address+'/status',{method:'POST',headers:{origin:new URL(address).origin},body:'{}'});
  assert.equal(answer.status,200);assert.ok((await answer.json()).workers.some(w=>w.name==='Kafe Pilot B'));
 }finally{ui.kill();await adminQ('revoke',{id:b.id});}
 console.log('PASS: real TLS, separate worker/admin credentials, permission isolation, pause, verified gzip, Windows worker process with simulated idle capacity, revoke, local panel and origin enforcement');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
