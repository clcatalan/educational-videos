// Isolated PostgreSQL temporary tables and rollback; no Phase 7 migration.
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {Client}=require('pg'),{parse}=require('pg-connection-string'),{randomBytes,createHash}=require('node:crypto');
const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal'),{createSleepResearchRouter}=require('../routes/sleepResearch');
test('recording readiness verifies bearer, identity and scheduled quiz against PostgreSQL',async()=>{
 const config=parse(process.env.PHASE1_TEST_DATABASE_URL||'');if(config.database!=='tmr_phase1_test'||config.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(config.host))throw Error('Wrong test target');
 const c=new Client({...config,connectionTimeoutMillis:5000});let server;await c.connect();try{
  const x=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];assert.equal(x.db,'tmr_phase1_test');assert.equal(x.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(x.host));assert.ok(['127.0.0.1','::1'].includes(x.client));
  await c.query('BEGIN');
  await c.query('CREATE TEMP TABLE users(id integer PRIMARY KEY,is_admin boolean,study_group text,protocol_version text,study_timezone text,study_start_date date) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id integer,revoked_at timestamptz,expires_at timestamptz) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE participant_asleep_identities(participant_id integer,asleep_user_id text) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE asleep_identity_claims(participant_id integer,sdk_user_id text,state text) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE participant_study_lectures(user_id integer,sequence_position integer,lecture_id integer) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE quiz_attempts(user_id integer,lecture_id integer,phase text) ON COMMIT DROP');
  await c.query("INSERT INTO users VALUES(101,false,'CONTROL','ureca-12-day-v2','UTC',(now() AT TIME ZONE 'UTC')::date)");
  await c.query("INSERT INTO participant_asleep_identities VALUES(101,'sdk-test')");await c.query("INSERT INTO asleep_identity_claims VALUES(101,'sdk-test','bound')");
  await c.query('INSERT INTO participant_study_lectures SELECT 101,n,100+n FROM generate_series(1,5) n');
  const bytes=randomBytes(32),token=bytes.toString('base64url');await c.query("INSERT INTO participant_access_tokens VALUES($1,101,NULL,now()+interval '1 hour')",[createHash('sha256').update(bytes).digest()]);
  const db={query:(...a)=>c.query(...a),getClient:async()=>({release(){},query(sql,args){if(sql.startsWith('BEGIN'))return c.query('SAVEPOINT route');if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT route');if(sql==='ROLLBACK')return c.query('ROLLBACK TO SAVEPOINT route');return c.query(sql,args)}})};
  const app=express();app.use(createSleepResearchRouter({db,verifyPrincipal:createVerifiedPrincipalProvider(db)}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});const url=`http://127.0.0.1:${server.address().port}/recording-readiness`;
  assert.equal((await fetch(url)).status,401);let r=await fetch(url,{headers:{authorization:'Bearer '+token}});assert.deepEqual(await r.json(),{ready:false,playbackAuthorized:false});
  await c.query("INSERT INTO quiz_attempts VALUES(101,101,'pre_sleep')");r=await fetch(url,{headers:{authorization:'Bearer '+token}});assert.deepEqual(await r.json(),{ready:true,sdkUserId:'sdk-test',studyDay:1,playbackAuthorized:false});
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
