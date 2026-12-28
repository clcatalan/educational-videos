// Temporary PostgreSQL tables only; no Phase 6 migration required.
const test=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('pg'),{parse}=require('pg-connection-string'),{randomBytes,createHash}=require('node:crypto');
const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');
test('token scope and current user role both gate administrator rights in PostgreSQL',async()=>{
 const config=parse(process.env.PHASE1_TEST_DATABASE_URL||'');
 if(config.database!=='tmr_phase1_test'||config.user!=='sc3020_tester'||!['127.0.0.1','localhost','::1'].includes(config.host))throw Error('Wrong test target');
 const c=new Client({...config,connectionTimeoutMillis:5000});await c.connect();
 try {
  const i=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];
  assert.equal(i.db,'tmr_phase1_test');assert.equal(i.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(i.host));assert.ok(['127.0.0.1','::1'].includes(i.client));
  await c.query('BEGIN');
  await c.query('CREATE TEMP TABLE users(id integer PRIMARY KEY,is_admin boolean NOT NULL) ON COMMIT DROP');
  await c.query('CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id integer,revoked_at timestamptz,expires_at timestamptz,credential_scope text) ON COMMIT DROP');
  await c.query('INSERT INTO users VALUES(11,true),(12,false)');
  const cases=[[11,'participant',false],[11,'admin',true],[12,'admin',false]];const verify=createVerifiedPrincipalProvider({query:(...args)=>c.query(...args)});
  for(const [id,scope,expected] of cases){const bytes=randomBytes(32),token=bytes.toString('base64url');await c.query("INSERT INTO participant_access_tokens VALUES($1,$2,NULL,now()+interval '1 hour',$3)",[createHash('sha256').update(bytes).digest(),id,scope]);assert.deepEqual(await verify({headers:{authorization:'Bearer '+token}}),{userId:id,isAdmin:expected})}
 }finally{await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
