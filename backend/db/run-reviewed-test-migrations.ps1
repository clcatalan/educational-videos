# Isolated test database only. Phase 6 and Phase 7 are blocked pending security review.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$pgbin = 'C:\Program Files\PostgreSQL\18\bin'
$stamp = Get-Date -Format 'yyyyMMddHHmmss'
$backup = Join-Path $env:USERPROFILE "tmr_phase1_test_reviewed_$stamp.dump"
$restoreDb = "tmr_ureca_restore_$stamp"
if (Test-Path -LiteralPath $backup) { throw 'Backup path exists; stop.' }
function Assert-Native([string] $Message) { if ($LASTEXITCODE -ne 0) { throw $Message } }
function Invoke-TestSql([string] $File) {
    & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --file=$File
    Assert-Native "SQL failed: $File. Inspect state before retrying."
}
& "$pgbin\pg_dump.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --format=custom --file=$backup
Assert-Native 'Backup failed; stop.'
& "$pgbin\pg_restore.exe" --list $backup | Out-Null
Assert-Native 'Backup archive listing failed; stop.'
& "$pgbin\createdb.exe" --host=127.0.0.1 --username=postgres --maintenance-db=postgres $restoreDb
Assert-Native 'Restore-check database creation failed; stop.'
& "$pgbin\pg_restore.exe" --host=127.0.0.1 --username=postgres --dbname=$restoreDb --exit-on-error --no-owner --no-acl $backup
Assert-Native 'Backup restoration failed; stop.'
$countSql = "SELECT (SELECT count(*) FROM public.users)::text || ',' || (SELECT count(*) FROM public.lectures)::text || ',' || (SELECT count(*) FROM public.quiz_attempts)::text || ',' || (SELECT count(*) FROM public.study_orders)::text || ',' || (SELECT count(*) FROM public.study_order_items)::text || ',' || (SELECT count(*) FROM public.sleep_sessions)::text || ',' || (SELECT count(*) FROM public.sleep_events)::text || ',' || (SELECT count(*) FROM public.sleep_session_quiz_snapshots)::text"
$source = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$countSql
Assert-Native 'Source verification failed.'
$restored = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=$restoreDb --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$countSql
Assert-Native 'Restore verification failed.'
if ($source -ne $restored) { throw 'Restored selected counts differ; stop.' }
$stateSql = "SELECT CASE WHEN EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_user_id_study_day_order_kind_key') AND NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_protocol_day_kind_key') THEN 'unapplied' WHEN NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_user_id_study_day_order_kind_key') AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_protocol_day_kind_key') THEN 'applied' ELSE 'unexpected' END"
$state = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$stateSql
Assert-Native 'Phase 5 state check failed.'
if ($state -eq 'unapplied') {
    Invoke-TestSql 'backend\db\phase5-test-preflight.sql'
    Invoke-TestSql 'backend\db\phase5-test-integrity.sql'
} elseif ($state -ne 'applied') { throw 'Unexpected Phase 5 state; inspect before continuing.' }
Invoke-TestSql 'backend\db\phase5-test-postflight.sql'
$final = & "$pgbin\psql.exe" --host=127.0.0.1 --username=postgres --dbname=tmr_phase1_test --set=ON_ERROR_STOP=1 --tuples-only --no-align --command=$countSql
Assert-Native 'Final count verification failed.'
if ($source -ne $final) { throw 'Selected table counts changed during migration; inspect before continuing.' }
Write-Host 'Phase 5 verified. Phase 6 and Phase 7 remain blocked pending security review; they were not executed.'
Write-Host "Backup: $backup. Restore-check database: $restoreDb. Selected counts match; retain both."