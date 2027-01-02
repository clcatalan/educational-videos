// Simulated invitations and credentials in PostgreSQL temporary tables only.
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {Client}=require('pg'),{parse}=require('pg-connection-string'),{randomBytes,createHash}=require('node:crypto');
const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal'),{createEnrollmentRouter}=require('../routes/enrollment');
test('scoped admin invitation issuance, issuer revocation and one-time redemption',async()=>{
 const cfg=parse(process.env.PHASE1_TEST_DATABASE_URL||'');if(cfg.database!=='tmr_phase1_test'||cfg.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(cfg.host))throw Error('Wrong test target');
 const c=new Client({...cfg,connectionTimeoutMillis:5000});let server;await c.connect();try{
  const i=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];assert.equal(i.db,'tmr_phase1_test');assert.equal(i.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(i.host));assert.ok(['127.0.0.1','::1'].includes(i.client));
  await c.query('BEGIN');await c.query('CREATE TEMP TABLE users(id integer PRIMARY KEY,is_admin boolean NOT NULL) ON COMMIT DROP');
  await c.query("CREATE TEMP TABLE participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id integer,expires_at timestamptz,revoked_at timestamptz,credential_scope text DEFAULT 'participant') ON COMMIT DROP");
  await c.query('CREATE TEMP TABLE participant_enrollment_invites(token_digest bytea PRIMARY KEY,participant_id integer,created_by integer,expires_at timestamptz,redeemed_at timestamptz,revoked_at timestamptz) ON COMMIT DROP');
  await c.query('INSERT INTO users VALUES(1,true),(2,true),(3,false)');const issue=async(id,scope)=>{const b=randomBytes(32);await c.query("INSERT INTO participant_access_tokens(token_digest,participant_id,expires_at,credential_scope) VALUES($1,$2,now()+interval '1 hour',$3)",[createHash('sha256').update(b).digest(),id,scope]);return b.toString('base64url')};
  const admin=await issue(1,'admin'),other=await issue(2,'admin'),participant=await issue(1,'participant');
  const db={query:(...a)=>c.query(...a),getClient:async()=>({release(){},query(sql,args){if(sql==='BEGIN')return c.query('SAVEPOINT req');if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT req');if(sql==='ROLLBACK')return c.query('ROLLBACK TO SAVEPOINT req');return c.query(sql,args)}})};
  const verify=createVerifiedPrincipalProvider(db);const issue=require('../services/invitationIssuer').createInvitationIssuer({authenticateService:async()=>true,verifyAdministrator:verify,db,audit:{append:async()=>{}}});
  const invitationIssuer={post:async(path,body,authorization)=>{const result=await issue({body,headers:{authorization}});return {status:result.status==='issued'?201:result.status==='not_found'?404:503,body:result}}};
  const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:verify,invitationIssuer,limiter:async()=>({allowed:true,retryAfter:1})}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});const base=`http://127.0.0.1:${server.address().port}`;
  const post=(path,token,body)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  assert.equal((await post('/invitations',participant,{participantId:3})).status,403);assert.equal((await post('/invitations',admin,{participantId:1})).status,404);
  let r=await post('/invitations',admin,{participantId:3});assert.equal(r.status,201);const code=(await r.json()).invitation;assert.equal((await post('/invitations/revoke',other,{invitation:code})).status,204);
  assert.equal((await post('/invitations/revoke',admin,{invitation:code})).status,204);assert.equal((await post('/redeem',null,{invitation:code})).status,401);
  r=await post('/invitations',admin,{participantId:3});const code2=(await r.json()).invitation;assert.equal((await post('/redeem',null,{invitation:code2})).status,201);assert.equal((await post('/redeem',null,{invitation:code2})).status,401);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
