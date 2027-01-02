const test=require('node:test'),assert=require('node:assert/strict');
const express=require('express');
const {createAsleepApiTransport}=require('../services/asleepApiTransport');
const {createAsleepIdentityRouter}=require('../routes/asleepIdentity');
test('provider transport uses fixed HTTPS endpoint and server key without participant metadata',async()=>{
 let request;const transport=createAsleepApiTransport({apiKey:'server-test-key',fetchImpl:async(url,init)=>{request={url,init};return {status:201,text:async()=>JSON.stringify({result:{user_id:'provider-id'}})}}});
 assert.equal((await transport.createUser({})).body.result.user_id,'provider-id');assert.equal(request.url,'https://api.asleep.ai/ai/v1/users');assert.equal(request.init.redirect,'error');assert.equal(request.init.headers['x-api-key'],'server-test-key');assert.equal(request.init.body,'{}');
 await assert.rejects(transport.createUser({user_id:'untrusted'}));
});
test('provider transport rejects missing keys and malformed replies',async()=>{
 assert.throws(()=>createAsleepApiTransport({apiKey:''}));
 const transport=createAsleepApiTransport({apiKey:'key',fetchImpl:async()=>({status:201,text:async()=>'{bad'})});
 await assert.rejects(transport.createUser({}),/Invalid provider response/);
});
test('identity endpoint requires authentication and does not accept client identity fields',async()=>{
 let principal=null;let created=0;
 const repository={claim:async()=>({status:'claimed'}),saveCreated:async()=>{},bind:async()=>{},markUncertain:async()=>{},lookupBound:async(id)=>id===7?'owned-id':null};
 const app=express();app.use(express.json());app.use(createAsleepIdentityRouter({verifyPrincipal:async()=>principal,repository,transport:{createUser:async()=>{created++;return {status:201,body:{result:{user_id:'owned-id'}}}}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try {const base=`http://127.0.0.1:${server.address().port}`;const post=body=>fetch(base+'/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post({})).status,401);principal={userId:7};assert.equal((await post({sdkUserId:'attacker'})).status,400);assert.equal(created,0);
 let response=await post({});assert.equal(response.status,200);assert.equal((await response.json()).sdkUserId,'owned-id');assert.equal(created,1);
 response=await fetch(base+'/');assert.equal(response.status,200);assert.equal((await response.json()).sdkUserId,'owned-id');principal={userId:8};assert.equal((await fetch(base+'/')).status,404);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
test('SDK session lookup uses server-bound user and rejects a mismatched provider session',async()=>{
 let req;const transport=createAsleepApiTransport({apiKey:'key',fetchImpl:async(url,init)=>{req={url,init};return {status:200,text:async()=>JSON.stringify({result:{session:{id:'wrong',state:'OPEN'}}})}}});
 await assert.rejects(transport.getSession('owned-user','expected-session'),/mismatch/);
 assert.equal(req.url,'https://api.asleep.ai/data/v4/sessions/expected-session');assert.equal(req.init.headers['x-user-id'],'owned-user');assert.equal(req.init.redirect,'error');
});

test('session verification uses only the authenticated server-bound identity',async()=>{
 let principal={userId:7},lookupId,providerCall;
 const repository={claim:async()=>({status:'pending'}),saveCreated:async()=>{},bind:async()=>{},markUncertain:async()=>{},lookupBound:async id=>{lookupId=id;return id===7?'owned-sdk':null}};
 const transport={createUser:async()=>{},getSession:async(user,id)=>{providerCall={user,id};return {session:{id,state:'OPEN'}}}};
 const app=express();app.use(express.json());app.use(createAsleepIdentityRouter({verifyPrincipal:async()=>principal,repository,transport}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try {const base=`http://127.0.0.1:${server.address().port}`;const post=body=>fetch(base+'/verify-session',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post({sdkSessionId:'s',sdkUserId:'attacker'})).status,400);
 let r=await post({sdkSessionId:'s'});assert.equal(r.status,200);assert.deepEqual(providerCall,{user:'owned-sdk',id:'s'});assert.equal(lookupId,7);
 principal={userId:8};assert.equal((await post({sdkSessionId:'s'})).status,409);principal=null;assert.equal((await post({sdkSessionId:'s'})).status,401);
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test('only scoped administrators can reconcile saved provider responses',async()=>{
 let principal=null, calls=[];
 const repository={claim:async()=>({status:'pending'}),saveCreated:async()=>{},bind:async()=>{},markUncertain:async()=>{},lookupBound:async()=>null,
  reconcileCreated:async(id,actor)=>{calls.push([id,actor]);return id===42?{status:'bound',changed:true}:{status:'manual_evidence_required'}}};
 const app=express();app.use(express.json());app.use(createAsleepIdentityRouter({verifyPrincipal:async()=>principal,repository,transport:{createUser:async()=>{throw Error('must not call provider')}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try {const base=`http://127.0.0.1:${server.address().port}`;const post=body=>fetch(base+'/reconcile-created',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({participantId:42})).status,401);principal={userId:8,isAdmin:false};assert.equal((await post({participantId:42})).status,403);
  principal={userId:9,isAdmin:true};assert.equal((await post({participantId:42,sdkUserId:'untrusted'})).status,400);assert.equal(calls.length,0);
  let r=await post({participantId:43});assert.equal(r.status,409);r=await post({participantId:42});assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'bound',changed:true});assert.deepEqual(calls,[[43,9],[42,9]]);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
