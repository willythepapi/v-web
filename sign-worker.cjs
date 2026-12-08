'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const build=Number(process.argv[2]);
if(!Number.isSafeInteger(build)||build<101||!process.env.VWEB_SIGN_KEY)throw Error('Signing input missing');
const key=crypto.createPrivateKey({key:Buffer.from(process.env.VWEB_SIGN_KEY,'base64'),format:'der',type:'pkcs8'});
const payload=Buffer.from(JSON.stringify({channel:'vweb-worker-v1',build,code:fs.readFileSync(path.join(__dirname,'vweb.cjs'),'utf8')}));
const raw=JSON.stringify({payload:payload.toString('base64'),sig:crypto.sign(null,payload,key).toString('base64')});
require('./worker-launcher.cjs').implementation(require('./worker-launcher.cjs').loadEnvelope(raw));
fs.writeFileSync(path.join(__dirname,'worker-update.json'),raw);
