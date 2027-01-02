const test=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),https=require('node:https'),crypto=require('node:crypto'),path=require('node:path');
const {createInvitationIssuerHttpServer}=require('../services/invitationIssuerHttp');
test('invitation issuer requires pinned mutual TLS and an independently verified administrator',async()=>{
 const f=JSON.parse(execFileSync('python',[path.join(__dirname,'ephemeralTls.py')],{encoding:'utf8'}));const pin=new crypto.X509Certificate(f.client.cert).fingerprint256;let inserts=0,audits=0;
 const db={getClient:async()=>({release(){},async query(sql){if(sql.startsWith('INSERT')){inserts++;return {rowCount:1}}return {rowCount:0}}})};
 const server=createInvitationIssuerHttpServer({tls:{...f.server,ca:f.ca},allowedFingerprints:[pin],verifyAdministrator:async req=>req.headers.authorization==='Bearer synthetic-admin'?{isAdmin:true,userId:2}:null,db,audit:{append:async()=>{audits++}}});
 const socketPath=process.platform==='win32'?'\\\\.\\pipe\\tmr-'+crypto.randomUUID():path.join(require('node:os').tmpdir(),'tmr-'+crypto.randomUUID()+'.sock');
 await new Promise(resolve=>server.listen(socketPath,resolve));
 const post=(identity,token)=>new Promise((resolve,reject)=>{const req=https.request({socketPath,servername:'localhost',path:'/invitations',method:'POST',agent:false,ca:f.ca,...identity,headers:{'content-type':'application/json',...(token?{authorization:token}:{})}},res=>{let body='';res.on('data',x=>body+=x);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(body)}))});req.on('error',reject);req.end(JSON.stringify({participantId:1}))});
 try{await assert.rejects(post({},'Bearer synthetic-admin'));assert.equal((await post(f.other,'Bearer synthetic-admin')).status,401);assert.equal((await post(f.client,'Bearer invalid')).status,403);assert.equal(inserts,0);const r=await post(f.client,'Bearer synthetic-admin');assert.equal(r.status,201);assert.match(r.body.invitation,/^[A-Za-z0-9_-]{43}$/);assert.equal(inserts,1);assert.equal(audits,1)}finally{await new Promise(resolve=>server.close(resolve))}
});
