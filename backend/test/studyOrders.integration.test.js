// Writes only to explicit Phase 2 fixture users in local tmr_phase1_test.
// Apply the test migration and fixture SQL first; cleanup requires admin SQL.
const test = require("node:test");
const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { parse } = require("pg-connection-string");
const { createOrGetStudyOrder } = require("../db/studyOrders");

test("CONTROL and STANDARD_TMR order persistence on separate connections", async () => {
  const url = process.env.PHASE2_TEST_DATABASE_URL;
  if (!url) throw Error("PHASE2_TEST_DATABASE_URL is required");
  const cfg = parse(url);
  if (cfg.database !== "tmr_phase1_test" || cfg.user !== "sc3020_tester" ||
      !["localhost","127.0.0.1","::1"].includes(cfg.host)) throw Error("Refusing unexpected test target");
  const pool = new Pool({ ...cfg, max: 8 });
  const db = { getClient: () => pool.connect() };
  try {
    const identity = (await pool.query("SELECT current_database() db,current_user role,host(inet_server_addr()) address")).rows[0];
    assert.equal(identity.db,"tmr_phase1_test");
    assert.equal(identity.role,"sc3020_tester");
    assert.ok(["127.0.0.1","::1"].includes(identity.address));
    const names = ["phase2_fixture_control_a","phase2_fixture_control_b","phase2_fixture_standard",
      "phase2_fixture_adaptive","phase2_fixture_incomplete","phase2_fixture_legacy"];
    const rows = (await pool.query("SELECT id,username,study_group,study_timezone,to_char(study_start_date,'YYYY-MM-DD') start_date FROM users WHERE username=ANY($1::text[])",[names])).rows;
    assert.equal(rows.length,6,"run guarded fixture setup first");
    const byName = name => rows.find(r=>r.username==="phase2_fixture_"+name);
    for (const row of rows) {
      assert.equal(row.study_timezone,"UTC");
      assert.equal(row.start_date,"2026-01-01");
    }
    const existing = await pool.query("SELECT count(*)::int n FROM study_orders WHERE user_id=ANY($1::int[])",[rows.map(r=>r.id)]);
    assert.equal(existing.rows[0].n,0,"clean fixture orders before rerunning");
    const request = (name,day,kind) => ({userId:byName(name).id,studyDay:day,kind,now:new Date(Date.UTC(2026,0,day,12))});
    async function contention(req) {
      const results = await Promise.all(Array.from({length:4},()=>createOrGetStudyOrder(req,db)));
      assert.equal(new Set(results.map(x=>x.orderId)).size,1);
      assert.equal(results.filter(x=>x.created).length,1);
      assert.ok(results.every(x=>JSON.stringify(x.lectureIds)===JSON.stringify(results[0].lectureIds)));
      assert.equal(new Set(results[0].lectureIds).size,5);
      const repeat = await createOrGetStudyOrder(req,db);
      assert.equal(repeat.created,false);
      assert.deepEqual(repeat.lectureIds,results[0].lectureIds);
      const historical = await createOrGetStudyOrder({...req,now:"2026-01-12T12:00:00Z"},db);
      assert.deepEqual(historical.lectureIds,results[0].lectureIds);
      return results[0];
    }
    const control = await contention(request("control_a",8,"daily_quizzes"));
    const standard = await contention(request("standard",7,"night_cues"));
    assert.notEqual(control.orderId,standard.orderId);
    const [otherUser,otherDay] = await Promise.all([
      createOrGetStudyOrder(request("control_b",8,"daily_quizzes"),db),
      createOrGetStudyOrder(request("control_a",9,"daily_quizzes"),db)
    ]);
    assert.notEqual(otherUser.orderId,control.orderId);
    assert.notEqual(otherDay.orderId,control.orderId);
    for (const req of [request("adaptive",7,"night_cues"),request("legacy",7,"night_cues"),
      request("control_a",7,"daily_quizzes"),request("standard",12,"night_cues")]) {
      await assert.rejects(createOrGetStudyOrder(req,db), e=>e.code==="order_not_supported");
    }
    await assert.rejects(createOrGetStudyOrder(request("incomplete",8,"daily_quizzes"),db), e=>e.code==="invalid_lecture_mapping");
    for (const [name,day,kind] of [["control_b",10,"daily_quizzes"],["standard",8,"night_cues"]]) {
      const badDb = { async getClient() {
        const c=await pool.connect();
        return { release:()=>c.release(), async query(sql,params) {
          if (sql.includes("FROM participant_study_lectures")) {
            const result=await c.query(sql,params);
            if (kind==="daily_quizzes") result.rows[0].quizReady=false;
            else result.rows[0].cueId="unknown";
            return result;
          }
          return c.query(sql,params);
        }};
      }};
      await assert.rejects(createOrGetStudyOrder(request(name,day,kind),badDb),
        e=>e.code===(kind==="daily_quizzes" ? "invalid_quiz_metadata" : "invalid_cue_metadata"));
      const failed = await pool.query("SELECT count(*)::int n FROM study_orders WHERE user_id=$1 AND study_day=$2 AND order_kind=$3",[byName(name).id,day,kind]);
      assert.equal(failed.rows[0].n,0);
    }
    for (const [name,day,kind] of [["control_b",10,"daily_quizzes"],["standard",8,"night_cues"]]) {
      let inserts=0;
      const faultDb = { async getClient() {
        const c=await pool.connect();
        return { release:()=>c.release(), query(sql,params) {
          if (sql.startsWith("INSERT INTO study_order_items") && ++inserts===3) throw Error("injected failure");
          return c.query(sql,params);
        }};
      }};
      await assert.rejects(createOrGetStudyOrder(request(name,day,kind),faultDb),/injected failure/);
      const failed = await pool.query("SELECT count(*)::int n FROM study_orders WHERE user_id=$1 AND study_day=$2 AND order_kind=$3",[byName(name).id,day,kind]);
      assert.equal(failed.rows[0].n,0);
    }
    for (const [name,day,kind,saved] of [["control_a",8,"daily_quizzes",control],["standard",7,"night_cues",standard]]) {
      const id=byName(name).id;
      try {
        await pool.query("UPDATE users SET study_timezone='Asia/Singapore' WHERE id=$1",[id]);
        await assert.rejects(createOrGetStudyOrder(request(name,day,kind),db), e=>e.code==="configuration_conflict");
      } finally { await pool.query("UPDATE users SET study_timezone='UTC' WHERE id=$1",[id]); }
      assert.deepEqual((await createOrGetStudyOrder(request(name,day,kind),db)).lectureIds,saved.lectureIds);
    }
  } finally { await pool.end(); }
});