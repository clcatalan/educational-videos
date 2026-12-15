const express = require("express");
const db = require("../db");
const { isStudyGroup, isTimezone, calculateStudyDay, validateLectureSequence } = require("../utils/study");
const { toUser } = require("../serializers/user");

const router = express.Router();

/*
Identifies the caller via the x-user-id header and confirms they are
an admin. This app has no session/token auth yet, so this is the same
trust level as the rest of the login system - good enough for this
demo, not for a real deployment.
*/
async function requireAdmin(req, res, next) {
  const userId = req.header("x-user-id");

  if (!userId) {
    return res.status(401).json({ message: "x-user-id header is required" });
  }

  const result = await db.query("SELECT is_admin FROM users WHERE id = $1", [userId]);

  if (result.rows.length === 0 || !result.rows[0].is_admin) {
    return res.status(403).json({ message: "Admin access required" });
  }

  next();
}

/*
Lists every user along with their lecture preferences and watch history,
for the admin portal.
*/
router.get("/users", requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        u.id,
        u.username,
        u.is_admin,
        u.preferred_lecture_ids,
        u.preferences_set,
        u.created_at,
        COALESCE(
          json_agg(
            json_build_object('id', l.id, 'title', l.title, 'watchedAt', w.watched_at)
            ORDER BY w.watched_at DESC
          ) FILTER (WHERE l.id IS NOT NULL),
          '[]'
        ) AS watched_lectures
      FROM users u
      LEFT JOIN watched_lectures w ON w.user_id = u.id
      LEFT JOIN lectures l ON l.id = w.lecture_id
      GROUP BY u.id
      ORDER BY u.id
    `);

    res.json(result.rows.map(row => ({
      id: row.id,
      username: row.username,
      isAdmin: row.is_admin,
      preferredLectureIds: row.preferred_lecture_ids,
      preferencesSet: row.preferences_set,
      createdAt: row.created_at,
      watchedLectures: row.watched_lectures,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch users" });
  }
});

/*
Whether every lecture is unlocked regardless of its scheduled date.
When false, each lecture's available_on date is enforced.
*/
router.get("/settings/schedule", requireAdmin, async (req, res) => {
  try {
    const result = await db.query("SELECT all_lectures_unlocked FROM app_settings WHERE id = 1");
    res.json({ allLecturesUnlocked: result.rows[0]?.all_lectures_unlocked ?? false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch schedule settings" });
  }
});

router.put("/settings/schedule", requireAdmin, async (req, res) => {
  const { allLecturesUnlocked } = req.body;

  if (typeof allLecturesUnlocked !== "boolean") {
    return res.status(400).json({ message: "allLecturesUnlocked must be a boolean" });
  }

  try {
    const result = await db.query(
      `INSERT INTO app_settings (id, all_lectures_unlocked) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET all_lectures_unlocked = EXCLUDED.all_lectures_unlocked
       RETURNING all_lectures_unlocked`,
      [allLecturesUnlocked]
    );
    res.json({ allLecturesUnlocked: result.rows[0].all_lectures_unlocked });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to save schedule settings" });
  }
});

/*
Set the single day a lecture can be watched ("YYYY-MM-DD"), or null to
make it watchable any day. Applies to every participant.
*/
router.put("/lectures/:lectureId/schedule", requireAdmin, async (req, res) => {
  const { lectureId } = req.params;
  const { availableOn } = req.body;

  if (availableOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(availableOn ?? "")) {
    return res.status(400).json({ message: "availableOn must be a YYYY-MM-DD date or null" });
  }

  try {
    const result = await db.query(
      `UPDATE lectures SET available_on = $1::date WHERE id = $2
       RETURNING to_char(available_on, 'YYYY-MM-DD') AS available_on`,
      [availableOn, lectureId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Lecture not found" });
    }

    res.json({ lectureId: Number(lectureId), availableOn: result.rows[0].available_on });
  } catch (err) {
    // 22008 = date out of range, e.g. 2026-02-30
    if (err.code === "22008") {
      return res.status(400).json({ message: "That date doesn't exist" });
    }
    console.error(err);
    res.status(500).json({ message: "Failed to save lecture schedule" });
  }
});

/*
Summary of quiz-link status per lecture, for the admin quiz picker.
Lectures with no quizzes row at all are simply absent from this list;
the admin frontend treats absence as "no link" after joining against
GET /api/lectures.
*/
router.get("/quizzes", requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`SELECT lecture_id, link FROM quizzes`);

    res.json(result.rows.map(row => ({
      lectureId: row.lecture_id,
      link: row.link,
    })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch quizzes" });
  }
});

/*
The current quiz link for one lecture, for pre-filling the "add quiz
link" modal.
*/
router.get("/quizzes/:lectureId", requireAdmin, async (req, res) => {
  try {
    const { lectureId } = req.params;
    const result = await db.query("SELECT link FROM quizzes WHERE lecture_id = $1", [lectureId]);
    res.json({ lectureId: Number(lectureId), link: result.rows[0]?.link ?? null });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch quiz" });
  }
});

/*
Saves the quiz link for a lecture. Creates the parent quizzes row on
first save.
*/
router.put("/quizzes/:lectureId", requireAdmin, async (req, res) => {
  const { lectureId } = req.params;
  const { link } = req.body;

  if (!link || !link.trim()) {
    return res.status(400).json({ message: "A quiz link is required" });
  }

  try {
    const lectureResult = await db.query("SELECT id FROM lectures WHERE id = $1", [lectureId]);
    if (lectureResult.rows.length === 0) {
      return res.status(404).json({ message: "Lecture not found" });
    }

    const result = await db.query(
      `INSERT INTO quizzes (lecture_id, link) VALUES ($1, $2)
       ON CONFLICT (lecture_id) DO UPDATE SET link = $2, updated_at = NOW()
       RETURNING link`,
      [lectureId, link.trim()]
    );

    res.json({ lectureId: Number(lectureId), link: result.rows[0].link });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to save quiz" });
  }
});

/* Explicit study assignment; legacy TMR remains unchanged unless a new group is supplied. */
router.patch("/users/:id/study", requireAdmin, async (req, res) => {
  const { studyGroup, studyStartDate, studyTimezone } = req.body;
  if (studyGroup === undefined && studyStartDate === undefined && studyTimezone === undefined)
    return res.status(400).json({ message: "No study fields supplied" });
  if (studyGroup !== undefined && studyGroup !== null && !isStudyGroup(studyGroup))
    return res.status(400).json({ message: "Invalid study group" });
  if (studyTimezone !== undefined && !isTimezone(studyTimezone))
    return res.status(400).json({ message: "Invalid study timezone" });
  if (studyStartDate !== undefined && studyStartDate !== null) {
    try { calculateStudyDay(studyStartDate, studyTimezone || "Asia/Singapore"); }
    catch { return res.status(400).json({ message: "Invalid study start date" }); }
  }
  const fields = [], values = [];
  for (const [column, value] of [["study_group", studyGroup], ["study_start_date", studyStartDate], ["study_timezone", studyTimezone]]) {
    if (value !== undefined) { values.push(value); fields.push(`${column} = $${values.length}`); }
  }
  values.push(req.params.id);
  try {
    const result = await db.query(`UPDATE users SET ${fields.join(", ")} WHERE id = $${values.length} RETURNING *, to_char(study_start_date, 'YYYY-MM-DD') AS study_start_date`, values);
    if (!result.rows.length) return res.status(404).json({ message: "User not found" });
    return res.json({ user: toUser(result.rows[0]) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Failed to update study assignment" });
  }
});

router.get("/users/:id/study-lectures", requireAdmin, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT sequence_position AS position, lecture_id AS \"lectureId\" FROM participant_study_lectures WHERE user_id = $1 ORDER BY sequence_position",
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch study lectures" });
  }
});

router.put("/users/:id/study-lectures", requireAdmin, async (req, res) => {
  const { lectureIds } = req.body;
  if (!validateLectureSequence(lectureIds))
    return res.status(400).json({ message: "lectureIds must contain five distinct positive integer IDs in V1–V5 order" });
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const user = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [req.params.id]);
    if (!user.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "User not found" });
    }
    const lectures = await client.query("SELECT id FROM lectures WHERE id = ANY($1::int[])", [lectureIds]);
    if (lectures.rows.length !== 5) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "All lectures must exist" });
    }
    await client.query("DELETE FROM participant_study_lectures WHERE user_id = $1", [req.params.id]);
    for (const [index, lectureId] of lectureIds.entries())
      await client.query("INSERT INTO participant_study_lectures (user_id, lecture_id, sequence_position) VALUES ($1, $2, $3)", [req.params.id, lectureId, index + 1]);
    await client.query("COMMIT");
    return res.json({ lectureIds });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    return res.status(500).json({ message: "Failed to assign study lectures" });
  } finally { client.release(); }
});

module.exports = router;

