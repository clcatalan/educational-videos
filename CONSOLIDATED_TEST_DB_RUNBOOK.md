# Consolidated isolated test-database migration runbook

Run the script below from the repository root as the operator who can authenticate locally as `postgres`. It targets `tmr_phase1_test`, creates a fresh backup, lists the archive, restores it into a new disposable database, compares selected table counts, and runs the reviewed Phase 5 preflight, migration and postflight only if Phase 5 is not already committed. It stops on errors. The restoration check and selected counts are evidence of a restore, not a complete comparison of every value or ACL. Keep the backup and restore-check database.

```powershell
Set-Location (git rev-parse --show-toplevel)
.\backend\db\run-reviewed-test-migrations.ps1
```

**Phase 6 and Phase 7 are blocked and are not executed by this script.** Phase 6 grants the application role the ability to issue/revoke enrollment and access credentials; its newly implemented shared database limiter needs PostgreSQL verification and retention/proxy review; administrator bootstrap identity proofing, the new token-scope migration and least-privilege grants, token delivery and deployment security also require review. Until an administrator-scoped token is provisioned, existing unscoped tokens have participant privileges only. Phase 7 grants the application role the ability to create identity mappings and mutate provisioning claims; those privileges and reconciliation of uncertain provider calls require review. Do not enable either migration or the identity endpoint for participants until those issues are resolved. Phase 3 and Phase 4 are already applied and must not be rerun.

Phase 5 was reviewed against the isolated schema and its read-only preflight passed. It preserves existing rows and backfills the newly added quiz-snapshot participant column after ownership checks. The script validates the final constraints and checks selected row counts. It has not been executed in this session. If state or a postflight check is unexpected, stop and inspect; do not manually remove constraints or rerun migrations blindly.