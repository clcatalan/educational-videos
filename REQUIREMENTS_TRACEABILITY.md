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


## Phase 6/7 readiness update (2026-12-29)

Read-only isolated-database preflights passed, but neither migration has been applied. Scoped admin authorization and one-time invitations were tested with synthetic PostgreSQL temporary tables; human identity proof, confidential bootstrap and invitation delivery, and limiter retention/capacity remain open. Proxy trust now defaults off and permits one explicitly configured proxy address, whose ownership and header sanitization must be established operationally.

Saved Asleep `created` claims can be resumed only by a scoped administrator, using the stored provider response and a transactional audit record, with no client-supplied SDK ID. PostgreSQL temporary-table tests cover mapping conflicts, audit failure rollback and repeated reconciliation. Ambiguous outcomes remain unbound; provider correlation evidence and a stronger database privilege boundary are required. The real migration/grants, live provider, and end-to-end research pipeline remain unverified. `PHASE6_PHASE7_READINESS.md` records the blockers; playback remains disabled. Backend 232/232 and Android JVM 24/24 passed in this run; the existing emulator instrumentation tests passed 11/11 after the logging change.


## Phase 6/7 separation update (2026-12-29)

Proposed grants remove application-role identity writes and require an independently authenticated provisioner role. The web process refuses in-process provisioning; the independent worker, protected audit, role-boundary tests in a disposable database, and compatibility with the recording route's row lock remain outstanding. No actual role boundary, live Asleep response, secure invitation delivery or human administrator identity verification is verified. Normal-concurrency backend regression passed 233/233 and focused security tests 22/22; the earlier fetch failure did not reproduce. See `PHASE6_PHASE7_READINESS.md` before any migration review.

The revised Phase 7 preflight now requires a restricted `tmr_identity_provisioner` role with no memberships and rejects application-role membership in it. A read-only role catalog check found that role absent. The earlier successful Phase 7 preflight predates these new guards and does not imply the revised preflight would pass. The proposed grant script also rejects identity-object ownership by the worker and checks inherited application writes; none of these new SQL guards has been executed against a disposable database.


## Disposable harness preparation

A guarded, rollback-only synthetic Phase 3/6/7 SQL harness and grant-drift test have been prepared for the user-reported disposable PostgreSQL environment; they have not been executed against PostgreSQL. Role assumption needs a separate authenticated non-superuser session because the existing test roles are NOLOGIN and an administrator session can SET ROLE. The always-rejected legacy session endpoint no longer locks an identity row. The separate worker is an unwired tested core only; independent process, mTLS, credential separation, real database role boundaries and live provider evidence remain open. See `PHASE6_PHASE7_READINESS.md` for the administrator command and limitations.

Backend non-integration regression after these changes passed 236/236. The Phase 6 proposed grants give the ordinary database role invitation INSERT rights; issuer authorization and the prohibition on inviting administrators are application checks, not enforced database boundaries. The harness tests token-scope column restrictions and invitation DML, but must not be taken as proof that a compromised application role cannot forge an invitation.


## User-reported disposable PostgreSQL execution

The user reports running the earlier version of `phase67-disposable-harness.sql` as postgres on PostgreSQL 18.4 against `tmr_phase67_privilege_disposable`. It returned `Disposable SQL checks passed; separate authenticated role-assumption test remains required`, then `ROLLBACK`, and the PowerShell exit-code check passed. This is actual user-reported PostgreSQL evidence for that synthetic harness version, distinct from simulated Node tests. Since that run, the Phase 6 invitation grants and harness were changed to deny application-role invitation INSERT; the revised harness has not yet been executed. The earlier run does not prove separate authenticated role assumption, the actual recording HTTP route, live Asleep verification, existing production grants or end-to-end readiness.


## Authenticated role tests and worker continuation

The user-reported PostgreSQL harness pass applies to the prior version, before this continuation changed the proposed Phase 6 app grants to remove invitation INSERT. The revised grant file, postflight and disposable harness have not been run against PostgreSQL. The app now lacks direct invitation insertion under the proposed grants, so the existing invitation-issuance endpoint will be unavailable until an independently authenticated issuer is implemented; invitation redemption remains a separate capability. This is not yet a complete enrollment workflow.

Prepared guarded disposable login-role creation, an app-login role-assumption denial check and an identity-login check. The logins require dedicated pg_hba rules before creation because PUBLIC database CONNECT elsewhere might otherwise permit access to other databases. The exact commands, one-day role expiry, hidden psql password prompts, and required HBA review appear in `backend/db/PHASE67_DISPOSABLE_LOGIN_RUNBOOK.md`. No roles or HBA files were changed by this agent. The actual authenticated checks have not been executed.

Added an unwired HTTPS worker adapter that requires mutual TLS, a pinned client-certificate fingerprint and independently injected participant verification, repository and provider transport. Separate deployment, worker credentials, verifier database access, durable audit protection and real mTLS/network testing remain unresolved. No live Asleep request was made.

Prepared `backend/test/disposableRecording.integration.test.js` to exercise the actual recording route with a simulated provider and principal against synthetic PostgreSQL tables under SET LOCAL ROLE. An attempted run reached the isolated server but failed at postgres authentication because no administrator credential was available to the test process; it did not execute the SQL or route. The runbook provides a hidden, private local terminal prompt for a manual rerun. This test still uses an administrator session for synthetic setup, not an independent app login.

Backend non-integration regression passed 237/237; syntax and diff checks passed. Previous Android and frontend results were not rerun. The revised PostgreSQL harness, independent role assumptions and real restricted route execution are pending. Phase 6/7 migrations remain unapplied and blocked; participant playback remains disabled.

Focused revised-grant, worker and recording unit tests subsequently passed 16/16. The HTTPS adapter was tested only for rejection of missing or malformed TLS configuration; a real mutual-TLS handshake remains untested.


## Revised harness and recording fixture investigation

The user reports that the revised disposable PostgreSQL SQL harness completed all checks and ROLLBACK successfully. This is actual user-reported PostgreSQL evidence for the revised harness, including its denial of ordinary-role invitation insertion. The separately authenticated LOGIN role checks remain unperformed. The user reports the actual recording integration test authenticated but failed 0/1 with HTTP 503; the original route suppressed the SQL error, so the exact SQLSTATE was not captured.

Code inspection found a concrete fixture mismatch: the recording route inserts `participant_id` into `sleep_session_quiz_snapshots`, but the disposable fixture previously stopped at the Phase 3 schema and omitted the Phase 5 column and ownership constraints. An undefined-column error (SQLSTATE 42703) at the quiz snapshot insert is the likely cause, but requires confirmation from the instrumented actual rerun. The synthetic test now reproduces the Phase 5 column, unique key and both ownership foreign keys without changing real migrations or expanding role grants. It logs only a fixed operation label and a five-character SQLSTATE, never SQL text, values or error messages; a unit test checks this redaction. It also checks that its fixture tables are absent after rollback.

A separate read-only check of the prior failed run could not be made because postgres passwordless authentication was unavailable to this process. Transaction rollback was attempted by the test's finally block, but absence of the earlier fixtures is not independently verified; the manual verification query is in the accompanying response. The user identified `C:/Program Files/PostgreSQL/18/data/pg_hba.conf`; it was not modified. The actual recording integration test has not passed and must be rerun manually. Focused redaction, grant-drift and recording regression tests passed 14/14; no live SDK or research data were used.

Backend non-integration regression after the fixture and diagnostic changes passed 238/238. The actual disposable recording integration and independent verification of the earlier rollback remain pending administrator-authenticated execution.


## User-reported independent PostgreSQL verification

The user reports the revised disposable SQL privilege harness passed and rolled back; the actual recording-route integration passed 1/1, and both earlier and latest synthetic fixture rollback checks passed. Separate app and identity logins authenticated, assumed their respective authorized NOLOGIN roles, and were denied each other's role. Both logins were rejected by pg_hba when connecting to the postgres database. The user reports that the HBA file was backed up, four scoped rules were installed, all ten rules parsed without error, and pg_reload_conf() returned true. Temporary LOGIN roles were subsequently disabled and their passwords cleared, subject to the user's final verification output. These are user-reported actual PostgreSQL results, not simulated tests; the recording test used synthetic data and simulated provider/principal behavior. They do not establish live Asleep or end-to-end readiness.


## Separate issuer and identity service preparation

Added a separately authenticated invitation-issuer core and mutual-TLS HTTP adapter. It verifies the calling service and an independently supplied scoped-administrator verifier, generates an invitation internally, stores only its digest through the injected issuer database, and fails closed if its required audit hook fails. The request contains no caller-supplied secret. The ordinary web application is not yet connected to this service; issuer deployment, database role grants, secure invitation delivery and independently verified administrator identity remain open.

The identity HTTPS worker now requires a separately supplied principal verifier and audit hook, and fails closed before provider creation if the audit hook fails. Local mutual-TLS tests use in-memory synthetic certificates and a local socket, and cover absent client certificate, unpinned certificate, invalid identity, audit failure and valid simulated requests. The first test attempt exposed a missing audit invocation, which was corrected, and loopback-port certificate collisions were avoided with isolated local sockets. These tests do not prove production service isolation or durable, tamper-resistant audit: the audit sink remains an injected dependency and must be separately operated, authenticated, protected from writer alteration and tested. Neither adapter is wired into the existing web application or a production process. The Asleep provider is simulated.

Prepared the review-only `backend/db/PHASE67_DISPOSABLE_CLEANUP.md` procedure. It checks the reported disabled and password-cleared temporary logins, active sessions and memberships before a narrowly scoped transactional role removal; it does not run cleanup. The four HBA rules should only be removed after role cleanup and after a new backup of the then-current file; do not blindly restore the older backup. Final verification of the user's reported role disabling remains pending.

Focused simulated worker, issuer and TLS tests passed 7/7. Actual PostgreSQL, login and recording results above are user-reported and were not unnecessarily repeated. No migration, production database or role modification, live Asleep API call, playback, commit, push or merge occurred.

Full backend non-integration regression after the final issuer, TLS and audit-hook changes passed 242/242. No Android or frontend code changed in this continuation; their prior results were not rerun.


## Confirmed disposable login deactivation

The user reports both temporary LOGIN roles were altered and the transaction committed: `tmr_phase67_app_login` and `tmr_phase67_identity_login` both have `rolcanlogin = false`, their passwords were cleared with `PASSWORD NULL`, and the active-connection query returned zero rows. The user requests retaining these disabled roles and the scoped HBA rules for now. No cleanup was performed.


## Connected service and audit continuation

User confirmed that both disposable login roles have `rolcanlogin=false`, their passwords were cleared and no sessions remain. They and the scoped HBA rules are retained as requested.

The web application now uses authenticated mTLS clients for the separate invitation issuer and identity worker, and refuses privileged service database and Asleep credentials in its environment. Invitation issuance fails closed without its service. Authenticated identity lookup remains read-only and participant-bound; provisioning is forwarded to the worker, which independently verifies the participant. Verified SDK session/report retrieval is also forwarded to the worker and checked against the web database identity. These connected paths were tested on local sockets with synthetic certificates, synthetic principals, mocked stores and a simulated provider; no live Asleep or real PostgreSQL end-to-end path was exercised.

Prepared standalone identity-worker and invitation-issuer entry points with separate service, authentication and audit database roles, authenticated mTLS health endpoints and fail-closed startup. Added a PostgreSQL audit append adapter and a proposed independently administered audit database with separate insert-only checked views for identity and issuer events. Those SQL grants and views have not been executed; they restrict those writer roles but cannot prevent the database owner or a compromised service from modifying, omitting or fabricating its own history. Audit records are attempts and may exist when a later operational commit fails. No independent durable audit deployment is verified.

Prepared narrow issuer grants and rollback-only disposable issuer and audit privilege tests. Their exact administrator commands and the service configuration/trust limitations are in `backend/db/PHASE67_SERVICE_RUNBOOK.md`. They remain unexecuted and do not authorize Phase 6/7 migration.

Focused connected-service, audit, startup and recording tests passed 17/17; full backend non-integration regression passed 246/246. Previous PostgreSQL and Android evidence remains as user-reported or previously recorded; no new PostgreSQL integration, Android device, live SDK or provider testing occurred.

Research requirements remain incomplete end to end: A music timestamps and actual durations need approved playback, device/player interruption and committed synchronization evidence; B calibration and changes need actual device values and synchronized verification; C all available SDK stages and missing-observation handling need live SDK device comparison and synchronized records; D finalized SDK report retrieval and recovery need an authorized live session and committed report; E verified participant/group/assignment/quiz linkage needs reviewed identity/enrollment deployment and cross-user ownership end-to-end tests; F white-noise timestamps/durations need approved control policy and actual device-to-database evidence. Adaptive ordering and allocation, late-ID ambiguous recovery and physical process-death tests remain independent engineering or policy gaps.

The web process now also checks its effective PostgreSQL role before listening and rejects elevated role attributes, database ownership, direct identity/claim/audit writes, invitation insertion and administrator-scope token writes. This guard has synthetic unit coverage but has not been run against the actual database schema or checked for all indirect SECURITY DEFINER privilege paths. Service startup also treats loopback aliases as the same database host and requires `sslmode=verify-full` for remote database URLs; actual TLS and independent-role configuration still require deployment verification. A final 246/246 backend regression and 3/3 new SQL-drift/role-guard tests passed; the latter were added after that full run.


## User-reported disposable issuer and audit PostgreSQL tests

The user reports both new PostgreSQL 18.4 disposable tests passed and rolled back. The issuer test inserted the synthetic invitation for participant 1 and denied issuer user-update, issuer invitation-delete, and ordinary-app invitation-insert. The audit test allowed identity-writer insertion and denied its read, update, delete, cross-producer insertion and view CHECK OPTION bypass; it also allowed issuer-writer insertion. Both reported success and ROLLBACK. This is user-reported actual PostgreSQL evidence for those script versions, not simulated unit evidence. Reverse issuer-writer denial tests and independent post-rollback object checks were not included in those reported results. These tests do not prove production readiness or audit tamper resistance.


### Follow-up: restricted-role tests and summary synchronization (2026-12-29)

The user reports actual PostgreSQL 18.4 execution of the disposable issuer and audit SQL tests, both successful and followed by ROLLBACK. The issuer could insert its synthetic invitation; its user-update and invitation-delete attempts and the ordinary application's invitation insert were denied. The identity audit writer could append and its unauthorized read/update/delete, cross-producer insertion and CHECK OPTION attempts were denied; the issuer could append its own event. These are user-reported real PostgreSQL results, not simulated tests. Reverse issuer audit denial tests were added afterward and have not been run. A separate read-only rollback verification could not be performed here: local postgres authentication requires the administrator password.

The web database startup guard now rejects role membership and executable non-system SECURITY DEFINER functions as well as existing dangerous privileges; this deliberately fails closed and may require a reviewed least-privilege redesign if a deployment needs such functions or memberships. A transaction-scoped disposable PostgreSQL integration test was prepared to cover ordinary access, inherited INSERT, ownership, public SECURITY DEFINER execution and administrator rejection; it has only passed JavaScript syntax checking and requires the administrator to run it. SET ROLE in an administrator session does not prove independent LOGIN role-assumption boundaries.

The Android journal now reports failure when an in-flight SDK report acknowledgement no longer matches its locally stored version, leaving it pending for retry. The regression simulates a report replacement in a uniquely named synthetic SQLite journal. Android debug and instrumentation APKs built successfully; Android JVM tests passed 24/24; emulator API 35 SleepJournalInstrumentedTest passed 4/4, including the new stale-ack test. This is local simulated data, not a live SDK report or committed backend persistence. Focused backend synthetic tests for the web guard, issuer/audit SQL grant consistency, and mTLS service clients passed 5/5.

Not yet verified: a four-process independently authenticated deployment with committed synthetic PostgreSQL data; changed recording/report path across real process interruption/restart; reverse audit checks and the new role guard against PostgreSQL; physical-device collection, live Asleep reports, approved playback and complete research end-to-end data. The pre-existing disabled disposable logins and HBA rules remain unchanged. No Phase 6/7 migrations or live Asleep calls were made.
