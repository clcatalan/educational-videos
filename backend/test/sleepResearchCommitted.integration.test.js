// Explicitly opt-in: this creates permanent, clearly marked synthetic research rows.
// It never creates or changes participants and must only target the isolated test DB.
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');const {Client}=require('pg');const {parse}=require('pg-connection-string');const express=require('express');
const {createSleepResearchRouter}=require('../routes/sleepResearch');
const enabled=process.env.RUN_COMMITTED_SYNTHETIC_RESEARCH_TEST==='yes';
test('synthetic API snapshot and report persist after commit', {skip:!enabled}, async()=>{
 const cfg=parse(process.env.PHASE3_TEST_DATABASE_URL||'');
 if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();
 try{
  const identity=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) server,host(inet_client_addr()) client')).rows[0];
  assert.equal(identity.db,'tmr_phase1_test');assert.equal(identity.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(identity.server));assert.ok(['127.0.0.1','::1'].includes(identity.client));
  const users=(await c.query("SELECT u.id FROM users u WHERE u.username='phase2_fixture_control_a' AND u.study_group='CONTROL'")).rows;assert.equal(users.length,1);
  const uid=users[0].id,sid=randomUUID(),sdkId=`synthetic-only-${sid}`;
  // A direct synthetic fixture is necessary because production session creation is deliberately disabled.
  await c.query(`INSERT INTO sleep_sessions(id,participant_id,asleep_user_id,asleep_session_id,study_group,study_day,protocol_version,started_at,ended_at,status,planned_exposure,device_platform,initial_player_volume) VALUES($1,$2,$3,$4,'CONTROL',1,'synthetic-test-only','2026-01-01T00:00:00Z','2026-01-01T01:00:00Z','incomplete','{}','android',0.5)`,[sid,uid,`synthetic-only-user-${sid}`,sdkId]);
  const db={getClient:async()=>({release(){},query:(sql,args)=>c.query(sql,args)})};
  // This injected test principal is not a production authentication verification.
  const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:uid})}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  const post=async(path,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}};
  const stage={id:randomUUID(),kind:'stage',observedAt:'2026-01-01T00:05:00Z',payload:{observationType:'snapshot',source:'asleep-sdk',sdkSessionId:sdkId,sdkStartTime:'synthetic',stages:[0,1,2,3,99]}};
  const volume={id:randomUUID(),kind:'volume',observedAt:'2026-01-01T00:05:01Z',payload:{newPlayerVolume:0.5,reason:'synthetic calibration'}};
  const music={id:randomUUID(),kind:'playback',observedAt:'2026-01-01T00:05:02Z',payload:{eventType:'stopped',audioType:'music',audioId:'synthetic-cue',actualDurationMs:42}};
  const noise={id:randomUUID(),kind:'playback',observedAt:'2026-01-01T00:05:03Z',payload:{eventType:'stopped',audioType:'white_noise',audioId:'synthetic-noise',actualDurationMs:41}};
  const events=[stage,volume,music,noise];let r=await post(`/sessions/${sid}/events`,{events});assert.equal(r.status,200);assert.equal(r.body.inserted,4);
  r=await post(`/sessions/${sid}/events`,{events});assert.equal(r.status,200);assert.equal(r.body.inserted,0);
  const report={sdkSessionId:sdkId,retrievedAt:'2026-01-01T02:00:00Z',sdkVersion:'synthetic-test',availableFields:{synthetic:true}};
  r=await post(`/sessions/${sid}/summary`,report);assert.equal(r.status,200);assert.equal(r.body.inserted,true);
  r=await post(`/sessions/${sid}/summary`,report);assert.equal(r.status,200);assert.equal(r.body.inserted,false);
  const check=new Client({...cfg,connectionTimeoutMillis:5000});await check.connect();
  try {const rows=await check.query('SELECT event_kind,payload FROM sleep_events WHERE session_id=$1 ORDER BY observed_at',[sid]);assert.equal(rows.rows.length,4);assert.deepEqual(rows.rows[0].payload.stages,[0,1,2,3,99]);assert.equal(rows.rows[2].payload.audioType,'music');assert.equal(rows.rows[3].payload.audioType,'white_noise');const summary=await check.query('SELECT available_fields FROM sleep_session_summaries WHERE session_id=$1',[sid]);assert.equal(summary.rows[0].available_fields.synthetic,true)} finally {await check.end()}
  console.log(`Committed synthetic session ${sid}; 4 events and 1 summary remain in isolated test database`);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.end()}
});
