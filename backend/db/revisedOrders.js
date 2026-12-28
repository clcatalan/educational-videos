const { isDeepStrictEqual } = require('node:util');
const { calculateStudyDay, isTimezone } = require('../utils/study');
const { schedule, VERSION } = require('../services/revisedProtocol');
const { shuffle, StudyOrderError } = require('./studyOrders');
const { learningCues } = require('../data/learningCues');
const fs = require('node:fs'); const path = require('node:path');
const audioDir = path.resolve(__dirname,'../../frontend/public/audio');
async function createOrGetRevisedOrder({userId,studyDay,now},db,options={}) {
  if (!Number.isSafeInteger(userId) || userId < 1 || !Number.isInteger(studyDay) || studyDay < 1 || studyDay > 11 || !Number.isFinite(new Date(now).getTime())) throw new StudyOrderError('invalid_study_configuration');
  const client=await db.getClient();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const users=await client.query(`SELECT study_group,study_timezone,to_char(study_start_date,'YYYY-MM-DD') AS start_date,to_json(users)->>'protocol_version' AS protocol_version FROM users WHERE id=$1 FOR UPDATE`,[userId]);
    if (!users.rows.length) throw new StudyOrderError('participant_not_found');
    const u=users.rows[0];
    if (u.protocol_version!==VERSION || u.study_group!=='STANDARD_TMR' || !isTimezone(u.study_timezone) || !u.start_date) throw new StudyOrderError('order_not_supported');
    const date=new Date(now), day=calculateStudyDay(u.start_date,u.study_timezone,date);
    const localDate=new Date(Date.parse(u.start_date+'T00:00:00Z')+(studyDay-1)*86400000).toISOString().slice(0,10);
    const existing=await client.query(`SELECT id,protocol_version,study_group,configuration_snapshot,to_char(local_plan_date,'YYYY-MM-DD') AS local_date FROM study_orders WHERE user_id=$1 AND study_day=$2 AND order_kind='night_cues' AND protocol_version=$3`,[userId,studyDay,VERSION]);
    if (!existing.rows.length && (day.status!=='active'||day.studyDay!==studyDay)) throw new StudyOrderError('study_day_mismatch');
    const rows=(await client.query(`SELECT m.sequence_position AS position,m.lecture_id AS "lectureId",lp.playlist_id AS "cueId" FROM participant_study_lectures m LEFT JOIN lecture_playlist lp ON lp.lecture_id=m.lecture_id WHERE m.user_id=$1 ORDER BY m.sequence_position`,[userId])).rows;
    if(rows.length!==5 || new Set(rows.map(x=>x.position)).size!==5 || new Set(rows.map(x=>x.lectureId)).size!==5 || rows.some(x=>!Number.isInteger(x.position)||x.position<1||x.position>5||!Number.isSafeInteger(x.lectureId)||x.lectureId<1)) throw new StudyOrderError('invalid_lecture_mapping');
    const eligible=schedule(studyDay).eligibleCues.map(position=>rows.find(x=>x.position===position));
    const catalog=options.catalog||learningCues, exists=options.assetExists||(file=>fs.existsSync(path.join(audioDir,file)));
    const mapping=eligible.map(x=>{const cue=x && typeof x.cueId==='string'&&Object.hasOwn(catalog,x.cueId)?catalog[x.cueId]:null;if(!cue || typeof cue.filename!=='string'||path.basename(cue.filename)!==cue.filename||!exists(cue.filename))throw new StudyOrderError('invalid_cue_metadata');return {position:x.position,lectureId:x.lectureId,cueId:x.cueId,cueFilename:cue.filename}});
    if(new Set(mapping.map(x=>x.cueId)).size!==mapping.length||new Set(mapping.map(x=>x.cueFilename)).size!==mapping.length)throw new StudyOrderError('duplicate_cues');
    const legacySnapshot={protocolVersion:VERSION,startDate:u.start_date,timezone:u.study_timezone,group:u.study_group,day:studyDay,localDate,kind:'night_cues',mapping};
    // A nominal equal allocation is persisted as data only. The meaning of the nightly
    // limit and conversion to playback blocks remain unapproved.
    const allocation={kind:'equal_nominal',totalMs:1800000,perCueMs:1800000/mapping.length,playbackAuthorized:false};
    const snapshot={...legacySnapshot,allocation};
    if(existing.rows.length){
      const h=existing.rows[0],hasAllocation=isDeepStrictEqual(h.configuration_snapshot,snapshot),legacy=isDeepStrictEqual(h.configuration_snapshot,legacySnapshot);
      if(h.protocol_version!==VERSION||h.study_group!==u.study_group||h.local_date!==localDate||(!hasAllocation&&!legacy))throw new StudyOrderError('configuration_conflict');
      const items=(await client.query('SELECT position,lecture_id AS "lectureId",cue_id AS "cueId",quiz_id AS "quizId" FROM study_order_items WHERE order_id=$1 ORDER BY position',[h.id])).rows;
      if(items.length!==mapping.length||new Set(items.map(x=>x.lectureId)).size!==mapping.length||items.some((x,i)=>x.position!==i+1||x.quizId!==null||!mapping.some(m=>m.lectureId===x.lectureId&&m.cueId===x.cueId)))throw new StudyOrderError('corrupt_order');
      await client.query('COMMIT');return {orderId:h.id,studyDay,lectureIds:items.map(x=>x.lectureId),allocation:hasAllocation?allocation:null,created:false};
    }
    const ordered=shuffle(mapping,options.randomInt);
    const h=await client.query(`INSERT INTO study_orders(user_id,study_day,order_kind,local_plan_date,study_group,protocol_version,configuration_snapshot) VALUES($1,$2,'night_cues',$3,$4,$5,$6::jsonb) RETURNING id`,[userId,studyDay,localDate,u.study_group,VERSION,JSON.stringify(snapshot)]);
    for(const [i,item] of ordered.entries())await client.query('INSERT INTO study_order_items(order_id,position,lecture_id,quiz_id,cue_id) VALUES($1,$2,$3,NULL,$4)',[h.rows[0].id,i+1,item.lectureId,item.cueId]);
    await client.query('COMMIT');return {orderId:h.rows[0].id,studyDay,lectureIds:ordered.map(x=>x.lectureId),allocation,created:true};
  } catch(e){await client.query('ROLLBACK').catch(()=>{});throw e} finally{client.release()}
}
module.exports={createOrGetRevisedOrder};


