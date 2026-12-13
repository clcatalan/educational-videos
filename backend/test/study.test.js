const test = require("node:test");
const assert = require("node:assert/strict");
const { GROUPS, isStudyGroup, calculateStudyDay, validateLectureSequence, isTimezone } = require("../utils/study");
const { toUser } = require("../serializers/user");

test("three explicit groups and legacy TMR compatibility", () => {
  assert.deepEqual(GROUPS, { CONTROL: 0, ADAPTIVE_TMR: 1, STANDARD_TMR: 2 });
  for (const group of Object.keys(GROUPS)) assert.equal(isStudyGroup(group), true);
  assert.equal(isStudyGroup("TMR"), false);
  assert.equal(isStudyGroup("TMR", { allowLegacy: true }), true);
  assert.equal(toUser({ study_group: "TMR" }).studyGroup, "TMR");
  assert.equal(isStudyGroup("other"), false);
});
test("study day boundaries and absent date", () => {
  assert.deepEqual(calculateStudyDay(null), { status: "not_configured", studyDay: null });
  const day = date => calculateStudyDay("2026-01-02", "Asia/Singapore", new Date(date));
  assert.deepEqual(day("2026-01-01T12:00:00Z"), { status: "before_start", studyDay: 0 });
  assert.deepEqual(day("2026-01-01T16:00:00Z"), { status: "active", studyDay: 1 });
  assert.deepEqual(day("2026-01-13T15:59:59Z"), { status: "active", studyDay: 12 });
  assert.deepEqual(day("2026-01-13T16:00:00Z"), { status: "completed", studyDay: 13 });
});
test("local dates across DST and invalid input", () => {
  assert.equal(calculateStudyDay("2026-03-08", "America/New_York", "2026-03-09T04:00:00Z").studyDay, 2);
  assert.equal(calculateStudyDay("2026-03-08", "America/New_York", "2026-03-09T03:59:59Z").studyDay, 1);
  assert.throws(() => calculateStudyDay("2026-02-30", "Asia/Singapore"), RangeError);
  assert.throws(() => calculateStudyDay("2026-01-01", "invalid/timezone"), RangeError);
  assert.equal(isTimezone("Asia/Singapore"), true);
});
test("lecture sequence requires five distinct positive integer IDs", () => {
  assert.equal(validateLectureSequence([1, 2, 3, 4, 5]), true);
  for (const value of [[1, 2, 3, 4], [1, 2, 3, 4, 4], [0, 2, 3, 4, 5], ["1", 2, 3, 4, 5], null]) {
    assert.equal(validateLectureSequence(value), false);
  }
});

test("participant calendar dates are stable in Singapore and UTC", () => {
  const { execFileSync } = require("node:child_process");
  const code = `
    const assert = require("node:assert/strict");
    const { toUser } = require("./serializers/user");
    const { calculateStudyDay } = require("./utils/study");
    const { types } = require("pg");
    for (const date of ["2026-01-01", "2026-12-31"]) {
      const user = toUser({ study_start_date: date, study_timezone: "Asia/Singapore", study_group: "TMR" });
      assert.equal(user.studyStartDate, date);
      assert.equal(user.studyGroup, "TMR");
    }
    assert.deepEqual(calculateStudyDay("2026-01-01", "Asia/Singapore", "2025-12-31T15:59:59Z"), {status:"before_start",studyDay:0});
    assert.deepEqual(calculateStudyDay("2026-01-01", "Asia/Singapore", "2025-12-31T16:00:00Z"), {status:"active",studyDay:1});
    assert.deepEqual(calculateStudyDay("2026-01-01", "UTC", "2025-12-31T23:59:59Z"), {status:"before_start",studyDay:0});
    assert.deepEqual(calculateStudyDay("2026-01-01", "UTC", "2026-01-01T00:00:00Z"), {status:"active",studyDay:1});
    assert.throws(() => toUser({study_start_date: new Date()}), TypeError);
    assert.ok(types.getTypeParser(1184)("2026-01-01 00:00:00+00") instanceof Date);
  `;
  for (const tz of ["Asia/Singapore", "UTC"]) {
    execFileSync(process.execPath, ["-e", code], { cwd: require("node:path").join(__dirname, ".."), env: { ...process.env, TZ: tz } });
  }
});
