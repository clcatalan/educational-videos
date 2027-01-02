// Administrator-session fixture; application SQL executes under SET LOCAL ROLE.
// Synthetic data and DDL are rolled back. Asleep and authentication are simulated.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const express=require('express'),{Client}=require('pg'),{parse}=require('pg-connection-string');
const {createSleepResearchRouter}=require('../routes/sleepResearch');
const {diagnostic}=require('./disposableDiagnostics');
test('real recording route with disposable restricted PostgreSQL role',async()=>{
 const cfg=parse(process.env.DISPOSABLE_TEST_DATABASE_URL||'');
 if(cfg.database!=='tmr_phase67_privilege_disposable'||cfg.user!=='postgres'||!['127.0.0.1','localhost','::1'].includes(cfg.host))throw Error('Wrong disposable target');
 let password;
 if(process.env.DISPOSABLE_INTERACTIVE_PASSWORD==='1'){
  if(!process.stdin.isTTY||!process.stderr.isTTY)throw Error('A private interactive terminal is required');
  const readline=require('node:readline/promises'),{Writable}=require('node:stream');
  const hidden=new Writable({write(chunk,encoding,callback){callback()}});hidden.isTTY=true;
  const rl=readline.createInterface({input:process.stdin,output:hidden,terminal:true});
  process.stderr.write('Local PostgreSQL administrator password (input hidden): ');
  try{password=await rl.question('')}finally{rl.close();process.stderr.write('\n')}
 }
 const c=new Client({...cfg,...(password===undefined?{}:{password}),connectionTimeoutMillis:5000});let server,setupComplete=false;
 try{await c.connect()}catch(error){c.connection?.stream?.destroy();await c.end().catch(()=>{});throw error}finally{password=undefined}
 try{
  const i=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];
  assert.equal(i.db,'tmr_phase67_privilege_disposable');assert.equal(i.role,'postgres');assert.ok(['127.0.0.1','::1'].includes(i.host));assert.ok(['127.0.0.1','::1'].includes(i.client));
  const sql=fs.readFileSync(path.join(__dirname,'../db/phase67-disposable-harness.sql'),'utf8');
  const marker='-- The negative permission checks below run under the app role.';if(!sql.includes(marker))throw Error('Harness setup marker missing');
  await c.query(sql.slice(0,sql.indexOf(marker)).replace(/^\\set ON_ERROR_STOP on\s*$/m,''));setupComplete=true;
  await c.query(`ALTER TABLE public.quiz_attempts ADD COLUMN user_id integer, ADD COLUMN lecture_id integer, ADD COLUMN phase text, ADD COLUMN correct integer, ADD COLUMN total integer, ADD COLUMN submitted_at timestamptz;
    UPDATE public.quiz_attempts SET user_id=1,lecture_id=1,phase='pre_sleep',correct=1,total=2,submitted_at='2026-01-02T00:00:00Z' WHERE id=1;
    -- Reproduce Phase 5's snapshot ownership constraints on this empty fixture.
    ALTER TABLE public.quiz_attempts ADD CONSTRAINT quiz_attempts_id_owner_lecture_key UNIQUE(id,user_id,lecture_id);
    ALTER TABLE public.sleep_session_quiz_snapshots ADD COLUMN participant_id integer NOT NULL;
    ALTER TABLE public.sleep_session_quiz_snapshots ADD CONSTRAINT snapshot_session_owner_fkey FOREIGN KEY(participant_id,session_id) REFERENCES public.sleep_sessions(participant_id,id) ON DELETE RESTRICT;
    ALTER TABLE public.sleep_session_quiz_snapshots ADD CONSTRAINT snapshot_quiz_owner_lecture_fkey FOREIGN KEY(quiz_attempt_id,participant_id,lecture_id) REFERENCES public.quiz_attempts(id,user_id,lecture_id) ON DELETE RESTRICT;
    INSERT INTO public.lectures SELECT n FROM generate_series(2,5) n;
    CREATE TABLE public.participant_study_lectures(user_id integer,sequence_position integer,lecture_id integer);
    INSERT INTO public.participant_study_lectures SELECT 1,n,n FROM generate_series(1,5) n;
    UPDATE public.users SET protocol_version='ureca-12-day-v2',study_timezone='UTC',study_start_date='2026-01-01' WHERE id=1;
    INSERT INTO public.participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES(1,'synthetic-sdk',now());
    INSERT INTO public.asleep_identity_claims(participant_id,state,sdk_user_id) VALUES(1,'bound','synthetic-sdk');
    GRANT SELECT ON public.participant_study_lectures TO tmr_phase67_disposable_app`);
  await c.query('SET LOCAL ROLE tmr_phase67_disposable_app');
  const db={getClient:async()=>({release(){},async query(sql,args){
    try{if(sql.startsWith('BEGIN'))return await c.query('SAVEPOINT route');if(sql==='COMMIT')return await c.query('RELEASE SAVEPOINT route');if(sql==='ROLLBACK')return await c.query('ROLLBACK TO SAVEPOINT route');return await c.query(sql,args)}
    catch(error){process.stderr.write(diagnostic(sql,error)+'\n');throw error}
  }})};
  const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:1}),asleepTransport:{getSession:async()=>({session:{id:'synthetic-session',state:'OPEN',start_time:'2026-01-03T12:00:00Z'}})}}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  const url=`http://127.0.0.1:${server.address().port}/sessions/bind`,body={id:'00000000-0000-4000-8000-000000000123',sdkSessionId:'synthetic-session',initialPlayerVolume:0.5,platform:'android'};
  const post=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  let r=await post();assert.equal(r.status,201,await r.text());r=await post();assert.equal(r.status,200,await r.text());
  assert.equal((await c.query('SELECT count(*)::int AS n FROM public.sleep_sessions')).rows[0].n,1);
  assert.equal((await c.query('SELECT count(*)::int AS n FROM public.sleep_session_quiz_snapshots')).rows[0].n,1);
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  try{await c.query('ROLLBACK');if(setupComplete){const r=await c.query("SELECT to_regclass('public.users') IS NULL AND to_regclass('public.sleep_sessions') IS NULL AND to_regclass('public.sleep_session_quiz_snapshots') IS NULL AS cleared");assert.equal(r.rows[0].cleared,true,'Disposable fixture rollback verification failed');process.stderr.write('Disposable fixture rollback verified.\n')}}finally{await c.end()}
 }
});
