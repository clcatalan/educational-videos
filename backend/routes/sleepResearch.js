const express = require('express');
const { randomUUID } = require('node:crypto');
const { calculateStudyDay, isTimezone } = require('../utils/study');
const { VERSION: REVISED_PROTOCOL, schedule: revisedSchedule } = require('../services/revisedProtocol');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const timestamp = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
const number = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const object = v => v && typeof v === 'object' && !Array.isArray(v);
function validEvent(e) {
  if (!object(e) || !UUID.test(e.id || '') || !timestamp(e.observedAt) || !object(e.payload)) return false;
  const p = e.payload;
  // The SDK returns an array snapshot, not a timestamp for each stage.
  // observedAt is the receipt time of the complete array.
  if (e.kind === 'stage' && p.observationType === 'status') return p.source === 'asleep-sdk' && typeof p.sdkSessionId === 'string' && p.sdkSessionId.length > 0 && p.sdkSessionId.length <= 255 && ['missing','sdk_error'].includes(p.status) && (p.code == null || (Number.isSafeInteger(p.code) && p.code >= -2147483648 && p.code <= 2147483647));
  if (e.kind === 'stage' && p.observationType === 'snapshot') return p.source === 'asleep-sdk' && typeof p.sdkSessionId === 'string' && p.sdkSessionId.length > 0 && p.sdkSessionId.length <= 255 && (p.sdkStartTime == null || (typeof p.sdkStartTime === 'string' && p.sdkStartTime.length <= 100)) && Array.isArray(p.stages) && p.stages.length <= 8192 && p.stages.every(n => Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647);
  if (e.kind === 'stage') return ['wake','light','deep','rem','unknown'].includes(p.stage) && typeof p.source === 'string' && p.source.length > 0 && p.source.length <= 100 && (p.sequence == null || (typeof p.sequence === 'string' && p.sequence.length <= 200)) && (p.epochDurationMs == null || number(p.epochDurationMs,0,86400000));
  if (e.kind === 'playback') return ['requested','started','paused','resumed','stopped','completed','error'].includes(p.eventType) && typeof p.audioId === 'string' && p.audioId.length > 0 && p.audioId.length <= 255 && ['music','white_noise'].includes(p.audioType) && (p.actualDurationMs == null || number(p.actualDurationMs,0,86400000)) && (p.targetDurationMs == null || number(p.targetDurationMs,0,86400000)) && (p.playerVolume == null || number(p.playerVolume,0,1));
  if (e.kind === 'volume') return number(p.newPlayerVolume,0,1) && (p.previousPlayerVolume == null || number(p.previousPlayerVolume,0,1)) && typeof p.reason === 'string' && p.reason.length > 0 && p.reason.length <= 255 && (p.deviceVolume == null || number(p.deviceVolume,0,1000));
  return false;
}
function createSleepResearchRouter({ db, verifyPrincipal, asleepTransport = null }) {
  if (!db || typeof db.getClient !== 'function' || typeof verifyPrincipal !== 'function') throw new TypeError('Database and verified identity required');
  const router = express.Router();
  router.use((req,res,next) => { res.set('Cache-Control','no-store'); next(); });
  router.use(async (req,res,next) => {
    try { const p = await verifyPrincipal(req); if (!p || !Number.isSafeInteger(p.userId) || p.userId <= 0) return res.status(401).json({message:'Authentication required'}); res.locals.principal=p; next(); }
    catch { res.status(401).json({message:'Authentication required'}); }
  });
  // Recording setup is checked against server-owned identity and today's scheduled quiz attempts.
  // This response never authorizes audio playback.
  router.get('/recording-readiness', async(req,res)=>{
    const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Recording readiness unavailable'});
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const q=await c.query(`SELECT u.study_group,u.protocol_version,u.study_timezone,to_char(u.study_start_date,'YYYY-MM-DD') AS start_date,i.asleep_user_id
        FROM users u JOIN participant_asleep_identities i ON i.participant_id=u.id
        JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound' WHERE u.id=$1`,[res.locals.principal.userId]);
      const u=q.rows[0];
      if(q.rows.length!==1||u.protocol_version!==REVISED_PROTOCOL||!['CONTROL','STANDARD_TMR','ADAPTIVE_TMR'].includes(u.study_group)||!isTimezone(u.study_timezone)||!u.start_date){await c.query('ROLLBACK');return res.status(409).json({message:'Verified study identity required'});}
      const day=calculateStudyDay(u.start_date,u.study_timezone,new Date());
      if(day.status!=='active'||!revisedSchedule(day.studyDay).whiteNoise){await c.query('ROLLBACK');return res.status(409).json({message:'No recording night is scheduled'});}
      const mapping=(await c.query('SELECT sequence_position,lecture_id FROM participant_study_lectures WHERE user_id=$1 ORDER BY sequence_position',[res.locals.principal.userId])).rows;
      if(mapping.length!==5||mapping.some((x,i)=>x.sequence_position!==i+1)||new Set(mapping.map(x=>x.lecture_id)).size!==5){await c.query('ROLLBACK');return res.status(409).json({message:'Study assignments incomplete'});}
      const definition=revisedSchedule(day.studyDay), required=[[definition.preSleepQuiz,'pre_sleep'],[definition.firstPostSleepQuiz,'post_sleep'],[definition.delayedPostSleepQuiz,'delayed_post_sleep']].filter(([position])=>position!=null);
      for(const [position,phase] of required){const attempt=await c.query('SELECT 1 FROM quiz_attempts WHERE user_id=$1 AND lecture_id=$2 AND phase=$3 LIMIT 1',[res.locals.principal.userId,mapping[position-1].lecture_id,phase]);if(!attempt.rows.length){await c.query('COMMIT');return res.json({ready:false,playbackAuthorized:false});}}
      await c.query('COMMIT');return res.json({ready:true,sdkUserId:u.asleep_user_id,studyDay:day.studyDay,playbackAuthorized:false});
    }catch{await c.query('ROLLBACK').catch(()=>{});return res.status(503).json({message:'Recording readiness unavailable'});}finally{c.release();}
  });
  // Export is restricted to verified administrators and contains research data.
  router.get('/participants/:id/export', async(req,res)=>{
    if(res.locals.principal.isAdmin!==true)return res.status(403).json({message:'Admin access required'});
    if(!/^\d+$/.test(req.params.id)||!Number.isSafeInteger(Number(req.params.id))||Number(req.params.id)<1)return res.status(400).json({message:'Invalid participant ID'});
    const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Storage unavailable'});
    try{
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const id=Number(req.params.id);
      const participant=await c.query('SELECT id,study_group,study_start_date,study_timezone,to_json(users)->>\'protocol_version\' AS protocol_version FROM users WHERE id=$1',[id]);
      if(!participant.rows.length){await c.query('ROLLBACK');return res.status(404).json({message:'Participant not found'});}
      const assignments=await c.query('SELECT sequence_position,lecture_id FROM participant_study_lectures WHERE user_id=$1 ORDER BY sequence_position',[id]);
      const sessions=await c.query('SELECT * FROM sleep_sessions WHERE participant_id=$1 ORDER BY started_at,id',[id]);
      const events=await c.query('SELECT e.* FROM sleep_events e JOIN sleep_sessions s ON s.id=e.session_id WHERE s.participant_id=$1 ORDER BY e.observed_at,e.event_id',[id]);
      const summaries=await c.query('SELECT x.* FROM sleep_session_summaries x JOIN sleep_sessions s ON s.id=x.session_id WHERE s.participant_id=$1 ORDER BY s.started_at,s.id',[id]);
      const quiz=await c.query('SELECT id,lecture_id,phase,correct,total,score_pct,submitted_at FROM quiz_attempts WHERE user_id=$1 ORDER BY submitted_at,id',[id]);
      const snapshots=await c.query('SELECT x.* FROM sleep_session_quiz_snapshots x JOIN sleep_sessions s ON s.id=x.session_id WHERE s.participant_id=$1 ORDER BY x.session_id,x.quiz_attempt_id',[id]);
      await c.query('COMMIT');return res.json({participant:participant.rows[0],assignedVideos:assignments.rows,sessions:sessions.rows,events:events.rows,summaries:summaries.rows,quizAttempts:quiz.rows,quizSnapshots:snapshots.rows});
    }catch{await c.query('ROLLBACK').catch(()=>{});return res.status(500).json({message:'Unable to export research data'})}finally{c.release()}
  });
  // Participant identifiers, group and SDK identity are read from the database,
  // never accepted from the client. Research policy validates the plan upstream.
  router.post('/sessions', async (req,res) => {
    const b=req.body;
    if (!object(b) || !UUID.test(b.id || '') || !timestamp(b.startedAt) || !Number.isInteger(b.studyDay) || b.studyDay < 1 || b.studyDay > 12 || !['android','ios'].includes(b.platform) || !object(b.plannedExposure) || !number(b.initialPlayerVolume,0,1) || typeof b.protocolVersion !== 'string' || b.protocolVersion.length > 100 || (b.sdkSessionId != null && (typeof b.sdkSessionId !== 'string' || b.sdkSessionId.length > 255))) return res.status(400).json({message:'Invalid session'});
    const c=await db.getClient().catch(()=>null); if(!c) return res.status(503).json({message:'Storage unavailable'});
    try {
      await c.query('BEGIN');
      const u=await c.query(`SELECT u.study_group,u.protocol_version,i.asleep_user_id FROM users u JOIN participant_asleep_identities i ON i.participant_id=u.id WHERE u.id=$1 FOR SHARE`,[res.locals.principal.userId]);
      if (!u.rows.length) { await c.query('ROLLBACK'); return res.status(409).json({message:'Verified SDK identity required'}); }
      const p=u.rows[0];
      // This endpoint does not yet have a validated persisted plan. Fail closed:
      // arbitrary client plans must never be admitted as research exposure plans.
      await c.query('ROLLBACK');
      return res.status(409).json({message:'Validated persisted study plan required'});
    } catch { await c.query('ROLLBACK').catch(()=>{}); return res.status(500).json({message:'Unable to create session'}); } finally {c.release();}
  });
  // Recording-only sessions use server-owned participant data and a provider-verified SDK session.
  // The schedule snapshot contains no unapproved audio allocations and cannot authorize playback.
  router.post('/sessions/bind',async(req,res)=>{
    const b=req.body;
    if(!object(b)||Object.keys(b).sort().join(',')!=='id,initialPlayerVolume,platform,sdkSessionId'||!UUID.test(b.id||'')||typeof b.sdkSessionId!=='string'||b.sdkSessionId.length<1||b.sdkSessionId.length>255||b.sdkSessionId!==b.sdkSessionId.trim()||!number(b.initialPlayerVolume,0,1)||b.platform!=='android')return res.status(400).json({message:'Invalid session request'});
    if(!asleepTransport||typeof asleepTransport.getSession!=='function')return res.status(503).json({message:'Session verification unavailable'});
    const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Storage unavailable'});
    try{
      const identity=await c.query(`SELECT i.asleep_user_id FROM participant_asleep_identities i JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound' WHERE i.participant_id=$1`,[res.locals.principal.userId]);
      if(identity.rows.length!==1)return res.status(409).json({message:'Verified SDK identity required'});
      const sdkUser=identity.rows[0].asleep_user_id,report=await asleepTransport.getSession(sdkUser,b.sdkSessionId),sdk=report?.session;
      if(!sdk||sdk.id!==b.sdkSessionId||!['OPEN','CLOSED','COMPLETE'].includes(sdk.state)||!timestamp(sdk.start_time))return res.status(409).json({message:'SDK session verification failed'});
      await c.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      const bound=await c.query(`SELECT u.study_group,u.protocol_version,u.study_timezone,to_char(u.study_start_date,'YYYY-MM-DD') AS start_date,i.asleep_user_id
        FROM users u JOIN participant_asleep_identities i ON i.participant_id=u.id JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound'
        WHERE u.id=$1 FOR UPDATE OF u`,[res.locals.principal.userId]);
      const u=bound.rows[0];
      if(!u||u.asleep_user_id!==sdkUser||u.protocol_version!==REVISED_PROTOCOL||!['CONTROL','STANDARD_TMR','ADAPTIVE_TMR'].includes(u.study_group)||!isTimezone(u.study_timezone)||!u.start_date){await c.query('ROLLBACK');return res.status(409).json({message:'Study configuration unavailable'});}
      let day;try{day=calculateStudyDay(u.start_date,u.study_timezone,new Date(sdk.start_time))}catch{day=null}
      if(!day||day.status!=='active'||!revisedSchedule(day.studyDay).whiteNoise){await c.query('ROLLBACK');return res.status(409).json({message:'No recording night is scheduled'});}
      const mapping=await c.query('SELECT sequence_position,lecture_id FROM participant_study_lectures WHERE user_id=$1 ORDER BY sequence_position',[res.locals.principal.userId]);
      if(mapping.rows.length!==5||mapping.rows.some((x,i)=>x.sequence_position!==i+1)||new Set(mapping.rows.map(x=>x.lecture_id)).size!==5){await c.query('ROLLBACK');return res.status(409).json({message:'Study assignments incomplete'});}
      const plan={protocolVersion:REVISED_PROTOCOL,studyDay:day.studyDay,studyGroup:u.study_group,eligibleCuePositions:revisedSchedule(day.studyDay).eligibleCues,playbackAuthorized:false,mode:'recording_only'};
      const inserted=await c.query(`INSERT INTO sleep_sessions(id,participant_id,asleep_user_id,asleep_session_id,study_group,study_day,protocol_version,started_at,status,planned_exposure,device_platform,initial_player_volume)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'active',$9::jsonb,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,[b.id,res.locals.principal.userId,sdkUser,b.sdkSessionId,u.study_group,day.studyDay,REVISED_PROTOCOL,sdk.start_time,JSON.stringify(plan),b.platform,b.initialPlayerVolume]);
      if(!inserted.rowCount){
        const old=await c.query('SELECT participant_id,asleep_user_id,asleep_session_id,study_group,device_platform,initial_player_volume FROM sleep_sessions WHERE id=$1',[b.id]);const s=old.rows[0];
        if(!s||s.participant_id!==res.locals.principal.userId||s.asleep_user_id!==sdkUser||s.asleep_session_id!==b.sdkSessionId||s.study_group!==u.study_group||s.device_platform!==b.platform||s.initial_player_volume==null||Math.abs(s.initial_player_volume-b.initialPlayerVolume)>0.000001){await c.query('ROLLBACK');return res.status(409).json({message:'Session conflicts with existing record'});}
      } else {
        await c.query(`INSERT INTO sleep_session_quiz_snapshots(session_id,quiz_attempt_id,lecture_id,participant_id,phase,score,score_max,submitted_at)
          SELECT $1,q.id,q.lecture_id,q.user_id,q.phase,q.correct,q.total,q.submitted_at FROM quiz_attempts q
          JOIN participant_study_lectures m ON m.user_id=q.user_id AND m.lecture_id=q.lecture_id
          WHERE q.user_id=$2 AND q.submitted_at<=$3 AND q.total>0`,[b.id,res.locals.principal.userId,sdk.start_time]);
      }
      await c.query('COMMIT');return res.status(inserted.rowCount?201:200).json({sessionId:b.id,sdkUserId:sdkUser,sdkSessionId:b.sdkSessionId,studyGroup:u.study_group,studyDay:day.studyDay,playbackAuthorized:false,created:!!inserted.rowCount});
    }catch{await c.query('ROLLBACK').catch(()=>{});return res.status(503).json({message:'Unable to create verified recording session'});}finally{c.release();}
  });
  // A finalized report and validated exposure are not yet available, so this
  // endpoint can only close a session honestly as incomplete.
  router.post('/sessions/:id/finalize', async (req,res) => {
    const b=req.body;
    if (!UUID.test(req.params.id) || !object(b) || Object.keys(b).length !== 2 ||
        b.status !== 'incomplete' || !timestamp(b.endedAt))
      return res.status(400).json({message:'Invalid finalization'});
    const c=await db.getClient().catch(()=>null); if(!c) return res.status(503).json({message:'Storage unavailable'});
    try {
      await c.query('BEGIN');
      const result=await c.query('SELECT participant_id,status,started_at,ended_at FROM sleep_sessions WHERE id=$1 FOR UPDATE',[req.params.id]);
      const session=result.rows[0];
      if (!session || session.participant_id !== res.locals.principal.userId) {await c.query('ROLLBACK');return res.status(404).json({message:'Session not found'});}
      if (Date.parse(b.endedAt) < new Date(session.started_at).getTime()) {await c.query('ROLLBACK');return res.status(400).json({message:'End precedes session start'});}
      if (session.status !== 'active') {
        if (session.status !== 'incomplete' || new Date(session.ended_at).getTime() !== Date.parse(b.endedAt)) {
          await c.query('ROLLBACK');return res.status(409).json({message:'Session already finalized'});
        }
        await c.query('COMMIT');return res.json({status:'incomplete',finalized:false});
      }
      await c.query("UPDATE sleep_sessions SET status='incomplete',ended_at=$2 WHERE id=$1",[req.params.id,b.endedAt]);
      await c.query('COMMIT');return res.json({status:'incomplete',finalized:true});
    } catch {await c.query('ROLLBACK').catch(()=>{});return res.status(500).json({message:'Unable to finalize session'});} finally {c.release();}
  });
  // Server-side report polling is available only for a bound participant and SDK session.
  // A pending SDK analysis is retried; existing summaries are never overwritten.
  router.post('/sessions/:id/refresh-report', async(req,res)=>{
    if(!UUID.test(req.params.id) || !object(req.body) || Object.keys(req.body).length!==0)return res.status(400).json({message:'Invalid report request'});
    if(!asleepTransport || typeof asleepTransport.getSession!=='function')return res.status(503).json({message:'Report service unavailable'});
    const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Storage unavailable'});
    try {
      const q=await c.query(`SELECT s.participant_id,s.asleep_user_id,s.asleep_session_id FROM sleep_sessions s
        JOIN participant_asleep_identities i ON i.participant_id=s.participant_id AND i.asleep_user_id=s.asleep_user_id
        JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound'
        WHERE s.id=$1`,[req.params.id]);
      const s=q.rows[0];if(!s || s.participant_id!==res.locals.principal.userId)return res.status(404).json({message:'Session not found'});
      if(!s.asleep_session_id)return res.status(409).json({message:'SDK session binding required'});
      const prior=await c.query('SELECT retrieval_status FROM sleep_session_summaries WHERE session_id=$1',[req.params.id]);
      if(prior.rows[0]?.retrieval_status==='available')return res.json({status:'available',inserted:false});
      if(prior.rows.length)return res.status(409).json({message:'Existing report requires reconciliation'});
      const report=await asleepTransport.getSession(s.asleep_user_id,s.asleep_session_id);
      if(report?.session?.id!==s.asleep_session_id)return res.status(409).json({message:'SDK session mismatch'});
      if(report.session.state!=='COMPLETE')return res.status(202).json({status:'pending'});
      const raw=JSON.stringify(report);if(!object(report) || Buffer.byteLength(raw,'utf8')>65536)return res.status(413).json({message:'Report exceeds storage limit'});
      const at=new Date().toISOString();
      await c.query('BEGIN');
      const locked=await c.query(`SELECT s.participant_id,s.asleep_user_id,s.asleep_session_id FROM sleep_sessions s
        JOIN participant_asleep_identities i ON i.participant_id=s.participant_id AND i.asleep_user_id=s.asleep_user_id
        JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound'
        WHERE s.id=$1 FOR UPDATE OF s`,[req.params.id]);
      const current=locked.rows[0];
      if(!current||current.participant_id!==s.participant_id||current.asleep_user_id!==s.asleep_user_id||current.asleep_session_id!==s.asleep_session_id){await c.query('ROLLBACK');return res.status(409).json({message:'Session changed'});}
      const saved=await c.query(`INSERT INTO sleep_session_summaries(session_id,sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields)
        VALUES($1,$2,'available',$3,'asleep-data-v4',$4::jsonb) ON CONFLICT DO NOTHING RETURNING session_id`,[req.params.id,s.asleep_session_id,at,raw]);
      if(!saved.rowCount){const existing=await c.query('SELECT retrieval_status FROM sleep_session_summaries WHERE session_id=$1',[req.params.id]);if(existing.rows[0]?.retrieval_status!=='available'){await c.query('ROLLBACK');return res.status(409).json({message:'Existing report requires reconciliation'});}}
      await c.query('COMMIT');return res.json({status:'available',inserted:!!saved.rowCount});
    } catch {await c.query('ROLLBACK').catch(()=>{});return res.status(503).json({message:'Report retrieval unavailable'});} finally {c.release();}
  });
  // An interrupted session is never silently converted into a completed session.
  router.post('/sessions/:id/complete',async(req,res)=>{
    if(!UUID.test(req.params.id)||!object(req.body)||Object.keys(req.body).length!==0)return res.status(400).json({message:'Invalid request'});
    if(!asleepTransport||typeof asleepTransport.getSession!=='function')return res.status(503).json({message:'Report service unavailable'});
    const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Storage unavailable'});
    const query=`SELECT s.participant_id,s.asleep_user_id,s.asleep_session_id,s.status,s.started_at,s.ended_at FROM sleep_sessions s
      JOIN participant_asleep_identities i ON i.participant_id=s.participant_id AND i.asleep_user_id=s.asleep_user_id
      JOIN asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound'
      WHERE s.id=$1`;
    try{
      const found=await c.query(query,[req.params.id]);const s=found.rows[0];
      if(!s||s.participant_id!==res.locals.principal.userId)return res.status(404).json({message:'Session not found'});
      if(!s.asleep_session_id||!['active','completed'].includes(s.status))return res.status(409).json({message:'Session cannot be completed'});
      const report=await asleepTransport.getSession(s.asleep_user_id,s.asleep_session_id), session=report?.session;
      if(!session||session.id!==s.asleep_session_id||session.state!=='COMPLETE'||!timestamp(session.end_time))return res.status(409).json({message:'Complete SDK report required'});
      const raw=JSON.stringify(report);if(Buffer.byteLength(raw,'utf8')>65536)return res.status(413).json({message:'Report exceeds storage limit'});
      await c.query('BEGIN');const locked=await c.query(query+' FOR UPDATE OF s',[req.params.id]);const current=locked.rows[0];
      if(!current||current.participant_id!==s.participant_id||current.asleep_user_id!==s.asleep_user_id||current.asleep_session_id!==s.asleep_session_id){await c.query('ROLLBACK');return res.status(409).json({message:'Session changed'});}
      if(current.status==='completed'){
        if(new Date(current.ended_at).getTime()!==Date.parse(session.end_time)){await c.query('ROLLBACK');return res.status(409).json({message:'Session already finalized'});}
        await c.query('COMMIT');return res.json({status:'completed',finalized:false});
      }
      if(current.status!=='active'||Date.parse(session.end_time)<new Date(current.started_at).getTime()){await c.query('ROLLBACK');return res.status(409).json({message:'Session cannot be completed'});}
      const existing=await c.query('SELECT retrieval_status FROM sleep_session_summaries WHERE session_id=$1',[req.params.id]);
      if(existing.rows.length&&existing.rows[0].retrieval_status!=='available'){await c.query('ROLLBACK');return res.status(409).json({message:'Existing report requires reconciliation'});}
      if(!existing.rows.length)await c.query(`INSERT INTO sleep_session_summaries(session_id,sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields) VALUES($1,$2,'available',now(),'asleep-data-v4',$3::jsonb)`,[req.params.id,s.asleep_session_id,raw]);
      await c.query("UPDATE sleep_sessions SET status='completed',ended_at=$2 WHERE id=$1",[req.params.id,session.end_time]);
      await c.query('COMMIT');return res.json({status:'completed',finalized:true});
    }catch{await c.query('ROLLBACK').catch(()=>{});return res.status(503).json({message:'Unable to verify completed session'});}finally{c.release();}
  });
  // An available SDK report is immutable after the first insert. Report content is
  // participant-submitted SDK output, not an independently verified SDK claim.
  router.post('/sessions/:id/summary', async (req,res) => {
    const b=req.body;
    if (!UUID.test(req.params.id) || !object(b) || typeof b.sdkSessionId !== 'string' || b.sdkSessionId.length < 1 || b.sdkSessionId.length > 255 || !timestamp(b.retrievedAt) || (b.sdkVersion != null && (typeof b.sdkVersion !== 'string' || b.sdkVersion.length > 100)) || !object(b.availableFields) || (b.availableFields.sessionId != null && b.availableFields.sessionId !== b.sdkSessionId) || Buffer.byteLength(JSON.stringify(b.availableFields),'utf8') > 65536) return res.status(400).json({message:'Invalid summary'});
    const c=await db.getClient().catch(()=>null); if(!c) return res.status(503).json({message:'Storage unavailable'});
    try {
      await c.query('BEGIN');
      const s=await c.query('SELECT participant_id,asleep_session_id FROM sleep_sessions WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!s.rows.length || s.rows[0].participant_id !== res.locals.principal.userId) {await c.query('ROLLBACK');return res.status(404).json({message:'Session not found'});}
      if (!s.rows[0].asleep_session_id || s.rows[0].asleep_session_id !== b.sdkSessionId) {await c.query('ROLLBACK');return res.status(409).json({message:'SDK session binding required'});}
      const fields=JSON.stringify(b.availableFields),version=b.sdkVersion ?? null;
      const result=await c.query(`INSERT INTO sleep_session_summaries(session_id,sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields) VALUES($1,$2,'available',$3,$4,$5::jsonb) ON CONFLICT DO NOTHING RETURNING session_id`,[req.params.id,b.sdkSessionId,b.retrievedAt,version,fields]);
      if (!result.rowCount) {
        const existing=await c.query(`SELECT sdk_session_id=$2 AND retrieval_status='available' AND retrieved_at=$3::timestamptz AND sdk_version IS NOT DISTINCT FROM $4 AND available_fields=$5::jsonb AS same FROM sleep_session_summaries WHERE session_id=$1`,[req.params.id,b.sdkSessionId,b.retrievedAt,version,fields]);
        if (!existing.rows[0]?.same) {await c.query('ROLLBACK');return res.status(409).json({message:'Summary already recorded'});}
      }
      await c.query('COMMIT');return res.json({accepted:true,inserted:!!result.rowCount});
    } catch {await c.query('ROLLBACK').catch(()=>{});return res.status(500).json({message:'Unable to store summary'});} finally {c.release();}
  });
  router.post('/sessions/:id/events', async (req,res) => {
    if (!UUID.test(req.params.id) || !object(req.body) || !Array.isArray(req.body.events) || req.body.events.length < 1 || req.body.events.length > 500 || !req.body.events.every(validEvent) || new Set(req.body.events.map(e=>e.id)).size !== req.body.events.length) return res.status(400).json({message:'Invalid event batch'});
    const c=await db.getClient().catch(()=>null); if(!c) return res.status(503).json({message:'Storage unavailable'});
    try {
      await c.query('BEGIN');
      const s=await c.query('SELECT participant_id,asleep_session_id FROM sleep_sessions WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!s.rows.length || s.rows[0].participant_id !== res.locals.principal.userId) {await c.query('ROLLBACK');return res.status(404).json({message:'Session not found'});}
      // An SDK snapshot can only be associated with a session already bound on the server.
      if (req.body.events.some(e => e.kind === 'stage' && ['snapshot','status'].includes(e.payload.observationType) && (!s.rows[0].asleep_session_id || e.payload.sdkSessionId !== s.rows[0].asleep_session_id))) {await c.query('ROLLBACK');return res.status(409).json({message:'SDK session binding required'});}
      let inserted=0;
      for (const e of req.body.events) {
        const result=await c.query(`INSERT INTO sleep_events(session_id,event_id,event_kind,observed_at,payload) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT DO NOTHING RETURNING event_id`,[req.params.id,e.id,e.kind,e.observedAt,JSON.stringify(e.payload)]);
        if(result.rowCount) {inserted++; continue;}
        const existing=await c.query(`SELECT event_kind=$3 AND observed_at=$4::timestamptz AND payload=$5::jsonb AS same FROM sleep_events WHERE session_id=$1 AND event_id=$2`,[req.params.id,e.id,e.kind,e.observedAt,JSON.stringify(e.payload)]);
        if (!existing.rows[0]?.same) {await c.query('ROLLBACK');return res.status(409).json({message:'Event identifier or stage sequence conflict'});}
      }
      await c.query('COMMIT'); return res.json({accepted:req.body.events.length,inserted});
    } catch { await c.query('ROLLBACK').catch(()=>{}); return res.status(500).json({message:'Unable to store events'}); } finally {c.release();}
  });
  return router;
}
module.exports={createSleepResearchRouter,validEvent};


