# Sleep research implementation notes

## Status and deployment

These changes are incomplete and must not be deployed for participant research. The existing login is username-only and does not verify identity. Existing participant and administrative endpoints are not protected by the new router. The study-plan and sleep research routers are not mounted. Session creation in the new router intentionally returns 409 pending a validated persisted plan. No participant database or migration was changed. Before applying any migration, review it, create and verify a backup, and test against an isolated PostgreSQL database. Phase 3 has not been applied or tested against PostgreSQL.

## Data dictionary

`participant_asleep_identities` links one backend user to a unique verified SDK user ID; this table alone does not verify that mapping. `sleep_sessions` holds participant, SDK identifiers, group and protocol snapshots, start/end and status, planned exposure, aggregate audio and deep-sleep durations, platform and initial app-player volume. The session's exposure durations do not measure sound pressure. `sleep_events` stores an event UUID, event kind, observed and received timestamps, and JSON payload; unique SDK source/sequence pairs prevent duplicated stage sequences. `sleep_session_summaries` holds available SDK report fields and retrieval status without fabricating missing values. `sleep_session_quiz_snapshots` links score snapshots to existing quiz attempts. These tables exist only as SQL migration text and have no verified stored records.

## Inactive event API contract

The unmounted router expects an independently verified principal with a positive `userId`; callers cannot authenticate using an ID supplied in a request. `POST /sessions/:id/events` accepts `{ "events": [...] }`, at most 500 per batch. Each event has UUID `id`, `kind` (`stage`, `playback`, or `volume`), ISO 8601 `observedAt`, and `payload`. Stage payloads require stage (`wake`, `light`, `deep`, `rem`, `unknown`) and `source`; optional `sequence` and `epochDurationMs` retain SDK identifiers and epoch duration. Playback payloads require `eventType`, `audioId`, and `audioType`; optional durations and player volume are software observations, not acoustic measurements. Volume payloads require `newPlayerVolume` and `reason`; optional previous player volume and device volume are distinct. Event IDs are idempotent within a session; conflicting reuse returns 409. A source/sequence collision with a different event ID also returns 409 and requires client reconciliation. All events in a request share a transaction. The API and payload schema require additional validation and integration testing before use. Session creation, finalization, summary retrieval, export, reconciliation and synchronization are not implemented.

## SDK and unresolved decisions

Android declares Asleep SDK 3.2.1. Existing `ReportViewModel` uses `Asleep.createReports(config)` and `Reports.getReport(sessionId, ReportListener)`; the app displays report session data and missing-data ratio. Report persistence and reconciliation have not been implemented or tested. Adaptive duration interpretation, maximum score basis, days after day 5, recency, ties/missing scores, gaps and stopping-rule basis require researcher decisions. No adaptive policy is enabled by these changes.

## Requirement status

All classifications below reflect end-to-end operation, not merely schema presence.

| Requirement | Status | Evidence |
| --- | --- | --- |
| Sleep music cue timestamps | PARTIALLY IMPLEMENTED | Inactive event schema and input validation; no Android logger or database test |
| White noise timestamps | PARTIALLY IMPLEMENTED | Inactive playback event accepts white_noise; no player integration |
| Actual playback durations | PARTIALLY IMPLEMENTED | Fields accepted, no confirmed-player collection |
| Initial calibrated volume | PARTIALLY IMPLEMENTED | Session column, but creation fails closed and no calibration integration |
| Timestamped volume changes | PARTIALLY IMPLEMENTED | Event validation and storage SQL, no Android recording |
| Complete available sleep-stage history | PARTIALLY IMPLEMENTED | Batch schema supports stages; no SDK ingestion or report reconciliation |
| SDK session summary | PARTIALLY IMPLEMENTED | Schema and existing report retrieval UI; no research persistence |
| Participant ID and group | PARTIALLY IMPLEMENTED | Session schema and ownership checks; no verified login or session creation |
| Quiz scores | PARTIALLY IMPLEMENTED | Foreign-key snapshot table in unapplied migration; no population |
| Durable local storage | NOT IMPLEMENTED | No new Android storage |
| PostgreSQL synchronization | PARTIALLY IMPLEMENTED | Inactive batch insert route tested with simulated storage only |
| White Noise Control | NOT IMPLEMENTED | Revised schedule calculation exists; playback not integrated |
| Baseline TMR | NOT IMPLEMENTED | Revised schedule calculation exists; playback not integrated |
| Adaptive TMR | BLOCKED | Policy decisions remain unresolved; duration formula tested only |

## Verification results

- `node --test test\sleepResearch.test.js`: 5 passed with a simulated database.
- `node --test`: 148 passed, 4 failed because isolated PostgreSQL test URLs were not configured.
- Android: `gradlew.bat :app:testDebugUnitTest :app:assembleDebug --offline` succeeded, 57 tasks (8 executed, 49 up-to-date). No physical device was tested.
- No migration was applied, no database backup was created, and no PostgreSQL persistence was demonstrated. Docker's daemon was unavailable. No deployment or push was performed.

## Android continuation update

See IMPLEMENTATION_PROGRESS.md for the latest Android work and its limitations; earlier requirement classifications remain end-to-end assessments. Local SQLite snapshot collection and report persistence have been implemented but lack instrumented/device evidence. Playback is deliberately disabled in the unverified legacy service. Android debug build and 4 JVM tests passed; no end-to-end synchronization or PostgreSQL persistence was verified.

## Integration continuation update

Local PostgreSQL 18 was reachable as the restricted application role on `tmr_phase1_test`; the Phase 1 rollback-only integration test passed. The test role cannot create schema objects or read every sequence needed for backup. A backup attempt failed, so no Phase 3 migration or persistent fixture setup was attempted. A partial archive may remain in the temporary folder and must not be treated as a backup. The original participant database was not accessed. Phase 2 integration fixtures are absent and the remaining database tests were not run.

The backend planner now selects the revised schedule only for explicit `ureca-12-day-v2` participant records, defaults historical records to the legacy protocol, and rejects legacy order creation for v2 participants. Its router remains unmounted and v2 order persistence and verified quiz completion are incomplete. The targeted planner and regression run passed 128 tests, including mocked participant-record integration and all 36 group/day combinations; this is not PostgreSQL v2 verification.

The Android SQLite queue adapter filters unverified sessions and acknowledges compatible events transactionally, but no production synchronization worker, verified identity binding or server session exists. Raw stage snapshots remain local. Android JVM tests and debug APK build passed; an instrumented test APK compiled but no device or emulator was available to run it. The frontend test command found no tests.

## Administrator-assisted migration preparation

The supplied backup archive listing was readable; no restore was performed by the assistant. [POSTGRES_TEST_MIGRATION_RUNBOOK.md](POSTGRES_TEST_MIGRATION_RUNBOOK.md) contains exact, test-database-targeted commands, preflight and postflight scripts, privilege grants and fixture instructions. Phase 3 and Phase 4 migrations are separate transactions and have not been applied. New token verification and v2 order repository code passed mocked tests but enrollment, protection of legacy routes, authenticated session creation and production activation remain incomplete. Android journal sync wiring is inactive until verified session binding exists; no device test ran.

## Fixture collision repair

Read-only checks on tmr_phase1_test found orphan playlist IDs 23 and 24, maximum lecture ID 5, and no synthetic fixture records after the failed transaction. The sequence current value was unavailable to the restricted role. The corrected fixture advances the existing sequence with nextval, skips IDs in lectures or lecture_playlist while holding locks, and adds an explicit fixture provenance registry. Cleanup checks provenance, fixture contents and external references before deleting only those fixtures. The guarded diagnostic SQL executed successfully read-only. The revised fixture and cleanup SQL have not been executed; exact commands are in POSTGRES_TEST_MIGRATION_RUNBOOK.md. Phase 3 and Phase 4 were reported applied by the user and were not rerun.

## Latest integration verification

Four guarded legacy PostgreSQL integration tests passed using the existing isolated fixtures; two tests committed fixture-only orders on different days. A new rollback-only PostgreSQL sleep API test passed, verifying actual inserted session/events, summary, quiz linkage, duplicate handling, ownership, unknown-token rejection and incomplete finalization within its transaction. It does not demonstrate committed sleep records or end-to-end client synchronization. The proposed Phase 5 integrity migration is unapplied and needs administrator review; it does not replace Phase 3 or 4. Targeted backend unit tests passed 106 cases, frontend reported no tests, and Android JVM/build tasks passed; no device was attached. See IMPLEMENTATION_PROGRESS.md for the exact files, limitations and remaining work.

## Latest implementation continuation

Phase 5 read-only preflight passed; the migration and postflight remain unapplied. Verified bearer middleware now guards server participant and administrator endpoints, and username-only login is disabled; invitation and token issuance/revocation code is present but depends on an unapplied migration and lacks production bootstrap and hardening. The frontend implements invitation redemption, session-scoped bearer use and a daily task panel; delayed quiz access remains disabled. Administrator JSON export exists. Authentication tests use simulated storage; PostgreSQL export tests inject an admin identity.

A synthetic test session and stage event were committed to tmr_phase1_test and verified by query after commit; these are software test records, not device data, and remain attached to a synthetic fixture. Four safe PostgreSQL integration checks passed, frontend has 3 passing tests, 196 backend non-integration tests passed, and Android JVM/build tasks succeeded without a device. See IMPLEMENTATION_PROGRESS.md for exact scope, files and remaining blockers. Do not deploy.

## Latest authentication and quiz continuation

See IMPLEMENTATION_PROGRESS.md for exact files and results. Android invitation redemption and Keystore-backed token storage compile, but enrollment remains blocked by unapplied Phase 6, unfinished bootstrap/security work and missing SDK identity verification; no physical device was tested. V2 delayed quiz scheduling and prior-attempt checks have a mocked route test, while existing legacy pre/post grading passed a real PostgreSQL rollback-only test. Phase 5 remains unapplied. The combined manual backup/restore and migration block is in CONSOLIDATED_TEST_DB_RUNBOOK.md and defaults Phase 6 to disabled. The six research deliverables are not verified end to end.
