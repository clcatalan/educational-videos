const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {createSleepResearchRouter,validEvent}=require('../routes/sleepResearch');
const session='abcdefab-1234-4234-9234-abcdefabcdef', id='abcdefab-1234-4234-9234-abcdefabcdea';
const event={id,kind:'stage',observedAt:'2026-01-01T12:00:00Z',payload:{stage:'deep',source:'sdk',sequence:'1'}};
function database(owner=7) {
 const events=new Map(), calls=[];
 const client={release(){},async query(sql,args=[]) {
  calls.push(sql);
  if(sql.startsWith('SELECT participant_id')) return {rows:owner===null?[]:[{participant_id:owner}]};
  if(sql.startsWith('INSERT INTO sleep_events')) {if(events.has(args[1]))return {rowCount:0,rows:[]}; events.set(args[1],{kind:args[2],time:args[3],payload:JSON.parse(args[4])}); return {rowCount:1,rows:[{}]};}
  if(sql.startsWith('SELECT event_kind=')) {const x=events.get(args[1]);return {rows:x?[{same:x.kind===args[2] && x.time===args[3] && JSON.stringify(x.payload)===JSON.stringify(JSON.parse(args[4]))}]:[]};}
  return {rows:[]};
 }};
 return {getClient:async()=>client,events,calls};
}
async function serve(principal,db,run) {
 const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>principal}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try {await run(async(path,body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}})} finally {await new Promise(resolve=>server.close(resolve))}
}
test('events require verified identity and session ownership',async()=>{
 for (const [principal,owner,status] of [[null,7,401],[{userId:8},7,404],[{userId:7},null,404]]) await serve(principal,database(owner),async call=>assert.equal((await call(`/sessions/${session}/events`,{events:[event]})).status,status));
});
test('batch retries are idempotent and conflicting IDs rejected',async()=>{
 const db=database(); await serve({userId:7},db,async call=>{
  let r=await call(`/sessions/${session}/events`,{events:[event]}); assert.equal(r.status,200);assert.equal(r.body.inserted,1);
  r=await call(`/sessions/${session}/events`,{events:[event]}); assert.equal(r.status,200);assert.equal(r.body.inserted,0);
  r=await call(`/sessions/${session}/events`,{events:[{...event,payload:{...event.payload,stage:'wake'}}]});assert.equal(r.status,409);
 }); assert.ok(db.calls.includes('COMMIT'));assert.ok(db.calls.includes('ROLLBACK'));
});
test('bad event batches are rejected before storage',async()=>{
 const db=database(); await serve({userId:7},db,async call=>{
  assert.equal((await call(`/sessions/${session}/events`,{events:[event,event]})).status,400);
  assert.equal((await call(`/sessions/${session}/events`,{events:[{...event,observedAt:'yesterday'}]})).status,400);
 }); assert.equal(db.calls.length,0);
});
test('stage, playback and volume event types validate without inventing observations',()=>{
 for(const stage of ['wake','light','deep','rem','unknown'])assert.ok(validEvent({...event,payload:{stage,source:'sdk'}}));
 assert.equal(validEvent({...event,payload:{stage:'invented',source:'sdk'}}),false);
 assert.ok(validEvent({...event,kind:'playback',payload:{eventType:'started',audioId:'white-noise',audioType:'white_noise',actualDurationMs:0}}));
 assert.ok(validEvent({...event,kind:'volume',payload:{newPlayerVolume:0.5,previousPlayerVolume:0,reason:'calibration'}}));
 assert.equal(validEvent({...event,kind:'volume',payload:{newPlayerVolume:2,reason:'manual'}}),false);
});
test('session creation fails closed without a validated stored plan',async()=>{
 const db=database();db.getClient=async()=>({release(){},async query(sql){if(sql.includes('participant_asleep_identities'))return {rows:[{study_group:'CONTROL',protocol_version:'ureca-12-day-v2',asleep_user_id:'sdk'}]};return {rows:[]}}});
 await serve({userId:7},db,async call=>assert.equal((await call('/sessions',{id:session,startedAt:event.observedAt,studyDay:1,platform:'android',plannedExposure:{},initialPlayerVolume:0.5,protocolVersion:'ureca-12-day-v2'})).status,409));
});
test('incomplete finalization checks ownership and is idempotent',async()=>{
 const state={status:'active',started_at:new Date('2026-01-01T00:00:00Z'),ended_at:null,participant_id:7};
 const db={getClient:async()=>({release(){},async query(sql,args=[]){if(sql.startsWith('SELECT participant_id,status'))return {rows:[{...state}]};if(sql.startsWith('UPDATE sleep_sessions')){state.status='incomplete';state.ended_at=new Date(args[1]);}return {rows:[]}}})};
 await serve({userId:7},db,async call=>{
  let r=await call(`/sessions/${session}/finalize`,{status:'incomplete',endedAt:'2026-01-01T01:00:00Z'});assert.equal(r.status,200);assert.equal(r.body.finalized,true);
  r=await call(`/sessions/${session}/finalize`,{status:'incomplete',endedAt:'2026-01-01T01:00:00Z'});assert.equal(r.status,200);assert.equal(r.body.finalized,false);
  assert.equal((await call(`/sessions/${session}/finalize`,{status:'incomplete',endedAt:'2026-01-01T02:00:00Z'})).status,409);
  assert.equal((await call(`/sessions/${session}/finalize`,{status:'completed',endedAt:'2026-01-01T01:00:00Z'})).status,400);
 });
 await serve({userId:8},db,async call=>assert.equal((await call(`/sessions/${session}/finalize`,{status:'incomplete',endedAt:'2026-01-01T01:00:00Z'})).status,404));
});
test('research export requires verified admin and returns scoped records',async()=>{
 const queries=[];const db={getClient:async()=>({release(){},async query(sql,args=[]){queries.push({sql,args});if(sql.startsWith('SELECT id,study_group'))return {rows:[{id:7,study_group:'CONTROL'}]};return {rows:[]}}})};
 async function check(principal,expected){const app=express();app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>principal}));const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});try{const r=await fetch(`http://127.0.0.1:${server.address().port}/participants/7/export`);assert.equal(r.status,expected);if(expected===200){const b=await r.json();assert.equal(b.participant.id,7);assert.deepEqual(b.events,[]);assert.deepEqual(b.assignedVideos,[])}}finally{await new Promise(resolve=>server.close(resolve))}}
 await check({userId:7,isAdmin:false},403);assert.equal(queries.length,0);await check({userId:9,isAdmin:true},200);assert.ok(queries.some(q=>q.sql.includes('REPEATABLE READ READ ONLY')));assert.ok(queries.filter(q=>q.args.length).every(q=>q.args[0]===7));
});

test('raw SDK snapshots preserve arrays without inventing epochs and require bound SDK session',async()=>{
 const raw={id,kind:'stage',observedAt:'2026-01-01T12:00:00Z',payload:{observationType:'snapshot',source:'asleep-sdk',sdkSessionId:'sdk-session',sdkStartTime:'SDK native start',stages:[0,1,2,3,99]}};
 assert.equal(validEvent(raw),true);assert.equal(validEvent({...raw,payload:{...raw.payload,stages:[1,2.5]}}),false);
 assert.equal(validEvent({...raw,payload:{...raw.payload,sdkSessionId:''}}),false);
 const db=database(); const old=db.getClient; const c=await old(); const oldQuery=c.query;
 c.query=async(sql,args)=>sql.startsWith('SELECT participant_id,asleep_session_id')?{rows:[{participant_id:7,asleep_session_id:'sdk-session'}]}:oldQuery.call(c,sql,args);
 await serve({userId:7},db,async call=>{
  assert.equal((await call(`/sessions/${session}/events`,{events:[raw]})).body.inserted,1);
  assert.equal((await call(`/sessions/${session}/events`,{events:[raw]})).body.inserted,0);
  const missing={...raw,id:'abcdefab-1234-4234-9234-abcdefabcdac',payload:{observationType:'status',source:'asleep-sdk',sdkSessionId:'sdk-session',status:'missing'}};
  const failed={...missing,id:'abcdefab-1234-4234-9234-abcdefabcdad',payload:{...missing.payload,status:'sdk_error',code:101}};
  assert.equal(validEvent(missing),true);assert.equal(validEvent(failed),true);assert.equal(validEvent({...failed,payload:{...failed.payload,status:'deep'}}),false);
  assert.equal((await call(`/sessions/${session}/events`,{events:[missing,failed]})).body.inserted,2);
  assert.equal((await call(`/sessions/${session}/events`,{events:[{...failed,id:'abcdefab-1234-4234-9234-abcdefabcdae',payload:{...failed.payload,sdkSessionId:'other'}}]})).status,409);
  assert.equal((await call(`/sessions/${session}/events`,{events:[{...raw,id:'abcdefab-1234-4234-9234-abcdefabcded',payload:{...raw.payload,sdkSessionId:'other'}}]})).status,409);
 });
 assert.deepEqual(db.events.get(id).payload.stages,[0,1,2,3,99]);
});
test('summary is owner-scoped, server-bound and immutable across retries',async()=>{
 let saved=null, owner=7;const db={getClient:async()=>({release(){},async query(sql,args=[]){
  if(sql.startsWith('SELECT participant_id,asleep_session_id'))return {rows:[{participant_id:owner,asleep_session_id:'sdk-session'}]};
  if(sql.startsWith('INSERT INTO sleep_session_summaries')){if(saved)return {rowCount:0};saved=args;return {rowCount:1}};
  if(sql.startsWith('SELECT sdk_session_id='))return {rows:[{same:JSON.stringify(saved)===JSON.stringify(args)}]};return {rows:[]};
 }})};
 const report={sdkSessionId:'sdk-session',retrievedAt:'2026-01-01T12:00:00Z',sdkVersion:'3.2.1',availableFields:{sessionId:'sdk-session',stat:{timeInDeep:2}}};
 await serve({userId:7},db,async call=>{
  assert.equal((await call(`/sessions/${session}/summary`,{...report,availableFields:{sessionId:'other'}})).status,400);
  assert.equal((await call(`/sessions/${session}/summary`,{...report,sdkSessionId:'other',availableFields:{}})).status,409);
  let r=await call(`/sessions/${session}/summary`,report);assert.equal(r.status,200);assert.equal(r.body.inserted,true);
  r=await call(`/sessions/${session}/summary`,report);assert.equal(r.status,200);assert.equal(r.body.inserted,false);
  assert.equal((await call(`/sessions/${session}/summary`,{...report,availableFields:{changed:true}})).status,409);
  owner=8;assert.equal((await call(`/sessions/${session}/summary`,report)).status,404);
 });
});

test('background report refresh requires ownership and persists only complete provider reports',async()=>{
 let owner=7,state='CLOSED',saved=false,providerCalls=0;
 const row={participant_id:7,asleep_user_id:'owned-sdk',asleep_session_id:'sdk-session'};
 const db={getClient:async()=>({release(){},async query(sql,args=[]){
  if(sql.includes('JOIN asleep_identity_claims'))return {rows:[row]};
  if(sql.startsWith('SELECT retrieval_status'))return {rows:saved?[{retrieval_status:'available'}]:[]};
  if(sql.includes('FOR UPDATE OF s'))return {rows:[row]};
  if(sql.startsWith('INSERT INTO sleep_session_summaries')){saved=true;return {rowCount:1,rows:[{}]}};
  return {rows:[],rowCount:0};
 }})};
 const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:owner}),asleepTransport:{getSession:async(user,id)=>{providerCalls++;assert.equal(user,'owned-sdk');return {session:{id,state}}}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const url=`http://127.0.0.1:${server.address().port}/sessions/${session}/refresh-report`;
  const post=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  owner=8;assert.equal((await post()).status,404);assert.equal(providerCalls,0);owner=7;
  let r=await post();assert.equal(r.status,202);assert.equal(saved,false);
  state='COMPLETE';r=await post();assert.equal(r.status,200);assert.equal((await r.json()).inserted,true);assert.equal(saved,true);
  r=await post();assert.equal(r.status,200);assert.equal((await r.json()).inserted,false);assert.equal(providerCalls,2);
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test('completion requires participant ownership and a complete provider report',async()=>{
 let actor=7,state='CLOSED',saved=false;const row={participant_id:7,asleep_user_id:'owned-sdk',asleep_session_id:'sdk-session',status:'active',started_at:new Date('2026-01-01T00:00:00Z'),ended_at:null};
 const db={getClient:async()=>({release(){},async query(sql,args=[]){
  if(sql.includes('JOIN asleep_identity_claims'))return {rows:[{...row}]};
  if(sql.startsWith('SELECT retrieval_status'))return {rows:saved?[{retrieval_status:'available'}]:[]};
  if(sql.startsWith('INSERT INTO sleep_session_summaries')){saved=true;return {rowCount:1,rows:[{}]}};
  if(sql.startsWith('UPDATE sleep_sessions')){row.status='completed';row.ended_at=new Date(args[1]);return {rowCount:1,rows:[]}};
  return {rows:[],rowCount:0};
 }})};
 const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:actor}),asleepTransport:{getSession:async(user,id)=>({session:{id,state,end_time:'2026-01-01T01:00:00Z'}})}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const url=`http://127.0.0.1:${server.address().port}/sessions/${session}/complete`;const post=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  actor=8;assert.equal((await post()).status,404);actor=7;assert.equal((await post()).status,409);assert.equal(saved,false);
  state='COMPLETE';let r=await post();assert.equal(r.status,200);assert.equal((await r.json()).finalized,true);assert.equal(saved,true);assert.equal(row.status,'completed');
  r=await post();assert.equal(r.status,200);assert.equal((await r.json()).finalized,false);row.status='incomplete';assert.equal((await post()).status,409);
 }finally{await new Promise(resolve=>server.close(resolve))}
});

test('recording-only session binding derives participant and schedule and snapshots quizzes',async()=>{
 let actor=7,sdkId='sdk-session',saved=false,snapshots=0;
 const identity={asleep_user_id:'sdk-user'},user={study_group:'CONTROL',protocol_version:'ureca-12-day-v2',study_timezone:'UTC',start_date:'2026-01-01',asleep_user_id:'sdk-user'};
 const db={getClient:async()=>({release(){},async query(sql,args=[]){
  if(sql.startsWith('SELECT i.asleep_user_id'))return {rows:actor===7?[identity]:[]};
  if(sql.includes('FROM users u JOIN participant_asleep_identities'))return {rows:[user]};
  if(sql.startsWith('SELECT sequence_position'))return {rows:[1,2,3,4,5].map(x=>({sequence_position:x,lecture_id:x}))};
  if(sql.startsWith('INSERT INTO sleep_sessions')){if(saved)return {rowCount:0,rows:[]};saved=true;return {rowCount:1,rows:[{}]}};
  if(sql.startsWith('SELECT participant_id,asleep_user_id,asleep_session_id,study_group'))return {rows:[{participant_id:7,asleep_user_id:'sdk-user',asleep_session_id:'sdk-session',study_group:'CONTROL',device_platform:'android',initial_player_volume:0.5}]};
  if(sql.startsWith('INSERT INTO sleep_session_quiz_snapshots')){snapshots++;return {rows:[]}};
  return {rows:[],rowCount:0};
 }})};
 const app=express();app.use(express.json());app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>({userId:actor}),asleepTransport:{getSession:async(user,id)=>{assert.equal(user,'sdk-user');return {session:{id:sdkId,state:'OPEN',start_time:'2026-01-03T12:00:00Z'}}}}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const url=`http://127.0.0.1:${server.address().port}/sessions/bind`;const body={id:session,sdkSessionId:'sdk-session',initialPlayerVolume:0.5,platform:'android'};const post=b=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
  assert.equal((await post({...body,studyGroup:'ADAPTIVE_TMR'})).status,400);actor=8;assert.equal((await post(body)).status,409);actor=7;sdkId='wrong';assert.equal((await post(body)).status,409);sdkId='sdk-session';
  let r=await post(body);assert.equal(r.status,201);let result=await r.json();assert.equal(result.playbackAuthorized,false);assert.equal(result.studyGroup,'CONTROL');assert.equal(result.studyDay,3);assert.equal(snapshots,1);
  r=await post(body);assert.equal(r.status,200);result=await r.json();assert.equal(result.created,false);assert.equal(snapshots,1);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
