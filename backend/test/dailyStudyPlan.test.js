const test = require("node:test");
const assert = require("node:assert/strict");
const { dailyStudyPlan } = require("../services/dailyStudyPlan");
const lectures = [44, 12, 80, 6, 73].map((lectureId, i) => ({
  position: i + 1, lectureId, quizId: i + 101, cueId: `cue-${i + 1}`
}));
const input = { startDate: "2026-01-01", timezone: "UTC", group: "CONTROL", lectures, now: "2026-01-01T12:00:00Z" };
const atDay = (group, day, extra = {}) => dailyStudyPlan({
  ...input, group, now: new Date(Date.UTC(2026, 0, day, 12)), ...extra
});
const ids = lectures.map(l => l.lectureId);

for (const group of ["CONTROL", "STANDARD_TMR", "ADAPTIVE_TMR"]) {
  for (let day = 1; day <= 12; day++) {
    test(`${group} day ${day}`, () => {
      const plan = atDay(group, day, { lectures: [...lectures].reverse() });
      assert.equal(plan.study.studyDay, day);
      assert.equal(plan.study.status, "active");
      assert.equal(plan.video.required, day <= 5);
      assert.equal(plan.preSleepQuizzes.required, day <= 5);
      assert.equal(plan.postSleepQuizzes.required, day >= 2 && day <= 6);
      assert.equal(plan.dailyQuizzes.required, day >= 8);
      const night = day <= 5 || (day >= 7 && day <= 11);
      assert.equal(plan.nightAudio.required, night);
      if (day <= 5) {
        assert.equal(plan.video.item.lectureId, ids[day - 1]);
        assert.equal(plan.preSleepQuizzes.items[0].lectureId, ids[day - 1]);
        if (group !== "CONTROL") assert.deepEqual(plan.nightAudio.cues.map(c => c.lectureId), [ids[day - 1]]);
      }
      if (day >= 2 && day <= 6) assert.equal(plan.postSleepQuizzes.items[0].lectureId, ids[day - 2]);
      if (day === 7) assert.equal(plan.video.required || plan.preSleepQuizzes.required || plan.postSleepQuizzes.required || plan.dailyQuizzes.required, false);
      if (day >= 8) {
        assert.equal(plan.dailyQuizzes.requiredCount, 5);
        assert.equal(plan.dailyQuizzes.items, null);
        assert.equal(plan.dailyQuizzes.status, group === "CONTROL" ? "persisted_order_required" : "previous_night_policy_pending");
      }
      if (night && group !== "CONTROL") assert.equal(plan.nightAudio.cueCount, day <= 5 ? 1 : 5);
      if (night && group === "CONTROL") assert.equal(plan.nightAudio.type, "white_noise");
      if (day >= 7 && day <= 11 && group === "STANDARD_TMR") assert.equal(plan.nightAudio.status, "persisted_order_required");
      if (day >= 7 && day <= 11 && group === "ADAPTIVE_TMR") assert.equal(plan.nightAudio.status, "adaptive_order_pending");
      if (day === 6 || day === 12) assert.deepEqual(plan.nightAudio, { required: false, type: "none", status: "not_required", cues: [], cueCount: 0 });
    });
  }
}

test("persisted orders are consumed unchanged; invalid orders are rejected", () => {
  const reversed = [...ids].reverse();
  assert.deepEqual(atDay("CONTROL", 8, { quizOrder: reversed }).dailyQuizzes.items.map(q => q.lectureId), reversed);
  assert.deepEqual(atDay("STANDARD_TMR", 7, { cueOrder: reversed }).nightAudio.cues.map(c => c.lectureId), reversed);
  assert.equal(atDay("STANDARD_TMR", 7, { cueOrder: [ids[0], ids[0], ...ids.slice(2)] }).nightAudio.status, "invalid_order");
  assert.equal(atDay("CONTROL", 12, { quizOrder: ids.slice(0, 4) }).dailyQuizzes.status, "invalid_order");
  assert.equal(atDay("ADAPTIVE_TMR", 7, { cueOrder: reversed }).nightAudio.status, "adaptive_order_pending");
  assert.equal(atDay("STANDARD_TMR", 8, { quizOrder: reversed }).dailyQuizzes.status, "previous_night_policy_pending");
});

test("participant local date boundaries use the same instant as study day", () => {
  const cases = [
    ["Asia/Singapore", "2025-12-31T15:59:59Z", "2025-12-31", 0],
    ["Asia/Singapore", "2025-12-31T16:00:00Z", "2026-01-01", 1],
    ["UTC", "2025-12-31T23:59:59Z", "2025-12-31", 0],
    ["UTC", "2026-01-01T00:00:00Z", "2026-01-01", 1],
    ["America/New_York", "2026-03-09T03:59:59Z", "2026-03-08", 1],
    ["America/New_York", "2026-03-09T04:00:00Z", "2026-03-09", 2]
  ];
  for (const [timezone, now, localDate, day] of cases) {
    const plan = dailyStudyPlan({ ...input, startDate: timezone === "America/New_York" ? "2026-03-08" : input.startDate, timezone, now });
    assert.equal(plan.study.localDate, localDate);
    assert.equal(plan.study.studyDay, day);
  }
});

test("incomplete configuration fails closed and retains required activities", () => {
  for (const [override, issue] of [
    [{startDate: null}, "start_date_required"], [{startDate: "2026-02-30"}, "invalid_start_date"],
    [{timezone: "not/a-zone"}, "invalid_timezone"], [{group: null}, "group_assignment_required"],
    [{group: "TMR"}, "group_assignment_required"], [{group: "OTHER"}, "invalid_group"],
    [{lectures: lectures.slice(0, 4)}, "lecture_mapping_incomplete"],
    [{lectures: lectures.map((l, i) => i === 0 ? {...l, quizId: null} : l)}, "quiz_metadata_missing"],
    [{group: "STANDARD_TMR", lectures: lectures.map((l, i) => i === 0 ? {...l, cueId: null} : l)}, "cue_metadata_missing"]
  ]) {
    const p = dailyStudyPlan({ ...input, ...override });
    assert.equal(p.configuration.status, "incomplete", issue);
    assert.ok(p.configuration.issues.includes(issue), issue);
    assert.notEqual(p.nightAudio.status, "ready", issue);
  }
  const noMapping = dailyStudyPlan({ ...input, lectures: [] });
  assert.equal(noMapping.video.required, true);
  assert.equal(noMapping.video.item, null);
  assert.equal(noMapping.preSleepQuizzes.items, null);
  assert.throws(() => dailyStudyPlan({ ...input, now: null }), RangeError);
});

test("before-start and completed studies have no scheduled activities", () => {
  for (const [now, status] of [["2025-12-31T12:00:00Z", "before_start"], ["2026-01-13T12:00:00Z", "completed"]]) {
    const p = dailyStudyPlan({ ...input, now });
    assert.equal(p.study.status, status);
    assert.equal(p.video.required, false);
    assert.equal(p.dailyQuizzes.required, false);
    assert.equal(p.nightAudio.required, false);
  }
});