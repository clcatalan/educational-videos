const test = require("node:test");
const assert = require("node:assert/strict");
const { shuffle, validateEligibility, makeSnapshot, createOrGetStudyOrder, schedulerOrderInput } = require("../db/studyOrders");
const { dailyStudyPlan } = require("../services/dailyStudyPlan");

const lectures = [1,2,3,4,5].map((id,i) => ({ position:i+1, lectureId:id, quizId:id+100, quizReady:true, cueId:["forest","piano","lofi","ocean","ambient"][i] }));
const base = { startDate:"2026-01-01", timezone:"UTC", group:"CONTROL", day:8, localDate:"2026-01-08", kind:"daily_quizzes", lectures };
const night = { ...base, group:"STANDARD_TMR", day:7, localDate:"2026-01-07", kind:"night_cues" };
const opts = { assetExists: () => true };
const code = (fn, expected) => assert.throws(fn, e => e.code === expected);

test("Fisher-Yates enumerates every three-item permutation with equal path counts", () => {
  const seen = new Set();
  for (let a=0;a<3;a++) for (let b=0;b<2;b++) {
    const draws = [a,b];
    seen.add(shuffle([1,2,3], () => draws.shift()).join(","));
  }
  assert.equal(seen.size,6);
  assert.throws(() => shuffle([1,2], () => 2), RangeError);
  const source = [1,2,3,4,5];
  assert.deepEqual([...shuffle(source)].sort(), source);
});
test("only supported group, day, kind combinations are accepted", () => {
  for (let d=7;d<=11;d++) validateEligibility("STANDARD_TMR",d,"night_cues");
  for (let d=8;d<=12;d++) validateEligibility("CONTROL",d,"daily_quizzes");
  for (const args of [["ADAPTIVE_TMR",7,"night_cues"],["TMR",7,"night_cues"],["CONTROL",7,"daily_quizzes"],["STANDARD_TMR",12,"night_cues"],["CONTROL",8,"night_cues"]])
    code(() => validateEligibility(...args),"order_not_supported");
  code(() => validateEligibility("CONTROL",8,"other"),"invalid_order_kind");
  code(() => validateEligibility("CONTROL",8.5,"daily_quizzes"),"invalid_study_day");
});
test("snapshot validates mappings and executable quiz and music metadata", () => {
  assert.equal(makeSnapshot(base).mapping.length,5);
  assert.equal(makeSnapshot(night,opts).mapping.length,5);
  code(() => makeSnapshot({...base,lectures:lectures.slice(0,4)}),"invalid_lecture_mapping");
  code(() => makeSnapshot({...base,lectures:lectures.map((l,i) => i===1 ? {...l,lectureId:1} : l)}),"invalid_lecture_mapping");
  code(() => makeSnapshot({...base,lectures:lectures.map((l,i) => i===1 ? {...l,quizId:null} : l)}),"invalid_quiz_metadata");
  code(() => makeSnapshot({...base,lectures:lectures.map((l,i) => i===1 ? {...l,quizReady:false} : l)}),"invalid_quiz_metadata");
  code(() => makeSnapshot({...night,lectures:lectures.map((l,i) => i===1 ? {...l,cueId:"unknown"} : l)},opts),"invalid_cue_metadata");
  code(() => makeSnapshot(night,{assetExists:()=>false}),"invalid_cue_metadata");
  code(() => makeSnapshot({...night,lectures:lectures.map((l,i) => i===1 ? {...l,cueId:"forest"} : l)},opts),"duplicate_cues");
});
test("order results fit the scheduler input contract", () => {
  const lectureIds = [5,4,3,2,1];
  const order = schedulerOrderInput({kind:"daily_quizzes", lectureIds});
  const p = dailyStudyPlan({ ...base, now:"2026-01-08T12:00:00Z", ...order });
  assert.deepEqual(p.dailyQuizzes.items.map(v=>v.lectureId),lectureIds);
  assert.deepEqual(schedulerOrderInput({kind:"night_cues",lectureIds}),{cueOrder:lectureIds});
});
test("repository rolls back on partial insert failure", async () => {
  const calls = [];
  const client = { release(){calls.push("RELEASE")}, async query(sql) {
    calls.push(sql);
    if (sql.startsWith("SELECT study_group")) return {rows:[{study_group:"CONTROL",study_timezone:"UTC",start_date:"2026-01-01"}]};
    if (sql.startsWith("SELECT id, configuration")) return {rows:[]};
    if (sql.includes("FROM participant_study_lectures")) return {rows:lectures};
    if (sql.includes("INSERT INTO study_orders")) return {rows:[{id:"1"}]};
    if (sql.startsWith("INSERT INTO study_order_items")) throw Error("injected failure");
    return {rows:[]};
  }};
  await assert.rejects(createOrGetStudyOrder({userId:1,studyDay:8,kind:"daily_quizzes",now:"2026-01-08T12:00:00Z"},{getClient:async()=>client}));
  assert.ok(calls.includes("ROLLBACK"));
  assert.ok(!calls.includes("COMMIT"));
  assert.equal(calls.at(-1),"RELEASE");
});
test("existing order is reused and changed configuration is reported", async () => {
  const snapshot = makeSnapshot(base);
  let mappings = lectures;
  const calls = [];
  const client = { release(){}, async query(sql) {
    calls.push(sql);
    if (sql.startsWith("SELECT study_group")) return {rows:[{study_group:"CONTROL",study_timezone:"UTC",start_date:"2026-01-01"}]};
    if (sql.startsWith("SELECT id, configuration")) return {rows:[{id:"42",configuration_snapshot:snapshot,study_group:snapshot.group,protocol_version:snapshot.protocolVersion,local_date:snapshot.localDate}]};
    if (sql.includes("FROM participant_study_lectures")) return {rows:mappings};
    if (sql.startsWith("SELECT position")) return {rows:[...lectures].reverse().map((l,i)=>({position:i+1,lectureId:l.lectureId,quizId:l.quizId,cueId:null}))};
    return {rows:[]};
  }};
  const args = {userId:1,studyDay:8,kind:"daily_quizzes",now:"2026-01-08T12:00:00Z"};
  const db = {getClient:async()=>client};
  const result = await createOrGetStudyOrder(args,db);
  assert.equal(result.created,false);
  assert.equal((await createOrGetStudyOrder({...args, now:"2026-01-11T12:00:00Z"},db)).created,false);
  assert.deepEqual(result.lectureIds,[5,4,3,2,1]);
  assert.equal(calls.some(q=>q.includes("INSERT INTO study_orders")),false);
  mappings = lectures.map((l,i)=>i===0 ? {...l,quizId:999} : l);
  await assert.rejects(createOrGetStudyOrder(args,db), e=>e.code==="configuration_conflict");
});
test("serialization and targeted uniqueness conflicts retry in fresh transactions", async () => {
  for (const err of [{code:"40001"}, {code:"23505",constraint:"study_orders_user_id_study_day_order_kind_key"}]) {
    let connections = 0;
    const snapshot = makeSnapshot(base);
    const db = { async getClient() {
      const n = ++connections;
      return { release(){}, async query(sql) {
        if (sql.startsWith("SELECT study_group") && n === 1) throw err;
        if (sql.startsWith("SELECT study_group")) return {rows:[{study_group:"CONTROL",study_timezone:"UTC",start_date:"2026-01-01"}]};
        if (sql.startsWith("SELECT id, configuration")) return {rows:[{id:"42",configuration_snapshot:snapshot,study_group:snapshot.group,protocol_version:snapshot.protocolVersion,local_date:snapshot.localDate}]};
        if (sql.includes("FROM participant_study_lectures")) return {rows:lectures};
        if (sql.startsWith("SELECT position")) return {rows:lectures.map((l,i)=>({position:i+1,lectureId:l.lectureId,quizId:l.quizId,cueId:null}))};
        return {rows:[]};
      }};
    }};
    const result = await createOrGetStudyOrder({userId:1,studyDay:8,kind:"daily_quizzes",now:"2026-01-08T12:00:00Z"},db);
    assert.equal(result.created,false);
    assert.equal(connections,2);
  }
});

test("serialization retries are bounded and unrelated uniqueness errors are not retried", async () => {
  for (const [failure, expected] of [[{code:"40001"},4],[{code:"23505",constraint:"other"},1]]) {
    let connections=0;
    const db={async getClient(){connections++;return {release(){}, async query(sql) {
      if (sql.startsWith("SELECT study_group")) throw failure;
      return {rows:[]};
    }}}};
    await assert.rejects(createOrGetStudyOrder({userId:1,studyDay:8,kind:"daily_quizzes",now:"2026-01-08T12:00:00Z"},db),e=>e===failure);
    assert.equal(connections,expected);
  }
});