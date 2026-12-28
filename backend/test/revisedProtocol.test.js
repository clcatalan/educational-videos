const test = require('node:test');
const assert = require('node:assert/strict');
const { schedule, adaptiveDurations } = require('../services/revisedProtocol');
for (const group of ['CONTROL', 'STANDARD_TMR', 'ADAPTIVE_TMR']) for (let day = 1; day <= 12; day++) test(`${group} day ${day}`, () => {
  const s = schedule(day);
  assert.equal(s.video, day <= 5 ? day : null);
  assert.equal(s.preSleepQuiz, day <= 5 ? day : null);
  assert.equal(s.firstPostSleepQuiz, day >= 2 && day <= 6 ? day - 1 : null);
  assert.equal(s.delayedPostSleepQuiz, day >= 8 ? day - 7 : null);
  assert.equal(s.whiteNoise, day <= 11);
  assert.deepEqual(s.eligibleCues, [1,2,3,4,5].filter(c => c <= day && day < c + 7));
});
test('fifteen quiz attempts and seven nights per cue', () => {
  const days = Array.from({length: 12}, (_, i) => schedule(i + 1));
  assert.equal(days.reduce((n, d) => n + [d.preSleepQuiz, d.firstPostSleepQuiz, d.delayedPostSleepQuiz].filter(Boolean).length, 0), 15);
  for (let cue = 1; cue <= 5; cue++) assert.equal(days.filter(d => d.eligibleCues.includes(cue)).length, 7);
});
test('documented adaptive example', () => {
  assert.deepEqual(adaptiveDurations({dayNumber: 3, latestCue: 3, maxMeanScore: 20, scores: [{cue: 3, mean: 20}, {cue: 2, mean: 10}, {cue: 1, mean: 16}]}), [{cue: 3, minutes: 10}, {cue: 2, minutes: 13}, {cue: 1, minutes: 7}]);
});
test('invalid and incomplete adaptive inputs fail closed', () => {
  assert.throws(() => adaptiveDurations({dayNumber: 3, latestCue: 3, maxMeanScore: 20, scores: [{cue: 3, mean: 20}]}));
  assert.throws(() => adaptiveDurations({dayNumber: 3, latestCue: 3, maxMeanScore: 20, scores: [{cue: 3, mean: null}, {cue: 2, mean: 10}]}));
});

test('adaptive order is derived from ascending mean regardless of input order', () => {
  const durations = adaptiveDurations({dayNumber: 3, latestCue: 3, maxMeanScore: 20, scores: [{cue: 1, mean: 16}, {cue: 3, mean: 20}, {cue: 2, mean: 10}]});
  assert.deepEqual(durations, [{cue: 3, minutes: 10}, {cue: 2, minutes: 13}, {cue: 1, minutes: 7}]);
});
test('adaptive ties are rejected until a tie-breaking policy is approved', () => {
  assert.throws(() => adaptiveDurations({dayNumber: 3, latestCue: 3, maxMeanScore: 20, scores: [{cue: 1, mean: 10}, {cue: 3, mean: 20}, {cue: 2, mean: 10}]}), /Tied scores/);
});
