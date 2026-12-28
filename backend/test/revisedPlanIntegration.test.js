const test=require('node:test');const assert=require('node:assert/strict');
const {dailyStudyPlan}=require('../services/dailyStudyPlan');
const lectures=[1,2,3,4,5].map(position=>({position,lectureId:position,quizId:position+10,cueId:`cue${position}`}));
for(const group of ['CONTROL','STANDARD_TMR','ADAPTIVE_TMR']) for(let day=1;day<=12;day++) test(`v2 ${group} day ${day}`,()=>{
 const p=dailyStudyPlan({startDate:'2026-01-01',timezone:'UTC',group,lectures,now:new Date(Date.UTC(2026,0,day,12)),protocolVersion:'ureca-12-day-v2'});
 assert.equal(p.study.protocolVersion,'ureca-12-day-v2');
 assert.equal(p.video.item?.position??null,day<=5?day:null);
 assert.equal(p.preSleepQuizzes.items?.[0]?.position??null,day<=5?day:null);
 assert.equal(p.postSleepQuizzes.items?.[0]?.position??null,day>=2&&day<=6?day-1:null);
 assert.equal(p.dailyQuizzes.items?.[0]?.position??null,day>=8?day-7:null);
 assert.equal(p.nightAudio.required,day<=11);
 if(day<=11) assert.equal(p.nightAudio.status,'persisted_plan_required');
});
test('unknown versions fail closed and legacy stays unchanged',()=>{
 const args={startDate:'2026-01-01',timezone:'UTC',group:'CONTROL',lectures,now:'2026-01-06T12:00:00Z'};
 assert.equal(dailyStudyPlan(args).nightAudio.required,false);
 assert.throws(()=>dailyStudyPlan({...args,protocolVersion:'unknown'}),RangeError);
});
test('v2 missing configuration does not produce executable activities',()=>{
 const p=dailyStudyPlan({startDate:'2026-01-01',timezone:'UTC',group:'STANDARD_TMR',lectures:lectures.slice(0,4),now:'2026-01-01T12:00:00Z',protocolVersion:'ureca-12-day-v2'});
 assert.equal(p.configuration.status,'incomplete');assert.equal(p.video.item,null);assert.equal(p.preSleepQuizzes.items,null);assert.equal(p.nightAudio.status,'pending_configuration');
});
test('participant record protocol selects the revised plan without reading legacy orders',async()=>{
 const {readStudyPlan}=require('../db/studyPlans');const sql=[];
 const db={getClient:async()=>({release(){},async query(q){sql.push(q);if(q.includes('FROM users WHERE'))return {rows:[{study_group:'CONTROL',study_timezone:'UTC',start_date:'2026-01-01',protocol_version:'ureca-12-day-v2'}]};if(q.includes('FROM participant_study_lectures'))return {rows:lectures.map(l=>({...l,quizReady:true}))};return {rows:[]}}})};
 const p=await readStudyPlan(7,new Date('2026-01-08T12:00:00Z'),db,{assetExists:()=>true});
 assert.equal(p.study.protocolVersion,'ureca-12-day-v2');assert.equal(p.dailyQuizzes.items[0].position,1);assert.equal(p.nightAudio.status,'persisted_plan_required');assert.ok(!sql.some(q=>q.includes('FROM study_orders')));
});
test('v2 requests cannot create legacy orders', async()=>{
 const express=require('express');const {createStudyPlanRouter}=require('../routes/studyPlan');let writes=0;
 const app=express();app.use(express.json());app.use(createStudyPlanRouter({db:{getClient(){}},verifyPrincipal:async()=>({userId:7}),readPlan:async()=>({study:{status:'active',studyDay:3,protocolVersion:'ureca-12-day-v2',group:'CONTROL'},configuration:{status:'ready'}}),createOrder:async()=>{writes++;return {}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try {const r=await fetch(`http://127.0.0.1:${server.address().port}/7/study-orders`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'night_cues'})});assert.equal(r.status,409);assert.equal(writes,0);}finally{await new Promise(resolve=>server.close(resolve))}
});

test('authenticated revised baseline order persists while playback remains disabled',async()=>{
 const express=require('express');const {createStudyPlanRouter}=require('../routes/studyPlan');let received;
 const plan={study:{status:'active',studyDay:3,protocolVersion:'ureca-12-day-v2',group:'STANDARD_TMR'},configuration:{status:'ready'},nightAudio:{required:true,status:'persisted_plan_required'}};
 const app=express();app.use(express.json());app.use(createStudyPlanRouter({db:{getClient(){}},verifyPrincipal:async()=>({userId:7}),readPlan:async()=>plan,createRevisedOrder:async(args)=>{received=args;return {created:true,orderId:2,lectureIds:[3,1,2]}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const r=await fetch(`http://127.0.0.1:${server.address().port}/7/study-orders`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'night_cues'})});assert.equal(r.status,201);const body=await r.json();assert.equal(body.playbackAuthorized,false);assert.equal(received.userId,7);assert.equal(received.studyDay,3)}finally{await new Promise(resolve=>server.close(resolve))}
});