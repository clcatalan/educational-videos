// Isolated PostgreSQL; temporary table only, all work rolled back.
const test=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('pg'),{parse}=require('pg-connection-string');
const {createEnrollmentRateLimit}=require('../services/enrollmentRateLimit');
test('shared limiter survives independent instances and resets an expired PostgreSQL window',async()=>{
 const config=parse(process.env.PHASE1_TEST_DATABASE_URL||'');
 if(config.database!=='tmr_phase1_test'||config.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(config.host))throw Error('Wrong test target');
 const c=new Client({...config,connectionTimeoutMillis:5000});await c.connect();
 try{const actual=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];
  assert.equal(actual.db,'tmr_phase1_test');assert.equal(actual.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(actual.host));assert.ok(['127.0.0.1','::1'].includes(actual.client));
  await c.query('BEGIN');await c.query('CREATE TEMP TABLE enrollment_rate_limits(address_digest bytea PRIMARY KEY,attempt_count integer NOT NULL,window_expires_at timestamptz NOT NULL) ON COMMIT DROP');
  const db={getClient:async()=>({query:(...args)=>c.query(...args),release(){}})};
  const first=createEnrollmentRateLimit(db,{maxRedemptions:2,windowMs:1000}),second=createEnrollmentRateLimit(db,{maxRedemptions:2,windowMs:1000});
  assert.equal((await first('127.0.0.1')).allowed,true);assert.equal((await second('127.0.0.1')).allowed,true);assert.equal((await first('127.0.0.1')).allowed,false);
  await c.query("UPDATE enrollment_rate_limits SET window_expires_at=statement_timestamp()-interval '1 second'");assert.equal((await second('127.0.0.1')).allowed,true);
 }finally{await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
