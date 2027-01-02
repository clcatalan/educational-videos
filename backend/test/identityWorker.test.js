const test=require('node:test'),assert=require('node:assert/strict');
const {createIdentityWorker}=require('../services/identityWorker');
function make(){let calls=0,state=null;const repository={
 claim:async()=>{if(state)return state;state={status:'pending'};return {status:'claimed'}},
 saveCreated:async(id,sdkUserId)=>{state={status:'created',sdkUserId}},bind:async(id,sdkUserId)=>{state={status:'bound',sdkUserId}},markUncertain:async()=>{state={status:'uncertain'}}};
 const transport={createUser:async()=>{calls++;return {status:201,body:{result:{user_id:'synthetic-provider-id'}}}}};
 const run=createIdentityWorker({authenticateService:async r=>r?.serviceVerified===true,verifyPrincipal:async r=>r.participantVerified?{userId:7}:null,repository,transport});
 return {run,get calls(){return calls}};
}
test('worker requires independent service and participant verification and refuses client identifiers',async()=>{
 const f=make();assert.equal((await f.run({body:{},participantVerified:true})).status,'unauthenticated_service');
 assert.equal((await f.run({body:{},serviceVerified:true})).status,'unauthenticated');
 assert.equal((await f.run({body:{sdkUserId:'untrusted'},serviceVerified:true,participantVerified:true})).status,'invalid_request');assert.equal(f.calls,0);
 const request={body:{},serviceVerified:true,participantVerified:true};assert.equal((await f.run(request)).status,'bound');assert.equal((await f.run(request)).status,'bound');assert.equal(f.calls,1);
});
test('worker requires independent verifier dependencies',()=>{assert.throws(()=>createIdentityWorker({}),/verifiers/)});
