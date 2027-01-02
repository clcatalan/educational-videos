# Phase 6/7 service and audit preparation

No migration or service deployment is approved by this document. The web process rejects `ASLEEP_SERVER_API_KEY`, `IDENTITY_DATABASE_URL`, `ISSUER_DATABASE_URL`, and `AUDIT_DATABASE_URL`; it uses only its own mTLS client key/certificate/CA files. Configure `INVITATION_ISSUER_ORIGIN` and `IDENTITY_WORKER_ORIGIN` as HTTPS origins and the corresponding `_CLIENT_KEY_FILE`, `_CLIENT_CERT_FILE`, and `_CA_FILE` values. An absent origin leaves the relevant route unavailable. The web process validates the participant/admin credential before forwarding it; each service independently verifies the bearer credential again and checks the pinned client certificate.

The separately run entry points are `node backend/identity-worker.js` and `node backend/invitation-issuer.js`. Their private environments require, respectively, `IDENTITY_DATABASE_URL` or `ISSUER_DATABASE_URL`, plus `AUTH_READ_DATABASE_URL`, `AUDIT_DATABASE_URL`, `SERVICE_TLS_KEY_FILE`, `SERVICE_TLS_CERT_FILE`, `SERVICE_TLS_CA_FILE`, `SERVICE_CLIENT_FINGERPRINT`, and `SERVICE_PORT`; only the identity worker receives `ASLEEP_SERVER_API_KEY`. The three database usernames must differ and the audit database must differ from the service database; localhost and loopback aliases are treated as the same host. Remote database URLs must specify `sslmode=verify-full`; administrators must also verify CA trust and PostgreSQL client behavior in the deployed environment. Keep credentials in an approved secret manager, not source or command history. The startup checks database connectivity before listening; `/health` requires a trusted pinned mTLS client and checks connectivity, not complete privilege correctness or live provider availability. No standalone deployment has been tested. TLS termination, database transport security, secret permissions, authenticated health monitoring and service supervision require operational review.

`phase6-issuer-test-grants.sql` is an unapplied proposal for a distinct issuer role; it does not grant the ordinary app role invitation INSERT. The independently controlled audit database proposal is `phase67-audit-disposable-setup.sql`, guarded to a separate database that has not been created. Its separate insert-only checked views limit identity and issuer writers to their own event categories. The owner controls and can alter the table; compromised services can fabricate or omit their own audit events; the database must be separately administered, backed up, monitored and access controlled. This is append-only for the restricted writers, not a proof of tamper resistance. An audit append represents an attempt; the later study-database commit may fail. The user successfully ran the disposable audit and issuer SQL tests on PostgreSQL and confirmed rollback; these do not establish deployed audit ownership, separate database operation, or tamper resistance.

For administrator review, the following tests target only the existing disposable privilege database and roll back their synthetic schemas, rows, grants and newly created test roles. They do not run migrations or alter existing research roles. The user previously ran both successfully. The audit script has since gained reverse issuer denial checks; rerun that script to verify the new checks, and stop if it reports an error:

```powershell
$ErrorActionPreference = 'Stop'
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
foreach ($script in @('backend\db\phase67-disposable-issuer-test.sql', 'backend\db\phase67-disposable-audit-test.sql')) {
  & $psql --host=127.0.0.1 --port=5432 --username=postgres `
    --dbname=tmr_phase67_privilege_disposable --password `
    --set=ON_ERROR_STOP=1 --file=$script
  if ($LASTEXITCODE -ne 0) { throw "Disposable test failed: $script. Stop and inspect." }
}
```

The existing disabled disposable login roles and scoped HBA rules remain in place as requested. Their later optional cleanup is described in `PHASE67_DISPOSABLE_CLEANUP.md`; do not perform it now.


For the new web guard PostgreSQL test, use an interactive PowerShell console from `backend`:

```powershell
$env:DISPOSABLE_TEST_DATABASE_URL = 'postgresql://postgres@127.0.0.1:5432/tmr_phase67_privilege_disposable'
$env:DISPOSABLE_INTERACTIVE_PASSWORD = '1'
node test/webDatabaseGuard.disposable.integration.test.js
if ($LASTEXITCODE -ne 0) { throw 'Guard test failed; stop and inspect.' }
```

The test requires a private terminal and prompts without echo. It creates only uniquely named synthetic roles and objects in an explicit transaction and verifies rollback. The role checks use `SET ROLE`; they do not replace separate authenticated login tests. The safe role guard rejects all role memberships and executable custom SECURITY DEFINER functions, so any exception requires security review rather than a broad bypass.
