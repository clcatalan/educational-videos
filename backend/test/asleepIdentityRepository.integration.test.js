// Temp-table integration: no permanent records or administrator privileges required.
const test=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('pg');const {parse}=require('pg-connection-string');
const {createAsleepIdentityRepository}=require('../services/asleepIdentityRepository');
test('durable claim and binding repository against isolated PostgreSQL temporary tables',async()=>{
 const cfg=parse(process.env.PHASE3_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});await c.connect();
 try {
  const ident=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(ident.db,'tmr_phase1_test');assert.equal(ident.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(ident.host));
  await c.query(`CREATE TEMP TABLE asleep_identity_claims (participant_id int PRIMARY KEY,state text NOT NULL,sdk_user_id text UNIQUE,updated_at timestamptz DEFAULT now())`);
  await c.query(`CREATE TEMP TABLE participant_asleep_identities (participant_id int PRIMARY KEY,asleep_user_id text UNIQUE NOT NULL,verified_at timestamptz NOT NULL)`);
  await c.query(`CREATE TEMP TABLE asleep_identity_reconciliation_audit (actor_id int CHECK(actor_id<>999),participant_id int,action text)`);
  const repo=createAsleepIdentityRepository({getClient:async()=>({query:(q,p)=>c.query(q,p),release(){}})});
  assert.deepEqual(await repo.claim(101),{status:'claimed'});assert.equal((await repo.claim(101)).status,'pending');
  await repo.saveCreated(101,'synthetic-id');assert.equal((await repo.claim(101)).status,'created');await repo.bind(101,'synthetic-id');assert.equal(await repo.lookupBound(101),'synthetic-id');assert.equal(await repo.lookupBound(102),null);
  await assert.rejects(repo.bind(102,'synthetic-id'));
  assert.equal((await repo.claim(102)).status,'claimed');await repo.markUncertain(102);assert.equal((await repo.claim(102)).status,'uncertain');await assert.rejects(repo.saveCreated(102,'other'));
  await c.query("INSERT INTO participant_asleep_identities VALUES(103,'preexisting',now())");assert.equal((await repo.claim(103)).status,'uncertain');assert.equal(await repo.lookupBound(103),null);
  await c.query("INSERT INTO asleep_identity_claims(participant_id,state,sdk_user_id) VALUES(104,'bound','claim-only'),(105,'bound','claim-mismatch')");
  await c.query("INSERT INTO participant_asleep_identities VALUES(105,'different-id',now())");
  assert.equal((await repo.claim(104)).status,'uncertain');assert.equal((await repo.claim(105)).status,'uncertain');
  assert.equal(await repo.lookupBound(104),null);assert.equal(await repo.lookupBound(105),null);
  assert.deepEqual(await repo.reconcileCreated(102,7),{status:'manual_evidence_required'});
  await assert.rejects(repo.reconcileCreated(105,7),/conflict/);
  await repo.claim(106);await repo.saveCreated(106,'synthetic-resume');
  await assert.rejects(repo.reconcileCreated(106,999));
  assert.equal((await repo.claim(106)).status,'created');assert.equal(await repo.lookupBound(106),null);
  assert.deepEqual(await repo.reconcileCreated(106,7),{status:'bound',changed:true});
  assert.deepEqual(await repo.reconcileCreated(106,7),{status:'bound',changed:false});
  assert.equal(await repo.lookupBound(106),'synthetic-resume');
  assert.deepEqual((await c.query('SELECT actor_id,participant_id,action FROM asleep_identity_reconciliation_audit ORDER BY action DESC')).rows,
   [{actor_id:7,participant_id:106,action:'resumed_created'},{actor_id:7,participant_id:106,action:'already_bound'}]);
  await repo.claim(107);await repo.saveCreated(107,'preexisting');await assert.rejects(repo.reconcileCreated(107,7),/conflict/);
  assert.equal((await repo.claim(107)).status,'created');assert.equal(await repo.lookupBound(107),null);

 }finally{await c.end()}
});
test('authenticated identity endpoint uses PostgreSQL token expiry and server-created IDs',async()=>{
 const {randomBytes,createHash}=require('node:crypto');const express=require('express');
 const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');const {createAsleepIdentityRouter}=require('../routes/asleepIdentity');
 const cfg=parse(process.env.PHASE3_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();
 try {
  const i=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(i.db,'tmr_phase1_test');assert.equal(i.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(i.host));
  await c.query('CREATE TEMP TABLE users(id integer PRIMARY KEY,is_admin boolean NOT NULL)');
  await c.query('CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id integer,revoked_at timestamptz,expires_at timestamptz NOT NULL)');
  await c.query('CREATE TEMP TABLE asleep_identity_claims(participant_id int PRIMARY KEY,state text NOT NULL,sdk_user_id text UNIQUE,updated_at timestamptz DEFAULT now())');
  await c.query('CREATE TEMP TABLE participant_asleep_identities(participant_id int PRIMARY KEY,asleep_user_id text UNIQUE NOT NULL,verified_at timestamptz NOT NULL)');
  const token=randomBytes(32).toString('base64url'),expired=randomBytes(32).toString('base64url');const digest=t=>createHash('sha256').update(Buffer.from(t,'base64url')).digest();
  await c.query('INSERT INTO users VALUES(101,false),(102,false)');
  await c.query("INSERT INTO participant_access_tokens VALUES($1,101,NULL,now()+interval '1 hour'),($2,102,NULL,now()-interval '1 hour')",[digest(token),digest(expired)]);
  const db={query:(sql,args)=>c.query(sql,args),getClient:async()=>({query:(sql,args)=>c.query(sql,args),release(){}})};
  let calls=0;const transport={createUser:async()=>{calls++;return {status:201,body:{result:{user_id:'provider-owned'}}}}};
  const app=express();app.use(express.json());app.use(createAsleepIdentityRouter({verifyPrincipal:createVerifiedPrincipalProvider(db),repository:createAsleepIdentityRepository(db),transport}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});const base=`http://127.0.0.1:${server.address().port}`;
  const post=(t,body={})=>fetch(base+'/',{method:'POST',headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post(expired)).status,401);assert.equal((await post(token,{sdkUserId:'wrong'})).status,400);assert.equal(calls,0);
  let r=await post(token);assert.equal(r.status,200);assert.equal((await r.json()).sdkUserId,'provider-owned');
  r=await post(token);assert.equal(r.status,200);assert.equal(calls,1);assert.equal((await c.query("SELECT state FROM asleep_identity_claims WHERE participant_id=101")).rows[0].state,'bound');
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.end()}
});
