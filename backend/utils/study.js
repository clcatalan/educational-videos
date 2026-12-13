const GROUPS = Object.freeze({ CONTROL: 0, ADAPTIVE_TMR: 1, STANDARD_TMR: 2 });
const LEGACY_GROUP = "TMR";
const DEFAULT_TIMEZONE = "Asia/Singapore";
const STUDY_LENGTH = 12;

function isStudyGroup(value, { allowLegacy = false } = {}) {
  return Object.hasOwn(GROUPS, value) || (allowLegacy && value === LEGACY_GROUP);
}

function isTimezone(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

function dateParts(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(0, 0, 0, 0);
  if (year < 1 || d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.getTime();
}

function calculateStudyDay(startDate, timezone = DEFAULT_TIMEZONE, now = new Date()) {
  if (startDate == null) return { status: "not_configured", studyDay: null };
  const start = dateParts(startDate);
  if (start === null) throw new RangeError("Invalid study start date");
  if (!isTimezone(timezone)) throw new RangeError("Invalid study timezone");
  const instant = new Date(now);
  if (Number.isNaN(instant.getTime())) throw new RangeError("Invalid current time");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(instant);
  const get = type => parts.find(part => part.type === type).value;
  const localDate = `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}`;
  const day = Math.floor((dateParts(localDate) - start) / 86400000) + 1;
  return {
    status: day < 1 ? "before_start" : day > STUDY_LENGTH ? "completed" : "active",
    studyDay: day
  };
}

function validateLectureSequence(lectureIds) {
  return Array.isArray(lectureIds) && lectureIds.length === 5 &&
    lectureIds.every(id => Number.isSafeInteger(id) && id > 0) &&
    new Set(lectureIds).size === 5;
}
module.exports = { GROUPS, LEGACY_GROUP, DEFAULT_TIMEZONE, STUDY_LENGTH, isStudyGroup, isTimezone, calculateStudyDay, validateLectureSequence };
