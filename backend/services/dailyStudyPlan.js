const { calculateStudyDay, isStudyGroup, isTimezone } = require("../utils/study");

// Inputs: five { position, lectureId, quizId, cueId } entries and optional
// already-persisted orders as lecture-ID arrays. No I/O or randomization.
function dailyStudyPlan({ startDate, timezone, group, lectures, now, cueOrder = null, quizOrder = null, protocolVersion = "legacy" }) {
  if (protocolVersion === "ureca-12-day-v2") return revisedPlan({ startDate, timezone, group, lectures, now });
  if (protocolVersion !== "legacy") throw new RangeError("Unsupported protocol version");
  if (now == null || Number.isNaN(new Date(now).getTime())) throw new RangeError("A valid current instant is required");
  const instant = new Date(now), issues = [];
  const validZone = isTimezone(timezone);
  if (!validZone) issues.push("invalid_timezone");
  if (!isStudyGroup(group)) issues.push(group === "TMR" || group == null ? "group_assignment_required" : "invalid_group");
  let localDate = null;
  let day = { status: "not_configured", studyDay: null };
  if (validZone) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(instant);
    const part = type => parts.find(p => p.type === type).value;
    localDate = `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
    try { day = calculateStudyDay(startDate, timezone, instant); }
    catch { issues.push("invalid_start_date"); }
  }
  if (startDate == null) issues.push("start_date_required");
  const validMappings = Array.isArray(lectures) && lectures.length === 5 &&
    lectures.every(l => l && Number.isInteger(l.position) && l.position >= 1 && l.position <= 5 &&
      Number.isSafeInteger(l.lectureId) && l.lectureId > 0) &&
    new Set(lectures.map(l => l.position)).size === 5 &&
    new Set(lectures.map(l => l.lectureId)).size === 5;
  if (!validMappings) issues.push("lecture_mapping_incomplete");
  const ordered = validMappings ? [...lectures].sort((a, b) => a.position - b.position) : [];
  const lectureAt = p => ordered[p - 1];
  const hasQuiz = l => Number.isSafeInteger(l.quizId) && l.quizId > 0;
  const hasCue = l => typeof l.cueId === "string" && l.cueId.trim().length > 0;
  const validOrder = order => Array.isArray(order) && order.length === 5 &&
    new Set(order).size === 5 && ordered.every(l => order.includes(l.lectureId));
  const quizItem = l => ({ position: l.position, lectureId: l.lectureId, quizId: l.quizId });
  const cueItem = l => ({ position: l.position, lectureId: l.lectureId, cueId: l.cueId });
  const itemForId = id => ordered.find(l => l.lectureId === id);
  const notRequired = () => ({ required: false, status: "not_required", items: [] });
  const plan = {
    study: { status: day.status, studyDay: day.studyDay, localDate, timezone: timezone ?? null, group: group ?? null },
    configuration: { status: "ready", issues },
    video: { required: false, status: "not_required", item: null },
    preSleepQuizzes: notRequired(), postSleepQuizzes: notRequired(), dailyQuizzes: notRequired(),
    nightAudio: { required: false, type: "none", status: "not_required", cues: [] }
  };
  if (day.status === "active") {
    const n = day.studyDay;
    if (n <= 5) {
      plan.video = { required: true, status: "pending_configuration", item: null };
      plan.preSleepQuizzes = { required: true, status: "pending_configuration", items: null };
    }
    if (n >= 2 && n <= 6) plan.postSleepQuizzes = { required: true, status: "pending_configuration", items: null };
    if (n >= 8) plan.dailyQuizzes = { required: true, status: "pending_configuration", items: null };
    if (n <= 5 || (n >= 7 && n <= 11)) {
      plan.nightAudio = { required: true, type: isStudyGroup(group) ? (group === "CONTROL" ? "white_noise" : "music") : "pending_group", status: "pending_configuration", cues: null };
    }
    if (validMappings) {
      const qs = n <= 5 ? [n, ...(n >= 2 ? [n - 1] : [])] : n === 6 ? [5] : n >= 8 ? [1, 2, 3, 4, 5] : [];
      if (qs.some(p => !hasQuiz(lectureAt(p)))) issues.push("quiz_metadata_missing");
      if (isStudyGroup(group) && group !== "CONTROL" && plan.nightAudio.required) {
        const cs = n <= 5 ? [n] : [1, 2, 3, 4, 5];
        if (cs.some(p => !hasCue(lectureAt(p)))) issues.push("cue_metadata_missing");
      }
    }
    if (issues.length === 0) {
      if (n <= 5) {
        const current = lectureAt(n);
        plan.video = { required: true, status: "ready", item: { position: n, lectureId: current.lectureId } };
        plan.preSleepQuizzes = { required: true, status: "ready", items: [quizItem(current)] };
      }
      if (n >= 2 && n <= 6) plan.postSleepQuizzes = { required: true, status: "ready", items: [quizItem(lectureAt(n - 1))] };
      if (n >= 8) {
        if (group !== "CONTROL") plan.dailyQuizzes = { required: true, status: "previous_night_policy_pending", items: null };
        else if (quizOrder == null) plan.dailyQuizzes = { required: true, status: "persisted_order_required", items: null };
        else if (!validOrder(quizOrder)) {
          issues.push("invalid_quiz_order");
          plan.dailyQuizzes = { required: true, status: "invalid_order", items: null };
        } else plan.dailyQuizzes = { required: true, status: "ready", items: quizOrder.map(id => quizItem(itemForId(id))) };
      }
      if (plan.nightAudio.required) {
        if (group === "CONTROL") plan.nightAudio = { required: true, type: "white_noise", status: "ready", cues: [] };
        else if (n <= 5) plan.nightAudio = { required: true, type: "music", status: "ready", cues: [cueItem(lectureAt(n))] };
        else if (group === "ADAPTIVE_TMR") plan.nightAudio = { required: true, type: "music", status: "adaptive_order_pending", cues: null };
        else if (cueOrder == null) plan.nightAudio = { required: true, type: "music", status: "persisted_order_required", cues: null };
        else if (!validOrder(cueOrder)) {
          issues.push("invalid_cue_order");
          plan.nightAudio = { required: true, type: "music", status: "invalid_order", cues: null };
        } else plan.nightAudio = { required: true, type: "music", status: "ready", cues: cueOrder.map(id => cueItem(itemForId(id))) };
      }
    }
  }
  // Counts describe the protocol even when an executable order is pending.
  plan.preSleepQuizzes.requiredCount = plan.preSleepQuizzes.required ? 1 : 0;
  plan.postSleepQuizzes.requiredCount = plan.postSleepQuizzes.required ? 1 : 0;
  plan.dailyQuizzes.requiredCount = plan.dailyQuizzes.required ? 5 : 0;
  plan.nightAudio.cueCount = plan.nightAudio.type === "music"
    ? (day.studyDay <= 5 ? 1 : 5)
    : plan.nightAudio.type === "pending_group" ? null : 0;
  plan.configuration.status = issues.length ? "incomplete" : "ready";
  return plan;
}
// The revised schedule is displayable only; music playback remains blocked until
// its nightly plan and order have been persisted and authenticated.
function revisedPlan(args) {
  const { VERSION, schedule } = require('./revisedProtocol');
  const plan = dailyStudyPlan({ ...args, protocolVersion: 'legacy' });
  plan.study.protocolVersion = VERSION;
  plan.configuration.issues = plan.configuration.issues.filter(i => i !== 'quiz_metadata_missing' && i !== 'cue_metadata_missing' && i !== 'invalid_quiz_order' && i !== 'invalid_cue_order');
  const issues = plan.configuration.issues;
  const none = () => ({ required: false, status: 'not_required', items: [], requiredCount: 0 });
  plan.video = { required: false, status: 'not_required', item: null };
  plan.preSleepQuizzes = none(); plan.postSleepQuizzes = none(); plan.dailyQuizzes = none();
  plan.nightAudio = { required: false, type: 'none', status: 'not_required', cues: [], cueCount: 0 };
  if (plan.study.status !== 'active') { plan.configuration.status = issues.length ? 'incomplete' : 'ready'; return plan; }
  const definition = schedule(plan.study.studyDay);
  const ordered = Array.isArray(args.lectures) && args.lectures.length === 5 ? [...args.lectures].sort((a,b)=>a.position-b.position) : [];
  const at = n => ordered.find(x=>x.position===n);
  const quiz = n => {
    if (n == null) return none();
    const l=at(n), ok=l && Number.isSafeInteger(l.quizId) && l.quizId > 0;
    if (!ok && !issues.includes('quiz_metadata_missing')) issues.push('quiz_metadata_missing');
    return { required:true, status:ok?'ready':'pending_configuration', items:ok?[{position:n,lectureId:l.lectureId,quizId:l.quizId}]:null, requiredCount:1 };
  };
  if (definition.video != null) {
    const l=at(definition.video);
    plan.video={required:true,status:l?'ready':'pending_configuration',item:l?{position:l.position,lectureId:l.lectureId}:null};
  }
  plan.preSleepQuizzes=quiz(definition.preSleepQuiz);
  plan.postSleepQuizzes=quiz(definition.firstPostSleepQuiz);
  plan.dailyQuizzes=quiz(definition.delayedPostSleepQuiz);
  if (definition.whiteNoise) {
    const isControl=args.group==='CONTROL';
    const eligible=definition.eligibleCues.map(at);
    if (!isControl && eligible.some(l=>!l || typeof l.cueId!=='string' || !l.cueId.trim())) issues.push('cue_metadata_missing');
    plan.nightAudio={required:true,type:isControl?'white_noise':isStudyGroup(args.group)?'music':'pending_group',
      status:'persisted_plan_required',cues:null,cueCount:isControl?0:eligible.length};
  }
  plan.configuration.status=issues.length?'incomplete':'ready';
  if (issues.length) {
    if (plan.video.required) { plan.video.status='pending_configuration'; plan.video.item=null; }
    for (const name of ['preSleepQuizzes','postSleepQuizzes','dailyQuizzes']) {
      if (plan[name].required) { plan[name].status='pending_configuration'; plan[name].items=null; }
    }
    if (plan.nightAudio.required) plan.nightAudio.status='pending_configuration';
  }
  return plan;
}
module.exports = { dailyStudyPlan };

