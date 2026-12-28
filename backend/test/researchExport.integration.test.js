const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const{Pool}=require('pg'),{parse}=require('pg-connection-string');const{createSleepResearchRouter}=require('../routes/sleepResearch');
test('verified-admin research export scopes PostgreSQL data to the requested fixture participant',async()=>{
 const url=process.env.PHASE3_TEST_DATABASE_URL;if(!url)throw Error('PHASE3_TEST_DATABASE_URL required');const config=parse(url);
 if(config.database!=='tmr_phase1_test'||config.user!=='sc3020_tester'||!['localhost','127.0.0.1','::1'].includes(config.host))throw Error('Wrong test target');
 const pool=new Pool(config);let server;
 try{const i=(await pool.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];assert.equal(i.db,'tmr_phase1_test');assert.equal(i.role,'sc3020_tester');assert.ok(['127.0.0.1','::1'].includes(i.host));
 const u=(await pool.query("SELECT id FROM users WHERE username='phase2_fixture_control_a'")).rows[0];assert.ok(u);let admin=false;
 const app=express();app.use(createSleepResearchRouter({db:{getClient:()=>pool.connect()},verifyPrincipal:async()=>({userId:u.id,isAdmin:admin})}));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 const url=`http://127.0.0.1:${server.address().port}/participants/${u.id}/export`;let r=await fetch(url);assert.equal(r.status,403);admin=true;r=await fetch(url);assert.equal(r.status,200);const b=await r.json();assert.equal(b.participant.id,u.id);assert.ok(Array.isArray(b.assignedVideos));assert.equal(b.assignedVideos.length,5);assert.ok(Array.isArray(b.sessions));assert.ok(Array.isArray(b.events));assert.ok(Array.isArray(b.quizAttempts));assert.ok(b.sessions.every(s=>s.participant_id===u.id));
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end()}
});
