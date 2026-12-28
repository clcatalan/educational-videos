const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { calculateStudyDay, isTimezone } = require("../utils/study");
const { learningCues } = require("../data/learningCues");

const PROTOCOL_VERSION = "tmr-12-day-v1";
const audioDir = path.resolve(__dirname, "../../frontend/public/audio");
class StudyOrderError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function shuffle(items, randomInt = crypto.randomInt) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError("Invalid random index");
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function validateEligibility(group, day, kind) {
  if (!Number.isInteger(day)) throw new StudyOrderError("invalid_study_day");
  if (kind !== "night_cues" && kind !== "daily_quizzes") throw new StudyOrderError("invalid_order_kind");
  if (kind === "night_cues" && group === "STANDARD_TMR" && day >= 7 && day <= 11) return;
  if (kind === "daily_quizzes" && group === "CONTROL" && day >= 8 && day <= 12) return;
  throw new StudyOrderError("order_not_supported");
}
function makeSnapshot({ startDate, timezone, group, day, localDate, kind, lectures }, options = {}) {
  validateEligibility(group, day, kind);
  if (!isTimezone(timezone)) throw new StudyOrderError("invalid_timezone");
  if (!Array.isArray(lectures) || lectures.length !== 5 ||
      lectures.some(l => !l || !Number.isInteger(l.position) || l.position < 1 || l.position > 5 ||
        !Number.isSafeInteger(l.lectureId) || l.lectureId < 1) ||
      new Set(lectures.map(l => l.position)).size !== 5 ||
      new Set(lectures.map(l => l.lectureId)).size !== 5) throw new StudyOrderError("invalid_lecture_mapping");
  const ordered = [...lectures].sort((a, b) => a.position - b.position);
  const catalog = options.catalog || learningCues;
  const assetExists = options.assetExists || (filename => fs.existsSync(path.join(audioDir, filename)));
  const mapping = ordered.map(l => {
    if (kind === "daily_quizzes") {
      if (!Number.isSafeInteger(l.quizId) || l.quizId < 1 || l.quizReady !== true) throw new StudyOrderError("invalid_quiz_metadata");
      return { position: l.position, lectureId: l.lectureId, quizId: l.quizId };
    }
    const cue = typeof l.cueId === "string" && Object.hasOwn(catalog, l.cueId) ? catalog[l.cueId] : null;
    if (!cue || typeof cue.filename !== "string" || path.basename(cue.filename) !== cue.filename || !assetExists(cue.filename))
      throw new StudyOrderError("invalid_cue_metadata");
    return { position: l.position, lectureId: l.lectureId, cueId: l.cueId, cueFilename: cue.filename };
  });
  if (kind === "night_cues" && (new Set(mapping.map(l => l.cueId)).size !== 5 || new Set(mapping.map(l => l.cueFilename)).size !== 5))
    throw new StudyOrderError("duplicate_cues");
  return { startDate, timezone, group, day, localDate, kind, protocolVersion: PROTOCOL_VERSION, mapping };
}
function validateStoredOrder(header, snapshot, items) {
  if (!isDeepStrictEqual(header.configuration_snapshot, snapshot) ||
      header.study_group !== snapshot.group ||
      header.protocol_version !== snapshot.protocolVersion ||
      header.local_date !== snapshot.localDate) throw new StudyOrderError("configuration_conflict");
  if (!Array.isArray(items) || items.length !== 5 ||
      items.some((v, i) => v.position !== i + 1) ||
      new Set(items.map(v => v.lectureId)).size !== 5 ||
      items.some(v => !snapshot.mapping.some(m => m.lectureId === v.lectureId &&
        (snapshot.kind === "night_cues" ? m.cueId === v.cueId && v.quizId == null :
          m.quizId === v.quizId && v.cueId == null)))) throw new StudyOrderError("corrupt_order");
  return items.map(v => v.lectureId);
}
function localDateFor(instant, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const value = type => parts.find(p => p.type === type).value;
  return `${value("year").padStart(4, "0")}-${value("month")}-${value("day")}`;
}
// The caller must pass the repository db adapter with getClient().
async function createOrGetStudyOrder({ userId, studyDay, kind, now }, db, options = {}) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new StudyOrderError("invalid_user");
  if (now == null || Number.isNaN(new Date(now).getTime())) throw new StudyOrderError("invalid_instant");
  const instant = new Date(now);
  for (let attempt = 0; attempt < 4; attempt++) {
    const client = await db.getClient();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      // The existing mapping-update endpoint locks the same participant row.
      const userResult = await client.query(
        "SELECT study_group, study_timezone, to_char(study_start_date, 'YYYY-MM-DD') AS start_date FROM users WHERE id=$1 FOR UPDATE", [userId]);
      if (!userResult.rows.length) throw new StudyOrderError("participant_not_found");
      const u = userResult.rows[0];
      const existing = await client.query("SELECT id, configuration_snapshot, study_group, protocol_version, to_char(local_plan_date, 'YYYY-MM-DD') AS local_date FROM study_orders WHERE user_id=$1 AND study_day=$2 AND order_kind=$3 AND protocol_version=$4", [userId, studyDay, kind, PROTOCOL_VERSION]);
      const mappings = await client.query(`SELECT m.sequence_position AS position, m.lecture_id AS "lectureId",
        q.id AS "quizId", lp.playlist_id AS "cueId",
        (q.id IS NOT NULL AND EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id=q.id)
         AND NOT EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id=q.id AND
           (NOT EXISTS (SELECT 1 FROM quiz_question_options o WHERE o.question_id=qq.id) OR
            (SELECT count(*) FROM quiz_question_options o WHERE o.question_id=qq.id AND o.is_correct) <> 1))) AS "quizReady"
        FROM participant_study_lectures m LEFT JOIN quizzes q ON q.lecture_id=m.lecture_id
        LEFT JOIN lecture_playlist lp ON lp.lecture_id=m.lecture_id
        WHERE m.user_id=$1 ORDER BY m.sequence_position`, [userId]);
      let snapshot;
      try {
        validateEligibility(u.study_group, studyDay, kind);
        if (!isTimezone(u.study_timezone) || !u.start_date) throw new StudyOrderError("invalid_study_configuration");
        const current = calculateStudyDay(u.start_date, u.study_timezone, instant);
        if (!existing.rows.length && (current.status !== "active" || current.studyDay !== studyDay)) throw new StudyOrderError("study_day_mismatch");
        snapshot = makeSnapshot({ startDate: u.start_date, timezone: u.study_timezone, group: u.study_group,
          day: studyDay, localDate: existing.rows.length
            ? new Date(Date.parse(u.start_date + "T00:00:00Z") + (studyDay - 1) * 86400000).toISOString().slice(0, 10)
            : localDateFor(instant, u.study_timezone), kind, lectures: mappings.rows }, options);
      } catch (err) {
        // Existing historical orders are never rewritten, including when config becomes invalid.
        if (existing.rows.length && (err instanceof StudyOrderError || err instanceof RangeError)) throw new StudyOrderError("configuration_conflict");
        throw err;
      }
      if (existing.rows.length) {
        const items = await client.query('SELECT position, lecture_id AS "lectureId", quiz_id AS "quizId", cue_id AS "cueId" FROM study_order_items WHERE order_id=$1 ORDER BY position', [existing.rows[0].id]);
        const lectureIds = validateStoredOrder(existing.rows[0], snapshot, items.rows);
        await client.query("COMMIT");
        return { orderId: existing.rows[0].id, kind, studyDay, localDate: snapshot.localDate, lectureIds, created: false };
      }
      const shuffled = shuffle(snapshot.mapping, options.randomInt);
      const inserted = await client.query(`INSERT INTO study_orders
        (user_id,study_day,order_kind,local_plan_date,study_group,protocol_version,configuration_snapshot)
        VALUES ($1,$2,$3,$4::date,$5,$6,$7::jsonb) RETURNING id`,
        [userId, studyDay, kind, snapshot.localDate, snapshot.group, PROTOCOL_VERSION, JSON.stringify(snapshot)]);
      const id = inserted.rows[0].id;
      for (const [i, l] of shuffled.entries()) {
        await client.query("INSERT INTO study_order_items (order_id,position,lecture_id,quiz_id,cue_id) VALUES ($1,$2,$3,$4,$5)",
          [id, i + 1, l.lectureId, l.quizId ?? null, l.cueId ?? null]);
      }
      await client.query("COMMIT");
      return { orderId: id, kind, studyDay, localDate: snapshot.localDate, lectureIds: shuffled.map(l => l.lectureId), created: true };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      const retryable = err.code === "40001" || err.code === "40P01" ||
        (err.code === "23505" && ["study_orders_user_id_study_day_order_kind_key", "study_orders_protocol_day_kind_key"].includes(err.constraint));
      if (retryable && attempt < 3) continue;
      throw err;
    } finally { client.release(); }
  }
}
function schedulerOrderInput(order) {
  if (order.kind === "night_cues") return { cueOrder: [...order.lectureIds] };
  if (order.kind === "daily_quizzes") return { quizOrder: [...order.lectureIds] };
  throw new StudyOrderError("invalid_order_kind");
}
module.exports = { PROTOCOL_VERSION, StudyOrderError, shuffle, validateEligibility, makeSnapshot, validateStoredOrder, createOrGetStudyOrder, schedulerOrderInput };
