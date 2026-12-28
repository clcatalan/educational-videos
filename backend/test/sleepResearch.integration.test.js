// Guarded integration test: all synthetic research rows are rolled back.
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');const {Client}=require('pg');const {parse}=require('pg-connection-string');const express=require('express');
const {createSleepResearchRouter}=require('../routes/sleepResearch');
test('sleep API stores and deduplicates events in isolated PostgreSQL',async()=>{
 const url=process.env.PHASE3_TEST_DATABASE_URL;if(!url)throw Error('PHASE3_TEST_DATABASE_URL required');
 const cfg=parse(url);if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();
 try{
  const identity=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(identity.db,'tmr_phase1_test');assert.equal(identity.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(identity.host));
  const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');
  const verifier=createVerifiedPrincipalProvider({query:(sql,args)=>c.query(sql,args)});
  assert.equal(await verifier({headers:{authorization:'Bearer '+randomBytes(32).toString('base64url')}}),null);
  await c.query('BEGIN');
  const participants=(await c.query("SELECT id,username FROM users WHERE username IN ('phase2_fixture_control_a','phase2_fixture_control_b') ORDER BY username")).rows;assert.equal(participants.length,2);
  const uid=participants[0].id,other=participants[1].id;
  const lecture=(await c.query('SELECT lecture_id FROM participant_study_lectures WHERE user_id=$1 AND sequence_position=1',[uid])).rows[0].lecture_id;
  const sid=randomUUID(),eventId=randomUUID(),volumeId=randomUUID(),stageId=randomUUID();
  await c.query(`INSERT INTO sleep_sessions(id,participant_id,asleep_user_id,asleep_session_id,study_group,study_day,protocol_version,started_at,status,planned_exposure,device_platform,initial_player_volume) VALUES($1,$2,'test-only-sdk-id','test-only-sdk-session','CONTROL',1,'ureca-12-day-v2','2026-01-01T00:00:00Z','active','{}','android',0.5)`,[sid,uid]);
  const db={getClient:async()=>({release(){},async query(sql,args){if(sql==='BEGIN')return c.query('SAVEPOINT api_request');if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT api_request');if(sql==='ROLLBACK'){await c.query('ROLLBACK TO SAVEPOINT api_request');return c.query('RELEASE SAVEPOINT api_request')}return c.query(sql,args)}})};
  let actor=uid;const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:actor})}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  const post=async(path,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}};
  const events=[{id:stageId,kind:'stage',observedAt:'2026-01-01T00:01:00Z',payload:{stage:'deep',source:'test',sequence:'1'}},{id:eventId,kind:'playback',observedAt:'2026-01-01T00:02:00Z',payload:{eventType:'started',audioId:'white_noise',audioType:'white_noise'}},{id:volumeId,kind:'volume',observedAt:'2026-01-01T00:02:00Z',payload:{newPlayerVolume:0.5,reason:'calibration'}}];
  actor=other;assert.equal((await post(`/sessions/${sid}/events`,{events})).status,404);actor=uid;
  let r=await post(`/sessions/${sid}/events`,{events});assert.equal(r.status,200);assert.equal(r.body.inserted,3);
  r=await post(`/sessions/${sid}/events`,{events});assert.equal(r.status,200);assert.equal(r.body.inserted,0);
  r=await post(`/sessions/${sid}/events`,{events:[{...events[0],payload:{...events[0].payload,stage:'wake'}}]});assert.equal(r.status,409);
  r=await post(`/sessions/${sid}/events`,{events:[{...events[0],id:randomUUID()}]});assert.equal(r.status,409);
  const saved=await c.query('SELECT event_kind FROM sleep_events WHERE session_id=$1 ORDER BY event_kind',[sid]);assert.deepEqual(saved.rows.map(x=>x.event_kind),['playback','stage','volume']);
  const snapshot={id:randomUUID(),kind:'stage',observedAt:'2026-01-01T00:05:00Z',payload:{observationType:'snapshot',source:'asleep-sdk',sdkSessionId:'test-only-sdk-session',sdkStartTime:'native-sdk-start',stages:[0,1,2,3,99]}};
  r=await post(`/sessions/${sid}/events`,{events:[snapshot]});assert.equal(r.status,200);assert.equal(r.body.inserted,1);
  r=await post(`/sessions/${sid}/events`,{events:[snapshot]});assert.equal(r.status,200);assert.equal(r.body.inserted,0);
  const missing={id:randomUUID(),kind:'stage',observedAt:'2026-01-01T00:06:00Z',payload:{observationType:'status',source:'asleep-sdk',sdkSessionId:'test-only-sdk-session',status:'missing'}};
  r=await post(`/sessions/${sid}/events`,{events:[missing]});assert.equal(r.status,200);assert.equal(r.body.inserted,1);
  r=await post(`/sessions/${sid}/events`,{events:[missing]});assert.equal(r.status,200);assert.equal(r.body.inserted,0);
  const missingStored=(await c.query('SELECT payload FROM sleep_events WHERE session_id=$1 AND event_id=$2',[sid,missing.id])).rows[0].payload;assert.equal(missingStored.status,'missing');assert.equal(missingStored.stage,undefined);
  const stored=(await c.query('SELECT payload FROM sleep_events WHERE session_id=$1 AND event_id=$2',[sid,snapshot.id])).rows[0].payload;assert.deepEqual(stored.stages,[0,1,2,3,99]);assert.equal(stored.observationType,'snapshot');
  const summary={sdkSessionId:'test-only-sdk-session',retrievedAt:'2026-01-01T02:00:00Z',sdkVersion:'3.2.1',availableFields:{fixture:true}};
  actor=other;assert.equal((await post(`/sessions/${sid}/summary`,summary)).status,404);actor=uid;
  assert.equal((await post(`/sessions/${sid}/summary`,{...summary,sdkSessionId:'unbound'})).status,409);
  r=await post(`/sessions/${sid}/summary`,summary);assert.equal(r.status,200);assert.equal(r.body.inserted,true);
  r=await post(`/sessions/${sid}/summary`,summary);assert.equal(r.status,200);assert.equal(r.body.inserted,false);
  assert.equal((await post(`/sessions/${sid}/summary`,{...summary,availableFields:{fixture:false}})).status,409);
  assert.equal((await c.query('SELECT available_fields FROM sleep_session_summaries WHERE session_id=$1',[sid])).rows[0].available_fields.fixture,true);
  const a=await c.query("INSERT INTO quiz_attempts(user_id,lecture_id,phase,correct,total,score_pct) VALUES($1,$2,'pre_sleep',1,1,100) RETURNING id",[uid,lecture]);
  const snapshotOwnerColumn=(await c.query("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sleep_session_quiz_snapshots' AND column_name='participant_id') present")).rows[0].present;
  if(snapshotOwnerColumn) await c.query("INSERT INTO sleep_session_quiz_snapshots(session_id,quiz_attempt_id,lecture_id,participant_id,phase,score,score_max,submitted_at) VALUES($1,$2,$3,$4,'pre_sleep',1,1,now())",[sid,a.rows[0].id,lecture,uid]);
  else await c.query("INSERT INTO sleep_session_quiz_snapshots(session_id,quiz_attempt_id,lecture_id,phase,score,score_max,submitted_at) VALUES($1,$2,$3,'pre_sleep',1,1,now())",[sid,a.rows[0].id,lecture]);
  assert.equal((await c.query('SELECT count(*)::int n FROM sleep_session_quiz_snapshots WHERE session_id=$1',[sid])).rows[0].n,1);
  actor=other;assert.equal((await post(`/sessions/${sid}/finalize`,{status:'incomplete',endedAt:'2026-01-01T01:00:00Z'})).status,404);actor=uid;
  r=await post(`/sessions/${sid}/finalize`,{status:'incomplete',endedAt:'2026-01-01T01:00:00Z'});assert.equal(r.status,200);assert.equal((await c.query('SELECT status FROM sleep_sessions WHERE id=$1',[sid])).rows[0].status,'incomplete');
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.query('ROLLBACK').catch(()=>{});await c.end()}
});



test('provider report refresh and completion use owner-checked PostgreSQL transactions',async()=>{
 const {createHash,randomBytes}=require('node:crypto'),{createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');
 const cfg=parse(process.env.PHASE3_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();
 try{
  const identity=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(identity.db,'tmr_phase1_test');assert.equal(identity.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(identity.host));
  await c.query('CREATE TEMP TABLE users(id int PRIMARY KEY,is_admin boolean NOT NULL)');
  await c.query('CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id int,revoked_at timestamptz,expires_at timestamptz NOT NULL)');
  await c.query('CREATE TEMP TABLE sleep_sessions(id uuid PRIMARY KEY,participant_id int,asleep_user_id text,asleep_session_id text,status text,started_at timestamptz,ended_at timestamptz)');
  await c.query('CREATE TEMP TABLE participant_asleep_identities(participant_id int PRIMARY KEY,asleep_user_id text)');
  await c.query('CREATE TEMP TABLE asleep_identity_claims(participant_id int PRIMARY KEY,sdk_user_id text,state text)');
  await c.query('CREATE TEMP TABLE sleep_session_summaries(session_id uuid PRIMARY KEY,sdk_session_id text,retrieval_status text,retrieved_at timestamptz,sdk_version text,available_fields jsonb)');
  const token=randomBytes(32).toString('base64url'),other=randomBytes(32).toString('base64url'),hash=t=>createHash('sha256').update(Buffer.from(t,'base64url')).digest(),sid=randomUUID();
  await c.query('INSERT INTO users VALUES(101,false),(102,false)');
  await c.query("INSERT INTO participant_access_tokens VALUES($1,101,NULL,now()+interval '1 hour'),($2,102,NULL,now()+interval '1 hour')",[hash(token),hash(other)]);
  await c.query("INSERT INTO sleep_sessions VALUES($1,101,'synthetic-sdk-user','synthetic-sdk-session','active','2026-01-01T00:00:00Z',NULL)",[sid]);
  await c.query("INSERT INTO participant_asleep_identities VALUES(101,'synthetic-sdk-user')");await c.query("INSERT INTO asleep_identity_claims VALUES(101,'synthetic-sdk-user','bound')");
  const db={query:(sql,args)=>c.query(sql,args),getClient:async()=>({query:async(sql,args)=>{try{return await c.query(sql,args)}catch(e){console.error('temporary fixture query failed:',e.message,sql);throw e}},release(){}})};let state='CLOSED';
  const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:createVerifiedPrincipalProvider(db),asleepTransport:{getSession:async(user,id)=>{assert.equal(user,'synthetic-sdk-user');return {session:{id,state,end_time:'2026-01-01T01:00:00Z'}}}}}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});const base=`http://127.0.0.1:${server.address().port}/sessions/${sid}`;
  const post=(path,t)=>fetch(base+path,{method:'POST',headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:'{}'});
  assert.equal((await post('/refresh-report',other)).status,404);assert.equal((await post('/refresh-report',token)).status,202);assert.equal((await post('/complete',token)).status,409);
  state='COMPLETE';let r=await post('/refresh-report',token);assert.equal(r.status,200);assert.equal((await r.json()).inserted,true);
  r=await post('/complete',token);assert.equal(r.status,200);assert.equal((await r.json()).finalized,true);assert.equal((await c.query('SELECT status FROM sleep_sessions WHERE id=$1',[sid])).rows[0].status,'completed');
  r=await post('/complete',token);assert.equal(r.status,200);assert.equal((await r.json()).finalized,false);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.end()}
});

test('authenticated recording session, quiz linkage and event retry use Phase 5 tables',async()=>{
 const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');
 const cfg=parse(process.env.PHASE3_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();
 try{
  const ident=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(ident.db,'tmr_phase1_test');assert.equal(ident.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(ident.host));await c.query('BEGIN');
  await c.query('CREATE TEMP TABLE participant_asleep_identities(participant_id int PRIMARY KEY,asleep_user_id text)');
  await c.query('CREATE TEMP TABLE asleep_identity_claims(participant_id int PRIMARY KEY,sdk_user_id text,state text)');
  await c.query('CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id int,revoked_at timestamptz,expires_at timestamptz NOT NULL)');
  const uid=(await c.query("INSERT INTO users(username,study_group,study_start_date,study_timezone,protocol_version) VALUES($1,'CONTROL','2026-01-01','UTC','ureca-12-day-v2') RETURNING id",['bind-rollback-'+randomUUID()])).rows[0].id;
  await c.query("INSERT INTO participant_study_lectures(user_id,lecture_id,sequence_position) SELECT $1,m.lecture_id,m.sequence_position FROM participant_study_lectures m JOIN users u ON u.id=m.user_id WHERE u.username='phase2_fixture_control_a'",[uid]);
  const lecture=(await c.query('SELECT lecture_id FROM participant_study_lectures WHERE user_id=$1 AND sequence_position=1',[uid])).rows[0].lecture_id;
  await c.query("INSERT INTO quiz_attempts(user_id,lecture_id,phase,correct,total,score_pct,submitted_at) VALUES($1,$2,'pre_sleep',1,1,100,'2026-01-02T00:00:00Z')",[uid,lecture]);
  await c.query("INSERT INTO participant_asleep_identities VALUES($1,'synthetic-user')",[uid]);await c.query("INSERT INTO asleep_identity_claims VALUES($1,'synthetic-user','bound')",[uid]);
  const token=randomBytes(32).toString('base64url'),digest=require('node:crypto').createHash('sha256').update(Buffer.from(token,'base64url')).digest();
  await c.query("INSERT INTO participant_access_tokens VALUES($1,$2,NULL,now()+interval '1 hour')",[digest,uid]);
  const db={query:(sql,args)=>c.query(sql,args),getClient:async()=>({release(){},async query(sql,args){if(sql.startsWith('BEGIN'))return c.query('SAVEPOINT request');if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT request');if(sql==='ROLLBACK'){await c.query('ROLLBACK TO SAVEPOINT request');return c.query('RELEASE SAVEPOINT request')}return c.query(sql,args)}})};
  const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:createVerifiedPrincipalProvider(db),asleepTransport:{getSession:async(user,id)=>{assert.equal(user,'synthetic-user');return {session:{id,state:'OPEN',start_time:'2026-01-03T01:00:00Z'}}}}}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});const url=`http://127.0.0.1:${server.address().port}`,sid=randomUUID();
  const post=async(path,body)=>{const r=await fetch(url+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}};
  const request={id:sid,sdkSessionId:'synthetic-session',initialPlayerVolume:0.5,platform:'android'};let r=await post('/sessions/bind',request);assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.playbackAuthorized,false);assert.equal(r.body.studyDay,3);
  r=await post('/sessions/bind',request);assert.equal(r.status,200);assert.equal(r.body.created,false);
  const linked=(await c.query('SELECT participant_id,phase,score FROM sleep_session_quiz_snapshots WHERE session_id=$1',[sid])).rows;assert.equal(linked.length,1);assert.equal(linked[0].participant_id,uid);assert.equal(linked[0].phase,'pre_sleep');
  const event={id:randomUUID(),kind:'stage',observedAt:'2026-01-03T01:02:00Z',payload:{observationType:'snapshot',source:'asleep-sdk',sdkSessionId:'synthetic-session',stages:[0,1,2,3,99]}};
  r=await post(`/sessions/${sid}/events`,{events:[event]});assert.equal(r.status,200);assert.equal(r.body.inserted,1);r=await post(`/sessions/${sid}/events`,{events:[event]});assert.equal(r.status,200);assert.equal(r.body.inserted,0);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
