const express = require("express");
const { readStudyPlan } = require("../db/studyPlans");
const { createOrGetStudyOrder } = require("../db/studyOrders");
const { createOrGetRevisedOrder } = require("../db/revisedOrders");

// Deliberately not mounted by server.js. The embedding application must supply
// an actual verified-identity function; tests inject one without HTTP headers.
function createStudyPlanRouter({ db, verifyPrincipal, clock = () => new Date(),
  readPlan = readStudyPlan, createOrder = createOrGetStudyOrder, createRevisedOrder = createOrGetRevisedOrder } = {}) {
  if (!db || typeof db.getClient !== "function" || typeof verifyPrincipal !== "function" || typeof clock !== "function")
    throw new TypeError("Database and verified-principal provider are required");
  const router = express.Router();
  router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use("/:id", async (req, res, next) => {
    try {
      const principal = await verifyPrincipal(req);
      if (!principal || !Number.isSafeInteger(principal.userId) || principal.userId <= 0)
        return res.status(401).json({ message: "Authentication required" });
      const id = Number(req.params.id);
      if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id <= 0)
        return res.status(400).json({ message: "Invalid participant ID" });
      if (principal.userId !== id && principal.isAdmin !== true)
        return res.status(403).json({ message: "Access denied" });
      res.locals.studyParticipantId = id;
      next();
    } catch { res.status(500).json({ message: "Unable to authenticate request" }); }
  });
  router.get("/:id/study-plan", async (req, res) => {
    try {
      const now = clock();
      const plan = await readPlan(res.locals.studyParticipantId, now, db);
      if (!plan) return res.status(404).json({ message: "Participant not found" });
      return res.json(plan);
    } catch { return res.status(500).json({ message: "Unable to load study plan" }); }
  });
  router.post("/:id/study-orders", async (req, res) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) ||
        Object.keys(req.body).length !== 1 || !Object.hasOwn(req.body, "kind") ||
        !["daily_quizzes", "night_cues"].includes(req.body.kind))
      return res.status(400).json({ message: "Provide only a valid order kind" });
    try {
      const now = clock();
      const id = res.locals.studyParticipantId;
      const plan = await readPlan(id, now, db);
      if (!plan) return res.status(404).json({ message: "Participant not found" });
      // The revised baseline order is independent of the unapproved playback policy.
      if (plan.study.protocolVersion === 'ureca-12-day-v2') {
        if (plan.study.status !== 'active' || plan.configuration.status !== 'ready' ||
            plan.study.group !== 'STANDARD_TMR' || req.body.kind !== 'night_cues' ||
            !plan.nightAudio?.required)
          return res.status(409).json({ message: 'Revised order is not available', code: 'order_not_supported' });
        const order = await createRevisedOrder({userId:id,studyDay:plan.study.studyDay,now},db);
        return res.status(order.created ? 201 : 200).json({...order,playbackAuthorized:false});
      }
      if (plan.study.status !== "active" || plan.configuration.status !== "ready")
        return res.status(409).json({ message: "Study configuration is not ready", code: "configuration_not_ready" });
      const order = await createOrder({ userId: id, studyDay: plan.study.studyDay, kind: req.body.kind, now }, db);
      return res.status(order.created ? 201 : 200).json(order);
    } catch (err) {
      const conflicts = ["order_not_supported", "configuration_conflict", "study_day_mismatch", "invalid_study_configuration",
        "invalid_timezone", "invalid_lecture_mapping", "invalid_quiz_metadata", "invalid_cue_metadata", "duplicate_cues", "corrupt_order"];
      if (conflicts.includes(err.code)) return res.status(409).json({ message: "Study order cannot be created", code: err.code });
      if (err.code === "participant_not_found") return res.status(404).json({ message: "Participant not found" });
      return res.status(500).json({ message: "Unable to create study order" });
    }
  });
  return router;
}
module.exports = { createStudyPlanRouter };
