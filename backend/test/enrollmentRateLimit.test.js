const test=require('node:test');const assert=require('node:assert/strict');
const {createEnrollmentRateLimit}=require('../services/enrollmentRateLimit');
test('shared limiter uses one atomic database upsert and separate address digests',async()=>{
 const counts=new Map();let released=0;const db={getClient:async()=>({release(){released++},async query(sql,args){
  assert.match(sql,/ON CONFLICT \(address_digest\) DO UPDATE/);assert.match(sql,/statement_timestamp/);assert.equal(args[0].length,32);
  const key=args[0].toString('hex');const count=(counts.get(key)||0)+1;counts.set(key,count);return {rows:[{attempt_count:count,retry_seconds:42}]};
 }})};
 const a=createEnrollmentRateLimit(db,{maxRedemptions:2}),b=createEnrollmentRateLimit(db,{maxRedemptions:2});
 assert.equal((await a('127.0.0.1')).allowed,true);assert.equal((await b('127.0.0.1')).allowed,true);
 assert.deepEqual(await a('127.0.0.1'),{allowed:false,retryAfter:42});assert.equal((await b('::1')).allowed,true);assert.equal(released,4);
});
test('invalid limiter configuration and malformed database results fail closed',async()=>{
 assert.throws(()=>createEnrollmentRateLimit({},{}));
 const limit=createEnrollmentRateLimit({getClient:async()=>({release(){},query:async()=>({rows:[]})})});
 await assert.rejects(limit('127.0.0.1'));await assert.rejects(limit(''));
});
