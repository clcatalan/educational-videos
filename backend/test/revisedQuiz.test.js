const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
test('v2 delayed quiz is scheduled, requires prior attempts, and records correct phase',async()=>{
 const today=new Date();const start=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-7)).toISOString().slice(0,10);
 let prior=['pre_sleep','post_sleep'],position=1,insertedPhase=null;
 const client={release(){},async query(sql,args=[]){
  if(sql.includes('array_agg(o.id)'))return {rows:[{question_id:8,option_ids:[10,11],correct_option_id:10}]};
  if(sql.includes("to_json(users)->>'protocol_version'"))return {rows:[{protocol_version:'ureca-12-day-v2',start_date:start,study_timezone:'UTC'}]};
  if(sql.startsWith('SELECT sequence_position'))return {rows:[{sequence_position:position}]};
  if(sql.startsWith('SELECT phase FROM quiz_attempts'))return {rows:prior.map(phase=>({phase}))};
  if(sql.includes('can_pre_sleep'))return {rows:[{can_pre_sleep:false,can_post_sleep:false}]};
  if(sql.includes('INSERT INTO quiz_attempts')){insertedPhase=args[5];return {rows:[{id:1}]}}return {rows:[]};
 }};
 const dbPath=require.resolve('../db');const old=require.cache[dbPath];require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{getClient:async()=>client}};
 const routePath=require.resolve('../routes/users');delete require.cache[routePath];const router=require('../routes/users');const app=express();app.use(express.json());app.use(router);
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const send=async()=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/7/quiz-attempts`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({lectureId:11,phase:'delayed_post_sleep',answers:{8:10}})});return {status:r.status,body:await r.json()}};
  let r=await send();assert.equal(r.status,200);assert.equal(r.body.phase,'delayed_post_sleep');assert.equal(insertedPhase,'delayed_post_sleep');
  prior=['pre_sleep','post_sleep','delayed_post_sleep'];assert.equal((await send()).status,409);
  prior=['pre_sleep'];assert.equal((await send()).status,409);
  position=2;assert.equal((await send()).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));delete require.cache[routePath];if(old)require.cache[dbPath]=old;else delete require.cache[dbPath]}
});
