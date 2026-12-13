// Prepared integration check; do not run against a non-disposable database.
// Requires the Phase 2 fixture users and valid orders produced by the guarded
// studyOrders.integration.test.js. Corruption is injected into query results;
// persisted rows are never updated. The POST path takes a participant row lock.
const test = require("node:test");
const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { parse } = require("pg-connection-string");
const { readStudyPlan } = require("../db/studyPlans");
const { createOrGetStudyOrder } = require("../db/studyOrders");
test("GET and existing-order POST share validation against PostgreSQL rows",async()=>{
  const url=process.env.PHASE2_TEST_DATABASE_URL;
  if (!url) throw Error("PHASE2_TEST_DATABASE_URL required");
  const cfg=parse(url);
  if(cfg.database!=="tmr_phase1_test"||cfg.user!=="sc3020_tester"||
     !["localhost","127.0.0.1","::1"].includes(cfg.host)) throw Error("Wrong test target");
  const pool=new Pool({...cfg,max:4});
  try {
    const identity=(await pool.query("SELECT current_database() db,current_user role,host(inet_server_addr()) server,host(inet_client_addr()) client")).rows[0];
    assert.equal(identity.db,"tmr_phase1_test");assert.equal(identity.role,"sc3020_tester");
    assert.ok(["127.0.0.1","::1"].includes(identity.server));
    assert.ok(["127.0.0.1","::1"].includes(identity.client));
    const users=(await pool.query("SELECT id,username FROM users WHERE username IN ('phase2_fixture_control_a','phase2_fixture_standard')")).rows;
    assert.equal(users.length,2,"run guarded fixture setup and order integration test first");
    for(const [name,day,kind] of [["phase2_fixture_control_a",8,"daily_quizzes"],["phase2_fixture_standard",7,"night_cues"]]){
      const userId=users.find(u=>u.username===name).id;
      const now=new Date(Date.UTC(2026,0,day,12));
      const request={userId,studyDay:day,kind,now};
      const normal={getClient:()=>pool.connect()};
      const plan=await readStudyPlan(userId,now,normal);
      const order=await createOrGetStudyOrder(request,normal);
      assert.equal(order.created,false);
      assert.equal(kind==="daily_quizzes"?plan.dailyQuizzes.status:plan.nightAudio.status,"ready");
      const corrupt={async getClient(){
        const c=await pool.connect();
        return {release:()=>c.release(),async query(sql,params){
          const result=await c.query(sql,params);
          if(sql.includes("FROM study_order_items") && result.rows.length){
            result.rows[0]=kind==="daily_quizzes"?{...result.rows[0],cueId:"forest"}:{...result.rows[0],quizId:999};
          }
          return result;
        }};
      }};
      const bad=await readStudyPlan(userId,now,corrupt);
      assert.ok(bad.configuration.issues.includes("order_corrupt"));
      await assert.rejects(createOrGetStudyOrder(request,corrupt),e=>e.code==="corrupt_order");
      assert.deepEqual((await createOrGetStudyOrder(request,normal)).lectureIds,order.lectureIds);
    }
  } finally {await pool.end();}
});