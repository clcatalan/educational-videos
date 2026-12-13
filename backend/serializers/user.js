const { calculateStudyDay, DEFAULT_TIMEZONE } = require("../utils/study");

const toUser = row => {
  // Participant queries return DATE as text, preserving its calendar value.
  const startDate = row.study_start_date ?? null;
  if (startDate !== null && typeof startDate !== "string") {
    throw new TypeError("study_start_date must be a calendar date string");
  }
  const timezone = row.study_timezone ?? DEFAULT_TIMEZONE;
  const study = calculateStudyDay(startDate, timezone);
  return {
    id: row.id,
    username: row.username,
    preferredLectureIds: row.preferred_lecture_ids,
    preferencesSet: row.preferences_set,
    isAdmin: row.is_admin,
    studyGroup: row.study_group,
    studyStartDate: startDate,
    studyTimezone: timezone,
    studyStatus: study.status,
    studyDay: study.studyDay,
  };
};
module.exports = { toUser };


