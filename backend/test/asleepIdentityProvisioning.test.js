const test=require('node:test'),assert=require('node:assert/strict');
const {createAsleepIdentityProvisioner}=require('../services/asleepIdentityProvisioning');
function fixture({principal={userId:7},response={status:201,body:{result:{user_id:'server-created-id'}}},failure=false}={}) {
 const states=new Map(),calls=[];let network=0;
 const repository={
  async claim(id){calls.push(['claim',id]);const state=states.get(id);if(state)return state;states.set(id,{status:'pending'});return {status:'claimed'}},
  async saveCreated(id,sdkUserId){calls.push(['created',id,sdkUserId]);states.set(id,{status:'created',sdkUserId})},
  async bind(id,sdkUserId){calls.push(['bind',id,sdkUserId]);states.set(id,{status:'bound',sdkUserId})},
  async markUncertain(id){calls.push(['uncertain',id]);states.set(id,{status:'uncertain'})}
 };
 const transport={async createUser(body){network++;assert.deepEqual(body,{});if(failure)throw Error('timeout');return response}};
 const run=createAsleepIdentityProvisioner({verifyPrincipal:async()=>principal,repository,transport});
 return {run,states,calls,repository,get network(){return network}};
}
test('provisions only a server-created ID for the authenticated principal',async()=>{
 const f=fixture();const r=await f.run({body:{participantId:99,sdkUserId:'attacker-id'}});
 assert.deepEqual(r,{status:'bound',sdkUserId:'server-created-id'});assert.deepEqual(f.calls,[['claim',7],['created',7,'server-created-id'],['bind',7,'server-created-id']]);
 assert.deepEqual(await f.run({}),r);assert.equal(f.network,1);
});
test('unauthenticated clients cannot create or claim identities',async()=>{
 const f=fixture({principal:null});assert.deepEqual(await f.run({}),{status:'unauthenticated'});assert.equal(f.network,0);assert.equal(f.calls.length,0);
});
test('timeouts and malformed responses remain pending reconciliation without duplicate creation',async()=>{
 for(const options of [{failure:true},{response:{status:201,body:{result:{user_id:''}}}},{response:{status:500,body:{result:{user_id:'id'}}}}]){
  const f=fixture(options);assert.deepEqual(await f.run({}),{status:'reconciliation_required'});assert.deepEqual(await f.run({}),{status:'reconciliation_required'});assert.equal(f.network,1);assert.equal(f.calls.filter(c=>c[0]==='bind').length,0);
 }
});
test('a saved provider ID resumes binding without another API call',async()=>{
 const f=fixture();f.states.set(7,{status:'created',sdkUserId:'saved-id'});assert.deepEqual(await f.run({}),{status:'bound',sdkUserId:'saved-id'});assert.equal(f.network,0);
});
test('concurrent requests share a durable claim and never create two users',async()=>{
 const f=fixture();let release;const gate=new Promise(resolve=>release=resolve);let count=0;
 const run=createAsleepIdentityProvisioner({verifyPrincipal:async()=>({userId:7}),repository:f.repository,transport:{async createUser(){count++;await gate;return {status:201,body:{result:{user_id:'one'}}}}}});
 const first=run({});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(await run({}),{status:'reconciliation_required'});release();assert.deepEqual(await first,{status:'bound',sdkUserId:'one'});assert.equal(count,1);
});
test('failed persistence retains claim and prevents repeating the provider call',async()=>{
 const f=fixture();f.repository.saveCreated=async()=>{throw Error('database unavailable')};await assert.rejects(f.run({}),/database unavailable/);assert.deepEqual(await f.run({}),{status:'reconciliation_required'});assert.equal(f.network,1);
});
test('bind failure resumes from the persisted provider ID without another provider call',async()=>{
 const f=fixture();const original=f.repository.bind;f.repository.bind=async()=>{throw Error('temporary bind failure')};
 await assert.rejects(f.run({}),/temporary bind failure/);assert.equal(f.states.get(7).status,'created');
 f.repository.bind=original;assert.deepEqual(await f.run({}),{status:'bound',sdkUserId:'server-created-id'});assert.equal(f.network,1);
});
