const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {createSleepResearchRouter}=require('../routes/sleepResearch');
async function run({identity=true,quiz=true,principal={userId:7},group='CONTROL'},check){
 const queries=[];const db={getClient:async()=>({release(){},async query(sql,args=[]){queries.push({sql,args});
  if(sql.includes('FROM users u JOIN participant_asleep_identities'))return {rows:identity?[{study_group:group,protocol_version:'ureca-12-day-v2',study_timezone:'UTC',start_date:new Date().toISOString().slice(0,10),asleep_user_id:'synthetic-sdk'}]:[]};
  if(sql.startsWith('SELECT sequence_position,lecture_id'))return {rows:Array.from({length:5},(_,i)=>({sequence_position:i+1,lecture_id:i+101}))};
  if(sql.startsWith('SELECT 1 FROM quiz_attempts'))return {rows:quiz?[{x:1}]:[]};return {rows:[]};
 }})};
 const app=express();app.use(createSleepResearchRouter({db,verifyPrincipal:async()=>principal}));const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const response=await fetch(`http://127.0.0.1:${server.address().port}/recording-readiness`);await check(response,queries)}finally{await new Promise(resolve=>server.close(resolve))}
}
test('recording readiness derives verified identity and scheduled quiz without authorizing playback',async()=>{
 await run({},async(r,queries)=>{assert.equal(r.status,200);assert.deepEqual(await r.json(),{ready:true,sdkUserId:'synthetic-sdk',studyDay:1,playbackAuthorized:false});const q=queries.find(x=>x.sql.startsWith('SELECT 1 FROM quiz_attempts'));assert.deepEqual(q.args,[7,101,'pre_sleep'])});
});
test('missing quiz, missing identity and unauthenticated access fail closed',async()=>{
 await run({quiz:false},async r=>assert.deepEqual(await r.json(),{ready:false,playbackAuthorized:false}));
 await run({identity:false},async r=>assert.equal(r.status,409));
 await run({principal:null},async r=>assert.equal(r.status,401));
});
