// Pure protocol definition. Activation requires an explicit persisted protocol version.
const VERSION = 'ureca-12-day-v2';
function schedule(day) {
  if (!Number.isInteger(day) || day < 1 || day > 12) throw new RangeError('Invalid study day');
  return {
    protocolVersion: VERSION,
    video: day <= 5 ? day : null,
    preSleepQuiz: day <= 5 ? day : null,
    firstPostSleepQuiz: day >= 2 && day <= 6 ? day - 1 : null,
    delayedPostSleepQuiz: day >= 8 ? day - 7 : null,
    eligibleCues: Array.from({ length: 5 }, (_, i) => i + 1).filter(cue => cue <= day && day < cue + 7),
    whiteNoise: day <= 11
  };
}
// This calculation is deliberately not an approved participant policy.
function adaptiveDurations({ dayNumber, latestCue, scores, maxMeanScore, baselineMinutes = 30 }) {
  if (!Number.isInteger(dayNumber) || dayNumber < 1 || !Number.isFinite(maxMeanScore) || !Number.isFinite(baselineMinutes) || baselineMinutes <= 0 || !Array.isArray(scores) || !scores.length || scores.some(s => !s || !Number.isFinite(s.mean) || s.mean > maxMeanScore) || new Set(scores.map(s => s.cue)).size !== scores.length || !scores.some(s => s.cue === latestCue)) throw new RangeError('Invalid adaptive inputs');
  const latest = baselineMinutes / dayNumber;
  const remaining = scores.filter(s => s.cue !== latestCue).sort((a, b) => a.mean - b.mean);
  // Tie-breaking has not been approved; refuse to manufacture an order.
  if (remaining.some((s, i) => i > 0 && s.mean === remaining[i - 1].mean)) throw new RangeError('Tied scores require a policy');
  if (!remaining.length && latest !== baselineMinutes) throw new RangeError('Unallocated duration requires a policy');
  const shares = remaining.map(s => maxMeanScore - s.mean + 3);
  const total = shares.reduce((a, b) => a + b, 0);
  return [{ cue: latestCue, minutes: latest }, ...remaining.map((s, i) => ({ cue: s.cue, minutes: (baselineMinutes - latest) * shares[i] / total }))];
}
module.exports = { VERSION, schedule, adaptiveDurations };
