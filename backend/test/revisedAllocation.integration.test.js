// Synthetic baseline plan; all inserts roll back, although sequences may advance.
const test=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('pg'),{parse}=require('pg-connection-string'),{randomUUID}=require('node:crypto');
const {createOrGetRevisedOrder}=require('../db/revisedOrders');
test('baseline nominal allocation and cue order persist idempotently in PostgreSQL',async()=>{
 const cfg=parse(process.env.PHASE1_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['127.0.0.1','localhost','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});await c.connect();try{
  const i=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];assert.equal(i.db,'tmr_phase1_test');assert.equal(i.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(i.host));assert.ok(['127.0.0.1','::1'].includes(i.client));
  await c.query('BEGIN');const uid=(await c.query("INSERT INTO users(username,study_group,study_start_date,study_timezone,protocol_version) VALUES($1,'STANDARD_TMR',(now() AT TIME ZONE 'UTC')::date,'UTC','ureca-12-day-v2') RETURNING id",['allocation-rollback-'+randomUUID()])).rows[0].id;
  await c.query("INSERT INTO participant_study_lectures(user_id,lecture_id,sequence_position) SELECT $1,m.lecture_id,m.sequence_position FROM participant_study_lectures m JOIN users u ON u.id=m.user_id WHERE u.username='phase2_fixture_control_a'",[uid]);
  const cues=(await c.query('SELECT p.playlist_id FROM participant_study_lectures m JOIN lecture_playlist p ON p.lecture_id=m.lecture_id WHERE m.user_id=$1',[uid])).rows;assert.equal(cues.length,5);
  const catalog=Object.fromEntries(cues.map((x,i)=>[x.playlist_id,{filename:`fixture-${i}.mp3`} ]));
  const db={getClient:async()=>({release(){},query(sql,args){if(sql.startsWith('BEGIN'))return c.query('SAVEPOINT plan');if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT plan');if(sql==='ROLLBACK')return c.query('ROLLBACK TO SAVEPOINT plan');return c.query(sql,args)}})};
  const args={userId:uid,studyDay:1,now:new Date()},options={catalog,assetExists:()=>true,randomInt:()=>0};const a=await createOrGetRevisedOrder(args,db,options),b=await createOrGetRevisedOrder(args,db,options);assert.equal(a.created,true);assert.equal(b.created,false);assert.deepEqual(a.lectureIds,b.lectureIds);assert.deepEqual(b.allocation,{kind:'equal_nominal',totalMs:1800000,perCueMs:1800000,playbackAuthorized:false});
  const saved=await c.query("SELECT configuration_snapshot FROM study_orders WHERE user_id=$1 AND protocol_version='ureca-12-day-v2'",[uid]);assert.equal(saved.rows.length,1);assert.deepEqual(saved.rows[0].configuration_snapshot.allocation,b.allocation);
 }finally{await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
