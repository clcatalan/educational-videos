const test=require('node:test'),assert=require('node:assert/strict');
const {createIdentityWorkerHttpServer}=require('../services/identityWorkerHttp');
test('worker HTTPS adapter rejects missing mTLS or malformed certificate pin configuration',()=>{
 assert.throws(()=>createIdentityWorkerHttpServer({audit:{append:async()=>{}},verifyPrincipal:async()=>null}),/Mutual TLS/);
 assert.throws(()=>createIdentityWorkerHttpServer({tls:{key:'x',cert:'x',ca:'x'},allowedFingerprints:['invalid'],audit:{append:async()=>{}},verifyPrincipal:async()=>null}),/Mutual TLS/);
});

test('worker enforces mutual TLS, pinning and participant verification using ephemeral certificates',async()=>{
 const {execFileSync}=require('node:child_process'),https=require('node:https'),crypto=require('node:crypto'),path=require('node:path');
 const f=JSON.parse(execFileSync('python',[require('node:path').join(__dirname,'ephemeralTls.py')],{encoding:'utf8'}));
 const pin=new crypto.X509Certificate(f.client.cert).fingerprint256;let calls=0,state=null,auditFails=false;
 const repository={claim:async()=>{if(state)return state;state={status:'pending'};return {status:'claimed'}},saveCreated:async(id,sdkUserId)=>{state={status:'created',sdkUserId}},bind:async(id,sdkUserId)=>{state={status:'bound',sdkUserId}},markUncertain:async()=>{state={status:'uncertain'}}};
 const server=createIdentityWorkerHttpServer({tls:{...f.server,ca:f.ca},allowedFingerprints:[pin],audit:{append:async()=>{if(auditFails)throw Error('audit unavailable')}},verifyPrincipal:async req=>req.headers.authorization==='Bearer synthetic-valid'?{userId:7}:null,repository,transport:{createUser:async()=>{calls++;return {status:201,body:{result:{user_id:'synthetic-id'}}}}}});
 const socketPath=process.platform==='win32'?'\\\\.\\pipe\\tmr-'+crypto.randomUUID():path.join(require('node:os').tmpdir(),'tmr-'+crypto.randomUUID()+'.sock');
 await new Promise(resolve=>server.listen(socketPath,resolve));
 const post=(identity,token)=>new Promise((resolve,reject)=>{const req=https.request({socketPath,servername:'localhost',path:'/provision',method:'POST',agent:false,ca:f.ca,...identity,headers:{'content-type':'application/json',...(token?{authorization:token}:{})}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.end('{}')});
 try{await assert.rejects(post({},'Bearer synthetic-valid'));assert.equal(await post(f.other,'Bearer synthetic-valid').catch(e=>{e.message='other client: '+e.message;throw e}),401);assert.equal(await post(f.client,'Bearer invalid').catch(e=>{e.message='pinned client: '+e.message;throw e}),401);assert.equal(calls,0);auditFails=true;assert.equal(await post(f.client,'Bearer synthetic-valid'),503);assert.equal(calls,0);auditFails=false;assert.equal(await post(f.client,'Bearer synthetic-valid'),200);assert.equal(calls,1)}finally{await new Promise(resolve=>server.close(resolve))}
});
