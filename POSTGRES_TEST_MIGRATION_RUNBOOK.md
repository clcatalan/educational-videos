# Isolated PostgreSQL migration runbook

These commands are prepared for manual execution by the database administrator in PowerShell, from the repository root. They target only local `tmr_phase1_test` and a new disposable `tmr_phase1_restore_check` database. They do not require sharing or storing a password: PostgreSQL tools prompt as needed. Do not run them against `tmr_lectures`. No command below was executed by the assistant.

The archive catalog was readable, but that alone did not verify restoration. The restored database can contain the same sensitive data as the test backup and must have equivalent access controls. `createdb` intentionally fails if the restore-check database already exists; do not drop or overwrite an existing database. Stop if the source test database might be changing while comparing counts.

## 1. Restore the archive into a new database and compare row counts

```powershell
$ErrorActionPreference = 'Stop'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
$backup = Join-Path $env:USERPROFILE 'tmr_phase1_test_before_phase3_20261223-162018.dump'
$restoreDb = 'tmr_phase1_restore_check'
if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) { throw 'Backup not found' }
& "$pgbin\pg_restore.exe" --list $backup | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Archive listing failed' }
& "$pgbin\createdb.exe" --host=127.0.0.1 --username=postgres --maintenance-db=postgres $restoreDb
if ($LASTEXITCODE -ne 0) { throw 'Restore-check database was not created; do not continue' }
& "$pgbin\pg_restore.exe" --host=127.0.0.1 --username=postgres --dbname=$restoreDb --exit-on-error --no-owner --no-acl $backup
if ($LASTEXITCODE -ne 0) { throw 'Restore failed; do not migrate' }
$countSql = "SELECT (SELECT count(*) FROM public.users)::text || ',' || (SELECT count(*) FROM public.lectures)::text || ',' || (SELECT count(*) FROM public.quiz_attempts)::text || ',' || (SELECT count(*) FROM public.study_orders)::text || ',' || (SELECT count(*) FROM public.study_order_items)::text"
$sourceCounts = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$countSql
if ($LASTEXITCODE -ne 0) { throw 'Could not check source counts' }
$restoreCounts = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=$restoreDb --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$countSql
if ($LASTEXITCODE -ne 0 -or $sourceCounts -ne $restoreCounts) { throw 'Restored row counts differ; investigate before migration' }
Write-Host 'Restore completed; selected table counts match.'
```

This restores every archive entry and checks selected table counts; it does not prove semantic consistency of every row, restore production permissions, or validate application behavior. `--no-owner --no-acl` deliberately avoids replaying ownership and grants into the disposable database. Retain the archive and restore-check database until your normal backup policy permits cleanup.

## 2. Apply only to the isolated test database

Review the SQL files first. Preflight checks the exact target, loopback connection, role, dependencies, and absence of target objects. The two migrations and grants each have their own transaction; if a later step fails an earlier committed migration remains and must be reviewed before a retry. Phase 3 preserves user rows and defaults existing protocol assignments to `legacy`. The migration is intentionally not rerunnable once successful. The token migration creates no credentials. Database table grants are not participant authorization.

```powershell
$ErrorActionPreference = 'Stop'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
function Invoke-TestSql([string] $File) {
    & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --file=$File
    if ($LASTEXITCODE -ne 0) { throw "SQL failed: $File. Stop and inspect database state before retrying." }
}
Invoke-TestSql 'backend\db\phase3-test-preflight.sql'
Invoke-TestSql 'backend\db\phase3-sleep-research.sql'
Invoke-TestSql 'backend\db\phase4-verified-tokens.sql'
Invoke-TestSql 'backend\db\phase3-test-grants.sql'
Invoke-TestSql 'backend\db\phase3-test-postflight.sql'
```

The preflight and grants are explicitly limited to `tmr_phase1_test`; the underlying Phase 3 and 4 migrations are not target-guarded, so invoke them only through the exact command block above. The currently deployed legacy `study_orders` uniqueness is `(user_id, study_day, order_kind)`, so an existing legacy order blocks a v2 order on that day; it is not overwritten. Dedicated protocol-version-aware storage needs further design if reenrollment is required. Existing quiz phase constraints do not distinguish delayed quizzes. The new identity table does not by itself prove an SDK identity is owned by a participant. The snapshot table does not enforce that the linked quiz attempt belongs to the session participant; API-level validation or an additional reviewed constraint is required before activation.

## 3. Prepare disposable fixtures and verify actual rows

The Phase 2 fixture script commits synthetic records and refuses to run if its fixture names already exist. Review it before running. The Phase 3 fixture uses those records, checks session, stage/playback/volume events, summary and quiz linkage inside one transaction, verifies a duplicate stage sequence is rejected, and rolls back. It does not verify the HTTP API or durable commit.

```powershell
Invoke-TestSql 'backend\db\phase2-test-fixtures.sql'
Invoke-TestSql 'backend\db\phase3-test-fixtures-rollback.sql'
```

The Phase 2 integration tests commit orders and have mutually exclusive clean-fixture assumptions. Run them only following their individual setup and guarded cleanup instructions; do not run the cleanup script without reviewing its target and exact fixture-only deletions. Phase 3 postflight reports columns, constraints, indexes, and table privileges, and checks that historical users remain on `legacy`. It does not establish ownership enforcement or end-to-end functionality. Admin enrollment, identity proofing, v2 order and session integration, retry behavior, and device testing remain unfinished.

## Corrected Phase 2 fixture after orphan playlist collision

The original fixture's transaction failed at a duplicate playlist key and rolled back; database sequences still advance after rollback. Read-only inspection as the restricted test role found no named fixture users, lectures, quiz questions, quizzes, or playlist links; orphan `lecture_playlist.lecture_id` values 23 and 24 remain, and the largest lecture ID was 5. The test role could not read `lectures_id_seq.last_value` or call `nextval`; run diagnostics as postgres to see its current value. Do not delete orphan rows or reset the sequence. Phase 3 and Phase 4 tables were present and were not changed.

The corrected fixture locks `lectures` and `lecture_playlist`, takes values from `lectures_id_seq` forward with `nextval`, and skips any value already in either table. Sequence values may advance even if a later statement fails. The fixture commits only on success. Stop any other fixture process and review the SQL before running. The cleanup script is separate, destructive to fixture-owned rows only, and refuses changed fixture data and references; it is never run automatically. Review it and its target before any manual use.

From repository root in PowerShell, as the same local administrator (password prompts remain local):

```powershell
$ErrorActionPreference = 'Stop'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
function Invoke-FixtureSql([string] $File) {
    & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --file=$File
    if ($LASTEXITCODE -ne 0) { throw "SQL failed: $File. Stop and inspect before retrying." }
}
Invoke-FixtureSql 'backend\db\phase2-fixture-diagnostics.sql'
Invoke-FixtureSql 'backend\db\phase2-test-fixtures.sql'
Invoke-FixtureSql 'backend\db\phase2-fixture-diagnostics.sql'
Invoke-FixtureSql 'backend\db\phase2-test-postflight.sql'
Invoke-FixtureSql 'backend\db\phase3-test-fixtures-rollback.sql'
```

The first diagnostics should show zero fixture users, lectures and questions. The second should show six users, five lectures and five fixture questions; orphan rows should remain unchanged. Phase 3 rollback-only checks do not prove durable HTTP/API persistence. Do not rerun Phase 3 or Phase 4 migrations. These corrected commands and cleanup changes have not yet been executed against PostgreSQL.

## Phase 5 integrity migration (isolated test database only)

A read-only preflight was run successfully as the restricted test role. Review `phase5-test-integrity.sql` and both verification scripts before proceeding. The migration is transactional and will abort on ownership mismatches or unexpected original constraints. It changes order uniqueness and adds a non-null `participant_id` to quiz snapshots; integrations that insert snapshots must supply that field. No Phase 3 or Phase 4 migration is rerun. Ensure the backup is current and independently verified before applying; existing fixture data has changed since the earlier backup.

```powershell
Set-Location (git rev-parse --show-toplevel)
$ErrorActionPreference = 'Stop'
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
function Invoke-Phase5Sql([string] $File) {
    & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --file=$File
    if ($LASTEXITCODE -ne 0) { throw "SQL failed: $File. Stop and inspect before proceeding." }
}
Invoke-Phase5Sql 'backend\db\phase5-test-preflight.sql'
Invoke-Phase5Sql 'backend\db\phase5-test-integrity.sql'
Invoke-Phase5Sql 'backend\db\phase5-test-postflight.sql'
```

This block has not been run by the assistant. The separate Phase 6 enrollment migration is not included: enrollment needs security review, initial administrator bootstrap, rate limiting, and test-database validation before activation.
