// Explicitly targeted disposable local test database. This test commits orders
// for guarded Phase 2 fixture participants; run fixture setup and cleanup separately.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { Pool } = require("pg");
const { parse } = require("pg-connection-string");
const { createStudyPlanRouter } = require("../routes/studyPlan");

test("guarded PostgreSQL API integration", async () => {
  const url=process.env.PHASE2_TEST_DATABASE_URL;
  if (!url) throw Error("PHASE2_TEST_DATABASE_URL is required");
  const config=parse(url);
  if(config.database!=="tmr_phase1_test" || config.user!=="sc3020_tester" ||
    !["localhost","127.0.0.1","::1"].includes(config.host)) throw Error("Refusing unexpected test target");
  const pool=new Pool({...config,max:8});
  let server;
  try {
    const identity=(await pool.query("SELECT current_database() db,current_user role,host(inet_server_addr()) address,host(inet_client_addr()) client")).rows[0];
    assert.equal(identity.db,"tmr_phase1_test"); assert.equal(identity.role,"sc3020_tester");
    assert.ok(["127.0.0.1","::1"].includes(identity.address));
    assert.ok(["127.0.0.1","::1"].includes(identity.client));
    const participants=(await pool.query("SELECT id,username FROM users WHERE username IN ('phase2_fixture_control_a','phase2_fixture_standard')")).rows;
    assert.equal(participants.length,2,"run test fixture setup");
    const id=name=>participants.find(p=>p.username==="phase2_fixture_"+name).id;
    const initial=(await pool.query("SELECT count(*)::int n FROM study_orders WHERE (user_id=$1 AND study_day=10 AND order_kind='daily_quizzes') OR (user_id=$2 AND study_day=8 AND order_kind='night_cues')",[id('control_a'),id('standard')])).rows[0].n;
    assert.equal(initial,0,"use clean fixtures");
    let instant=new Date("2026-01-10T12:00:00Z");
    const app=express();app.use(express.json());
    app.use("/api/users",createStudyPlanRouter({db:{getClient:()=>pool.connect()},
      verifyPrincipal:async()=>({userId:id("control_a"),isAdmin:true}),clock:()=>instant}));
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s))});
    const base=`http://127.0.0.1:${server.address().port}/api/users`;
    const call=async(user,method,path,body)=>{const r=await fetch(`${base}/${id(user)}/${path}`,{method,
      headers:{"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}};
    for(let i=0;i<2;i++){
      const r=await call("control_a","GET","study-plan");
      assert.equal(r.status,200);assert.equal(r.body.dailyQuizzes.status,"persisted_order_required");
      assert.ok(!JSON.stringify(r.body).includes("is_correct"));
    }
    assert.equal((await pool.query("SELECT count(*)::int n FROM study_orders WHERE user_id=$1 AND study_day=10 AND order_kind='daily_quizzes'",[id('control_a')])).rows[0].n,0);
    const control=await Promise.all(Array.from({length:3},()=>call("control_a","POST","study-orders",{kind:"daily_quizzes"})));
    assert.deepEqual(control.map(r=>r.status).sort(),[200,200,201]);
    const ordered=await call("control_a","GET","study-plan");
    assert.equal(ordered.body.dailyQuizzes.status,"ready");assert.equal(ordered.body.dailyQuizzes.items.length,5);
    instant=new Date("2026-01-08T12:00:00Z");
    assert.equal((await call("standard","GET","study-plan")).body.nightAudio.status,"persisted_order_required");
    const night=await call("standard","POST","study-orders",{kind:"night_cues"});
    assert.equal(night.status,201);
    const after=await call("standard","GET","study-plan");
    assert.equal(after.body.nightAudio.status,"ready");assert.equal(after.body.nightAudio.cues.length,5);
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    await pool.end();
  }
});
