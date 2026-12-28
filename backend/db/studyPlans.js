const fs = require("node:fs");
const path = require("node:path");

const { dailyStudyPlan } = require("../services/dailyStudyPlan");
const { makeSnapshot, validateStoredOrder, StudyOrderError } = require("./studyOrders");
const { learningCues } = require("../data/learningCues");

const audioDir = path.resolve(__dirname, "../../frontend/public/audio");
function validCue(id, catalog, assetExists) {
  const cue = typeof id === "string" && Object.hasOwn(catalog, id) ? catalog[id] : null;
  return !!(cue && typeof cue.filename === "string" && path.basename(cue.filename) === cue.filename && assetExists(cue.filename));
}

function blockPlan(plan, reason) {
  if (!plan.configuration.issues.includes(reason)) plan.configuration.issues.push(reason);
  plan.configuration.status = "incomplete";
  if (plan.video.required) { plan.video.status = "pending_configuration"; plan.video.item = null; }
  for (const name of ["preSleepQuizzes", "postSleepQuizzes", "dailyQuizzes"]) {
    if (plan[name].required) { plan[name].status = "pending_configuration"; plan[name].items = null; }
  }
  if (plan.nightAudio.required) { plan.nightAudio.status = "pending_configuration"; plan.nightAudio.cues = null; }
}

async function readStudyPlan(userId, now, db, options = {}) {
  const catalog = options.catalog || learningCues;
  const assetExists = options.assetExists || (filename => fs.existsSync(path.join(audioDir, filename)));
  const client = await db.getClient();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const user = await client.query(`SELECT study_group, study_timezone,
      to_char(study_start_date,'YYYY-MM-DD') AS start_date, to_json(users)->>'protocol_version' AS protocol_version FROM users WHERE id=$1`, [userId]);
    if (!user.rows.length) { await client.query("ROLLBACK"); return null; }
    const u = user.rows[0];
    const result = await client.query(`SELECT m.sequence_position AS position, m.lecture_id AS "lectureId",
      q.id AS "quizId", lp.playlist_id AS "cueId",
      (q.id IS NOT NULL AND EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id=q.id)
       AND NOT EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id=q.id AND
         (NOT EXISTS (SELECT 1 FROM quiz_question_options o WHERE o.question_id=qq.id) OR
          (SELECT count(*) FROM quiz_question_options o WHERE o.question_id=qq.id AND o.is_correct) <> 1))) AS "quizReady"
      FROM participant_study_lectures m LEFT JOIN quizzes q ON q.lecture_id=m.lecture_id
      LEFT JOIN lecture_playlist lp ON lp.lecture_id=m.lecture_id
      WHERE m.user_id=$1 ORDER BY m.sequence_position`, [userId]);
    const raw = result.rows;
    const lectures = raw.map(l => ({ position: l.position, lectureId: l.lectureId,
      quizId: l.quizReady ? l.quizId : null, cueId: validCue(l.cueId, catalog, assetExists) ? l.cueId : null }));
    const args = { startDate: u.start_date, timezone: u.study_timezone, group: u.study_group, lectures, now, protocolVersion: u.protocol_version || "legacy" };
    let plan = dailyStudyPlan(args);
    if (plan.study.status === "active" && args.protocolVersion === "legacy") {
      let metadataProblem = null;
      if (u.study_group === "STANDARD_TMR" && plan.study.studyDay >= 7 && plan.study.studyDay <= 11 && raw.length === 5) {
        try {
          makeSnapshot({ startDate: u.start_date, timezone: u.study_timezone, group: u.study_group,
            day: plan.study.studyDay, localDate: plan.study.localDate, kind: "night_cues", lectures: raw }, {catalog, assetExists});
        } catch (err) {
          if (!(err instanceof StudyOrderError)) throw err;
          if (err.code === "duplicate_cues") metadataProblem = "duplicate_cues";
        }
      }
      const orders = await client.query(`SELECT id,study_day,order_kind,study_group,protocol_version,
        to_char(local_plan_date,'YYYY-MM-DD') AS local_date,configuration_snapshot
        FROM study_orders WHERE user_id=$1 AND study_day=$2 AND protocol_version='tmr-12-day-v1' ORDER BY order_kind`, [userId, plan.study.studyDay]);
      let problem = null;
      for (const order of orders.rows) {
        let snapshot;
        try {
          snapshot = makeSnapshot({ startDate: u.start_date, timezone: u.study_timezone, group: u.study_group,
            day: plan.study.studyDay, localDate: plan.study.localDate, kind: order.order_kind, lectures: raw },
            { catalog, assetExists });
        } catch (err) { if (!(err instanceof StudyOrderError)) throw err; problem = "order_configuration_conflict"; break; }
        const items = await client.query(`SELECT position,lecture_id AS "lectureId",quiz_id AS "quizId",cue_id AS "cueId"
          FROM study_order_items WHERE order_id=$1 ORDER BY position`, [order.id]);
        try {
          args[order.order_kind === "night_cues" ? "cueOrder" : "quizOrder"] = validateStoredOrder(order, snapshot, items.rows);
        } catch (err) {
          if (!(err instanceof StudyOrderError)) throw err;
          problem = err.code === "configuration_conflict" ? "order_configuration_conflict" : "order_corrupt";
          break;
        }

      }
      plan = dailyStudyPlan(args);
      if (metadataProblem) blockPlan(plan, metadataProblem);
      if (problem) blockPlan(plan, problem);
    }
    await client.query("COMMIT");
    return plan;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally { client.release(); }
}
module.exports = { readStudyPlan };

