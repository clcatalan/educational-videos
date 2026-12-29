# Revised TMR requirements and evidence

Status describes the strongest evidence for the particular path, not a claim about the entire application. PostgreSQL evidence from earlier runs was on the isolated test database and used rollback unless noted. No physical-device or real-participant end-to-end evidence is available. Phases 6 and 7 remain unapplied and blocked.

| Requirement | Implementation and storage | Evidence and status | Remaining blockers |
|---|---|---|---|
| 12-day schedule and seven eligible nights | `backend/services/revisedProtocol.js`, `dailyStudyPlan.js`; users and `participant_study_lectures` | Simulation-tested for all 36 group/day combinations | Participant-to-device task flow and end-to-end verification |
| Pre, first-post and delayed quizzes | `backend/routes/users.js`, `frontend/src/components/StudyPlanPanel.js`; `quiz_attempts` | Delayed and legacy quiz routes database-tested in rolled-back synthetic tests (prior run); frontend simulated tests | Full browser-to-database schedule and all fifteen attempts not verified |
| Baseline randomized cue order | `backend/db/revisedOrders.js`; `study_orders`, `study_order_items` | New equal nominal 30-minute allocations and orders database-tested in a rollback-only synthetic session; legacy orders remain unchanged | Nominal allocations have no approved playback or block semantics; real participant and device tests remain |
| Adaptive order and allocation | `backend/services/revisedProtocol.js` | Simulation-tested with Carlos's example, input permutation and tie rejection | Unresolved decisions below; not integrated into trusted persisted participant plan |
| White noise control and no audio on day 12 | `revisedProtocol.js`, `TmrAudioPlayer.kt`, `SleepPlaybackPlanner.kt` | Schedule and planner simulation-tested | Participant playback deliberately disabled; control policy and physical exposure unverified |
| Deep-stage gate, three-minute blocks and 30-minute limit | `SleepPlaybackPlanner.kt`, `TmrMonitoringService.kt` | Planner simulation-tested; monitoring service keeps playback disabled | Limit basis, block allocation, monitoring and physical timing need approval and device verification |
| A: music playback timestamps, durations and interruptions | `TmrAudioPlayer.kt`, `PlaybackEventTracker.kt`, `SleepJournal.kt`, `JournalEventQueue.kt`; `sleep_events` | Player tracking simulation-tested; synthetic server persistence tested in earlier run | No authenticated participant playback or physical-device end-to-end verification |
| B: digital volume calibration and changes | `TmrMonitoringService.kt`, `TmrAudioPlayer.kt`, `SleepJournal.kt`; `sleep_events`, `sleep_sessions.initial_player_volume` | Simulation and synthetic database tests; value is digital player volume | Calibration UI gate, actual device changes and end-to-end verification |
| C: available SDK sleep stages and missing observations | `TmrMonitoringService.kt`, `SleepJournal.kt`, `JournalEventQueue.kt`; `sleep_events` | Synthetic SDK arrays and storage tested; receipt time is not an invented epoch time | Real SDK/device coverage, large snapshot handling and end-to-end verification |
| D: SDK summary and retry | `SdkReportCollector.kt`, `JournalSyncRunner.kt`, `sleepResearch.js`; `sleep_session_summaries` | Simulated provider and synthetic database tests | Live SDK/provider verification and background recovery on device |
| E: identity, group, study day, assignments, quizzes and session links | `sleepResearch.js`, `SleepJournal.kt`; `participant_study_lectures`, `quiz_attempts`, `sleep_sessions`, `sleep_session_quiz_snapshots` | Phase 5 ownership constraints and authenticated binding database-tested with simulated provider in rolled-back tests | Phase 7, real identity provisioning and committed end-to-end verification |
| F: white-noise timestamps, durations and interruptions | `TmrAudioPlayer.kt`, `PlaybackEventTracker.kt`, `sleepResearch.js`; `sleep_events` | Simulated playback and synthetic database tests | Participant playback disabled, real device and end-to-end verification |
| Authenticated recording setup | `sleepResearch.js`, `StudyApiClient.kt`, `MainActivity.kt`; identity claims and quiz attempts | Server readiness tested with synthetic bearer and PostgreSQL temporary tables; UI and live SDK unverified | Phase 6/7, approved operational setup, HTTPS and physical device; audio preview stays disabled |
| Session journal, authentication, retries and deduplication | `SleepJournal.kt`, `JournalEventQueue.kt`, `JournalSyncRunner.kt`, `JournalSyncJob.kt`, `sleepResearch.js`; `sleep_sessions`, `sleep_events` | Synthetic SQLite journal and queue instrumentation passed on API 35 emulator; prior synthetic database tests | Phase 6/7, live authentication, actual process death, physical device and committed Android-to-PostgreSQL test |
| Process-death recovery | `SleepJournal.resumeInterrupted`, `TmrMonitoringService.kt` | Synthetic interrupted-session and late-ID journal tests passed on API 35 emulator | Actual process death and service lifecycle remain unverified; ambiguous identities and pre-ID snapshots remain unresolved |
| Researcher retrieval and export | `backend/routes/sleepResearch.js`; sessions, events, summaries, quiz snapshots and assignments | Admin-injected, read-only PostgreSQL export test passed with five assigned videos | Real scoped-admin credentials, researcher UI and end-to-end verification |
| Enrollment, admin and invitations | `backend/routes/enrollment.js`, `enrollmentRateLimit.js`, Phase 6 SQL; enrollment and token tables | Limiter, token scope, invitation issuance, issuer revocation and one-time redemption passed PostgreSQL temporary-table tests; Phase 6 unapplied | Administrator bootstrap, secure delivery, retention, proxy configuration and actual migration/grant review |
| Asleep identity provisioning | `asleepIdentityProvisioning.js`, `asleepIdentityRepository.js`, `asleepApiTransport.js`, Phase 7 SQL; identity claims | Simulated provider and PostgreSQL temporary-table tests; missing and mismatched bound mappings fail closed | Phase 7 grants, uncertain-outcome reconciliation, provider credential and live verification |

## Protocol decisions required from Carlos

| Decision | Current handling |
|---|---|
| Weighted durations versus repeated three-minute blocks | No participant policy authorized; planner accepts explicitly supplied blocks. |
| Minimum cue duration | No minimum invented. |
| Denominator after day 5 | Formula accepts an explicit day number; participant policy unapproved. |
| Most recent cue on days without a new video | Not inferred. |
| Maximum possible versus observed mean score | Caller must supply `maxMeanScore`; example uses 20. |
| Missing scores | Calculation fails closed. |
| Tied scores | Calculation fails closed; no tie-break invented. |
| Thirty minutes of observed deep sleep versus confirmed playback exposure | Planner exposes separate explicitly selected bases; participant policy unapproved. |
| Playback gaps and volume changes | No automatic participant policy authorized. |

## Isolated database and physical-device checks

Do not run Phases 1?5 again. Phase 6 and 7 are blocked; no administrator migration command is approved. After a local `sc3020_tester` password is configured through the PostgreSQL password-file mechanism, run the following without putting a password in the terminal history or chat. The tests validate database, user and loopback address before connecting or writing, use synthetic fixtures, and roll back their writes. Confirm the pre-existing Phase 2 fixture data first.

```powershell
Set-Location (Join-Path (git rev-parse --show-toplevel) 'backend')
$env:PHASE1_TEST_DATABASE_URL = 'postgresql://sc3020_tester@127.0.0.1/tmr_phase1_test'
$env:PHASE3_TEST_DATABASE_URL = $env:PHASE1_TEST_DATABASE_URL
node --test test/phase5Integrity.integration.test.js test/delayedQuiz.integration.test.js test/legacyQuiz.integration.test.js test/sleepResearch.integration.test.js test/researchExport.integration.test.js test/enrollmentRateLimit.integration.test.js test/verifiedPrincipalScopes.integration.test.js test/recordingReadiness.integration.test.js test/enrollmentWorkflow.integration.test.js test/revisedAllocation.integration.test.js
```

For the device-only synthetic SQLite tests, from the repository root, with a trusted device attached:

```powershell
Set-Location (Join-Path (git rev-parse --show-toplevel) 'mobile-android')
$androidSdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$adb = Join-Path $androidSdk 'platform-tools\adb.exe'
& $adb devices
.\gradlew.bat --offline :app:assembleDebug :app:assembleDebugAndroidTest
& $adb install -r 'app\build\outputs\apk\debug\app-debug.apk'
& $adb install -r 'app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk'
& $adb shell am instrument -w -e class 'ai.asleep.asleep_sdk_android_sampleapp.sleep.SleepJournalInstrumentedTest,ai.asleep.asleep_sdk_android_sampleapp.sleep.SleepJournalMigrationInstrumentedTest,ai.asleep.asleep_sdk_android_sampleapp.study.SecureSessionStoreInstrumentedTest' 'ai.asleep.asleep_sdk_android_sampleapp.test/androidx.test.runner.AndroidJUnitRunner'
```

These are simulated local-storage checks and do not activate participant playback or prove authenticated synchronization. Live SDK and end-to-end testing require reviewed Phase 6/7 controls, a provider account and properly managed credentials, an authenticated synthetic participant, trusted HTTPS, and an approved protocol and safety policy.

## Isolated PostgreSQL continuation evidence (2026-12-28)

Node authenticated as `sc3020_tester` on loopback through the local password file. Read-only checks before and after the tests reported six synthetic users, five lectures, five questions and the provenance registry; orphan playlist IDs 23 and 24 were unchanged in the initial check. Phase 6 and 7 remain absent. The six requested test files passed eight subtests: delayed and legacy quiz paths, Phase 5 ownership/uniqueness, researcher export, three sleep research tests and the shared limiter. Tests used rollback or temporary tables; the export was read-only. Asleep responses and the export administrator principal were simulated. The limiter and token-scope PostgreSQL checks used temporary tables and do not validate unapplied Phase 6 grants or migration.

An additional PostgreSQL temporary-table test checked authenticated recording readiness before and after a synthetic scheduled quiz. Android verifies the returned SDK identity against its separately provisioned server identity and rejects any response authorizing playback; physical-device verification is pending. Scoped administrator tokens are now required in code. Until reviewed Phase 6 is applied and an administrator scope is securely provisioned, existing unscoped tokens have participant privileges only. No administrator bootstrap has been executed.

Final isolated integration rerun: 10/10 subtests passed across the requested tests plus scoped-token and recording-readiness temporary-table tests. Backend non-integration tests passed 225/225; Android JVM tests passed 24/24 and debug and instrumentation APKs built. No instrumentation was run on a device. Phase 7's unapplied grants were narrowed to necessary insertion columns; the app role can still alter provisioning claims and insert mappings, so independent security review and reconciliation remain blockers.

## Physical-device verification sequence after security prerequisites

1. Run the synthetic instrumentation command above on an attached test device. It uses isolated app-private test databases and test Keystore aliases and must pass before a live test. Record the device model, Android version, test output and APK revision.
2. Only after reviewed Phase 6/7 setup, secure participant invitation delivery, server-held Asleep credential, trusted HTTPS and explicit authorization for a synthetic account, enroll through the normal app flow. Verify that a different participant and expired or revoked credential cannot access its session. Do not enable playback.
3. Start a recording-only session, confirm an SDK observation and its receipt time, and stop recording. Verify the local journal survives an app restart, the server binds the correct SDK identity, and the report belongs to that session. Record missing or unavailable data as such.
4. Repeat with network disconnected using the device settings; create observations, stop the app process, restore connectivity, and verify queued event IDs arrive once after retry. On another synthetic session interrupt the process while tracking and reconnect; verify no cross-session merging and that ambiguous or pre-ID observations remain local for review.
5. Compare the authenticated researcher export with the synthetic journal and quiz attempts. Check finalization only after a finalized provider report is available. These steps require working backend and provider setup and cannot currently be claimed as passed.

Further identity check: the repository now refuses to return a bound SDK identity when its participant mapping is missing or differs from the claim. Two temporary-table PostgreSQL identity integration tests and 23 targeted identity, enrollment and order tests passed. This does not prove ownership for an ambiguous provider response: the request contains no independently verified participant correlation, so no automatic reconciliation or new provider call is attempted.

Final backend non-integration regression after the baseline, invitation and identity changes: 229/229 passed.


## Android API 35 emulator context verification (2026-12-29)

The initial run reported by the user failed 0/9 tests. The instrumentation-package context did not provide an applicationContext to the storage constructors, and the migration fixture could not create its database under that test-package context. Tests now use the target application context with unique synthetic database names, preference names and Keystore aliases; both storage constructors also accept a valid context whose applicationContext is null. The migration test explicitly checks its database directory.

On `emulator-5554` (API 35 x86_64), the three requested instrumentation classes passed 11/11 tests, including two additional null-application-context tests. Both APKs were rebuilt and installed, and 24/24 JVM tests passed. The test run used temporary offline mode to prevent background sync against the existing default journal; connectivity was restored. This is emulator evidence for isolated SQLite, queue, simulated journal recovery and Keystore behavior, not an actual process-kill, physical-device, live SDK or authenticated end-to-end test.
