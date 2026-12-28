const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { readStudyPlan } = require("../db/studyPlans");
const { makeSnapshot } = require("../db/studyOrders");
const { createStudyPlanRouter } = require("../routes/studyPlan");

const cues = ["forest","piano","lofi","ocean","ambient"];
const lectures = cues.map((cueId,i) => ({position:i+1,lectureId:i+11,quizId:i+101,quizReady:true,cueId}));
const options = {assetExists:()=>true};
const nowFor = day => new Date(Date.UTC(2026,0,day,12));
function mockDb({group="CONTROL", rows=lectures, start="2026-01-01", timezone="UTC", orders=[], items=[], missing=false}={}) {
  const queries=[];
  const client={ async query(sql) {
    queries.push(sql);
    if (sql.startsWith("SELECT study_group")) return {rows:missing?[]:[{study_group:group,study_timezone:timezone,start_date:start}]};
    if (sql.includes("FROM participant_study_lectures")) return {rows};
    if (sql.includes("FROM study_orders")) return {rows:orders};
    if (sql.includes("FROM study_order_items")) return {rows:items};
    return {rows:[]};
  }, release(){} };
  return { db:{getClient:async()=>client},queries };
}
function saved(group,day,kind, rows=lectures) {
  const localDate=`2026-01-${String(day).padStart(2,"0")}`;
  const snap=makeSnapshot({startDate:"2026-01-01",timezone:"UTC",group,day,localDate,kind,lectures:rows},options);
  return { order: {id:"1",study_day:day,order_kind:kind,study_group:group,protocol_version:snap.protocolVersion,local_date:localDate,configuration_snapshot:snap},
    items: [...rows].reverse().map((l,i)=>({position:i+1,lectureId:l.lectureId,quizId:kind==="daily_quizzes"?l.quizId:null,cueId:kind==="night_cues"?l.cueId:null})) };
}
for (const group of ["CONTROL","STANDARD_TMR","ADAPTIVE_TMR"]) for (let day=1;day<=12;day++) {
  test(`read-only composition ${group} day ${day}`,async()=>{
    const {db,queries}=mockDb({group});
    const plan=await readStudyPlan(1,nowFor(day),db,options);
    assert.equal(plan.study.studyDay,day);
    assert.equal(plan.video.required,day<=5);
    assert.equal(plan.dailyQuizzes.required,day>=8);
    assert.equal(plan.nightAudio.required,day<=5 || day>=7&&day<=11);
    assert.ok(queries[0].includes("REPEATABLE READ READ ONLY"));
    assert.ok(queries.every(q=>!/^\s*(INSERT|UPDATE|DELETE)/i.test(q)));
    assert.ok(!JSON.stringify(plan).includes("is_correct"));
  });
}
test("order retrieval validates saved snapshots and corrupt item rows",async()=>{
  const data=saved("CONTROL",8,"daily_quizzes");
  let x=mockDb({orders:[data.order],items:data.items});
  let p=await readStudyPlan(1,nowFor(8),x.db,options);
  assert.equal(p.dailyQuizzes.status,"ready");
  assert.deepEqual(p.dailyQuizzes.items.map(i=>i.lectureId),[15,14,13,12,11]);
  x=mockDb({orders:[{...data.order,local_date:"2026-01-09"}],items:data.items});
  p=await readStudyPlan(1,nowFor(8),x.db,options);
  assert.ok(p.configuration.issues.includes("order_configuration_conflict"));
  assert.equal(p.dailyQuizzes.items,null);
  x=mockDb({orders:[data.order],items:data.items.slice(0,4)});
  p=await readStudyPlan(1,nowFor(8),x.db,options);
  assert.ok(p.configuration.issues.includes("order_corrupt"));
  assert.equal(p.nightAudio.status,"pending_configuration");
});
test("missing participant, metadata, assets and legacy group fail safely",async()=>{
  assert.equal(await readStudyPlan(1,nowFor(1),mockDb({missing:true}).db,options),null);
  for (const args of [{rows:lectures.slice(1)},{rows:lectures.map((l,i)=>i?l:{...l,quizReady:false})},
    {group:"STANDARD_TMR",rows:lectures.map((l,i)=>i?l:{...l,cueId:"missing"})},{group:"TMR"},{start:null},{timezone:"bad/zone"}]) {
    const p=await readStudyPlan(1,nowFor(1),mockDb(args).db,options);
    assert.equal(p.configuration.status,"incomplete");
    assert.notEqual(p.nightAudio.status,"ready");
  }
  const p=await readStudyPlan(1,nowFor(1),mockDb({group:"STANDARD_TMR"}).db,{assetExists:()=>false});
  assert.ok(p.configuration.issues.includes("cue_metadata_missing"));
});
test("read-only query rolls back on failure",async()=>{
  let rolled=false,released=false;
  const db={getClient:async()=>({query:async q=>{if(q==="ROLLBACK"){rolled=true;return} if(q.includes("FROM users")) throw Error("secret");},release(){released=true}})};
  await assert.rejects(readStudyPlan(1,nowFor(1),db));
  assert.equal(rolled,true); assert.equal(released,true);
});

async function withServer(principal, callbacks, run) {
  let clockCalls=0;
  const app=express(); app.use(express.json());
  app.use("/api/users",createStudyPlanRouter({
    db:{getClient(){}},verifyPrincipal:async()=>principal,clock:()=>{clockCalls++;return nowFor(8)},
    readPlan:callbacks.readPlan,createOrder:callbacks.createOrder
  }));
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s))});
  try {
    const base=`http://127.0.0.1:${server.address().port}/api/users`;
    const call=async(method,p,body,headers={})=>{const r=await fetch(base+p,{method,headers:{"content-type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}); return {status:r.status,body:await r.json(),cache:r.headers.get("cache-control")}};
    await run(call,()=>clockCalls);
  } finally { await new Promise(resolve=>server.close(resolve)); }
}
const ready={study:{status:"active",studyDay:8},configuration:{status:"ready",issues:[]}};
test("router requires verified identity and ownership and is not mounted by default",async()=>{
  assert.throws(()=>createStudyPlanRouter({db:{getClient(){}}}),TypeError);
  const fs=require("node:fs"); assert.ok(fs.readFileSync(require.resolve("../server"),"utf8").includes("verifyPrincipal:security.verifyPrincipal"));
  const cb={readPlan:async()=>ready,createOrder:async()=>({created:true})};
  await withServer(null,cb,async call=>assert.equal((await call("GET","/7/study-plan",undefined,{"x-user-id":"7"})).status,401));
  await withServer({userId:8,isAdmin:false},cb,async call=>assert.equal((await call("GET","/7/study-plan")).status,403));
  await withServer({userId:8,isAdmin:true},cb,async call=>assert.equal((await call("GET","/7/study-plan")).status,200));
});
test("GET never creates orders; POST validates shape and is idempotent",async()=>{
  let reads=0,writes=0;
  const cb={readPlan:async()=>{reads++;return ready},createOrder:async()=>({created:++writes===1,lectureIds:[1,2,3,4,5]})};
  await withServer({userId:7},cb,async(call,clocks)=>{
    for(let i=0;i<2;i++){const r=await call("GET","/7/study-plan");assert.equal(r.status,200);assert.equal(r.cache,"no-store");}
    assert.equal(writes,0);
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes",studyDay:8})).status,400);
    assert.equal((await call("POST","/7/study-orders",{kind:"adaptive"})).status,400);
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes"})).status,201);
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes"})).status,200);
    assert.equal(clocks(),4); assert.equal(reads,4); assert.equal(writes,2);
  });
});
test("route hides internal errors and reports unsupported or conflicting orders",async()=>{
  await withServer({userId:7},{readPlan:async()=>{throw Error("secret")},createOrder:async()=>{}},async call=>{
    const r=await call("GET","/7/study-plan");assert.equal(r.status,500);assert.ok(!JSON.stringify(r.body).includes("secret"));
  });
  for(const code of ["order_not_supported","configuration_conflict","study_day_mismatch"]){
    await withServer({userId:7},{readPlan:async()=>ready,createOrder:async()=>{throw Object.assign(Error("secret"),{code})}},async call=>{
      const r=await call("POST","/7/study-orders",{kind:"night_cues"});assert.equal(r.status,409);assert.equal(r.body.code,code);
    });
  }
});
test("duplicate five-cue assets fail closed before an order exists",async()=>{
  const duplicate=lectures.map((l,i)=>i===1?{...l,cueId:"forest"}:l);
  const p=await readStudyPlan(1,nowFor(7),mockDb({group:"STANDARD_TMR",rows:duplicate}).db,options);
  assert.ok(p.configuration.issues.includes("duplicate_cues"));
  assert.equal(p.nightAudio.status,"pending_configuration");
  assert.equal(p.nightAudio.cues,null);
});
test("composition uses the participant timezone at date boundaries",async()=>{
  for (const [timezone,now,date,day] of [
    ["Asia/Singapore","2025-12-31T15:59:59Z","2025-12-31",0],
    ["Asia/Singapore","2025-12-31T16:00:00Z","2026-01-01",1],
    ["UTC","2025-12-31T23:59:59Z","2025-12-31",0],
    ["UTC","2026-01-01T00:00:00Z","2026-01-01",1],
    ["America/New_York","2026-03-09T03:59:59Z","2026-03-08",1],
    ["America/New_York","2026-03-09T04:00:00Z","2026-03-09",2]
  ]) {
    const start=timezone==="America/New_York"?"2026-03-08":"2026-01-01";
    const p=await readStudyPlan(1,now,mockDb({timezone,start}).db,options);
    assert.equal(p.study.localDate,date);assert.equal(p.study.studyDay,day);
  }
});
test("persisted STANDARD_TMR cue order is read without changes",async()=>{
  const data=saved("STANDARD_TMR",7,"night_cues");
  const x=mockDb({group:"STANDARD_TMR",orders:[data.order],items:data.items});
  const plan=await readStudyPlan(1,nowFor(7),x.db,options);
  assert.equal(plan.nightAudio.status,"ready");
  assert.deepEqual(plan.nightAudio.cues.map(i=>i.lectureId),[15,14,13,12,11]);
  assert.ok(x.queries.every(q=>!/^\s*(INSERT|UPDATE|DELETE)/i.test(q)));
});
test("POST derives day and instant server-side and rejects unready participants",async()=>{
  let received;
  await withServer({userId:7},{readPlan:async()=>ready,createOrder:async args=>{received=args;return {created:true}}},async call=>{
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes"})).status,201);
    assert.equal(received.studyDay,8);assert.equal(received.now.toISOString(),nowFor(8).toISOString());
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes",order:[1,2]})).status,400);
  });
  await withServer({userId:7},{readPlan:async()=>null,createOrder:async()=>{throw Error("unexpected")}},async call=>{
    assert.equal((await call("GET","/7/study-plan")).status,404);
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes"})).status,404);
  });
  await withServer({userId:7},{readPlan:async()=>({study:{status:"completed"},configuration:{status:"ready"}}),createOrder:async()=>{throw Error("unexpected")}},async call=>{
    assert.equal((await call("POST","/7/study-orders",{kind:"daily_quizzes"})).status,409);
  });
});
test("GET and existing-order POST accept and reject identical stored metadata",async()=>{
  const { createOrGetStudyOrder }=require("../db/studyOrders");
  for (const [group,day,kind] of [["CONTROL",8,"daily_quizzes"],["STANDARD_TMR",7,"night_cues"]]) {
    const data=saved(group,day,kind);
    for (const malformed of [false,true]) {
      const items=data.items.map((v,i)=>i!==0||!malformed?v:
        kind==="night_cues"?{...v,quizId:999}:{...v,cueId:"forest"});
      const get=mockDb({group,orders:[data.order],items});
      const plan=await readStudyPlan(1,nowFor(day),get.db,options);
      const db={getClient:async()=>({release(){},async query(sql) {
        if (sql.startsWith("SELECT study_group")) return {rows:[{study_group:group,study_timezone:"UTC",start_date:"2026-01-01"}]};
        if (sql.includes("FROM study_orders")) return {rows:[data.order]};
        if (sql.includes("FROM participant_study_lectures")) return {rows:lectures};
        if (sql.includes("FROM study_order_items")) return {rows:items};
        return {rows:[]};
      }})};
      const request={userId:1,studyDay:day,kind,now:nowFor(day)};
      if (malformed) {
        assert.ok(plan.configuration.issues.includes("order_corrupt"));
        await assert.rejects(createOrGetStudyOrder(request,db,options),e=>e.code==="corrupt_order");
      } else {
        assert.equal(plan.configuration.status,"ready");
        const result=await createOrGetStudyOrder(request,db,options);
        assert.equal(result.created,false);
        assert.deepEqual(result.lectureIds,items.map(v=>v.lectureId));
      }
    }
  }
});
test("GET and POST reject the same saved-order header conflict",async()=>{
  const { createOrGetStudyOrder }=require("../db/studyOrders");
  const data=saved("CONTROL",8,"daily_quizzes");
  const header={...data.order,local_date:"2026-01-09"};
  const plan=await readStudyPlan(1,nowFor(8),mockDb({orders:[header],items:data.items}).db,options);
  assert.ok(plan.configuration.issues.includes("order_configuration_conflict"));
  const db={getClient:async()=>({release(){},async query(sql){
    if(sql.startsWith("SELECT study_group"))return {rows:[{study_group:"CONTROL",study_timezone:"UTC",start_date:"2026-01-01"}]};
    if(sql.includes("FROM participant_study_lectures"))return {rows:lectures};
    if(sql.includes("FROM study_orders"))return {rows:[header]};
    if(sql.includes("FROM study_order_items"))return {rows:data.items};
    return {rows:[]};
  }})};
  await assert.rejects(createOrGetStudyOrder({userId:1,studyDay:8,kind:"daily_quizzes",now:nowFor(8)},db,options),
    e=>e.code==="configuration_conflict");
});
