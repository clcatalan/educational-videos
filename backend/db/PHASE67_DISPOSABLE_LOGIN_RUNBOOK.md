# Disposable login and recording tests ? review before execution

These commands create only `tmr_phase67_app_login` and `tmr_phase67_identity_login`, with one-day expiry, no elevated privileges and one explicitly assigned test-role membership each. They do not alter existing research roles or databases. PostgreSQL roles are cluster-wide, and other databases may grant CONNECT to PUBLIC: **do not create the LOGIN roles until the HBA rules below are installed and verified first.** The role membership grants add membership records for the new login roles; they do not change attributes or memberships of the existing NOLOGIN roles themselves.

At the very top of `pg_hba.conf`, ahead of any broader matching rule, an administrator must add these rules (the lines affect only the two new login names). The first line permits only local TCP to the disposable database; the other lines reject these identities over all other local/TCP connections:

```text
host  tmr_phase67_privilege_disposable  tmr_phase67_app_login,tmr_phase67_identity_login  127.0.0.1/32  scram-sha-256
host  all  tmr_phase67_app_login,tmr_phase67_identity_login  0.0.0.0/0  reject
host  all  tmr_phase67_app_login,tmr_phase67_identity_login  ::/0  reject
local all  tmr_phase67_app_login,tmr_phase67_identity_login  reject
```

Confirm that the server uses this HBA file, that these are the first matching rules (including included files), and that the file has no errors before creating logins. Reloading changes server authentication configuration, but the proposed entries match only the two new names. If the configuration cannot be established safely, stop; the SQL alone does not isolate LOGIN roles from other databases with PUBLIC CONNECT. Administrator password prompts are local and are not supplied as arguments.

From the repository root:

```powershell
$ErrorActionPreference = 'Stop'
$psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe'
& $psql -h 127.0.0.1 -p 5432 -U postgres -d tmr_phase67_privilege_disposable -W -v ON_ERROR_STOP=1 -c 'SELECT pg_reload_conf();'
if ($LASTEXITCODE -ne 0) { throw 'HBA reload failed.' }
& $psql -h 127.0.0.1 -p 5432 -U postgres -d tmr_phase67_privilege_disposable -W -v ON_ERROR_STOP=1 -c 'SELECT rule_number,file_name,line_number,type,database,user_name,address,auth_method,error FROM pg_hba_file_rules ORDER BY rule_number;'
if ($LASTEXITCODE -ne 0) { throw 'HBA inspection failed.' }
# Stop here unless the four rules are first for the two names and every error is null.
& $psql -h 127.0.0.1 -p 5432 -U postgres -d tmr_phase67_privilege_disposable -W -v ON_ERROR_STOP=1 -f 'backend\db\phase67-login-roles.sql'
if ($LASTEXITCODE -ne 0) { throw 'Disposable role creation failed; inspect before retrying.' }
# Each command prompts for postgres, then asks twice for a NEW temporary login password.
& $psql -h 127.0.0.1 -p 5432 -U postgres -d tmr_phase67_privilege_disposable -W -c '\password tmr_phase67_app_login'
if ($LASTEXITCODE -ne 0) { throw 'App login password setup failed.' }
& $psql -h 127.0.0.1 -p 5432 -U postgres -d tmr_phase67_privilege_disposable -W -c '\password tmr_phase67_identity_login'
if ($LASTEXITCODE -ne 0) { throw 'Identity login password setup failed.' }
& $psql -h 127.0.0.1 -p 5432 -U tmr_phase67_app_login -d tmr_phase67_privilege_disposable -W -v ON_ERROR_STOP=1 -f 'backend\db\phase67-app-login-check.sql'
if ($LASTEXITCODE -ne 0) { throw 'App login or denied-role check failed.' }
& $psql -h 127.0.0.1 -p 5432 -U tmr_phase67_identity_login -d tmr_phase67_privilege_disposable -W -v ON_ERROR_STOP=1 -f 'backend\db\phase67-identity-login-check.sql'
if ($LASTEXITCODE -ne 0) { throw 'Identity login check failed.' }
```

The app test runs under `session_user=tmr_phase67_app_login`, sets its own restricted group role and catches only SQLSTATE 42501 from an attempted identity-role switch. The identity test verifies its own independent login and worker group. These scripts have not been executed. Passwords are entered into psql prompts; PostgreSQL stores password verifiers. Password expiry does not drop the roles; review and disable them later through the approved administrative process.

After that, the revised rollback-only SQL harness may be run with the command in `PHASE6_PHASE7_READINESS.md`. The actual recording route integration test additionally uses a separate admin connection for synthetic setup and executes route queries with `SET LOCAL ROLE tmr_phase67_disposable_app`; this is role-restricted query evidence, not independent login evidence. To run it without placing a password in a file or command, use a private interactive terminal from the backend directory:

```powershell
Set-Location backend
$env:DISPOSABLE_TEST_DATABASE_URL = 'postgresql://postgres@127.0.0.1/tmr_phase67_privilege_disposable'
$env:DISPOSABLE_INTERACTIVE_PASSWORD = '1'
try {
    node test/disposableRecording.integration.test.js
    if ($LASTEXITCODE -ne 0) { throw 'Disposable recording integration test failed.' }
} finally {
    Remove-Item Env:DISPOSABLE_TEST_DATABASE_URL -ErrorAction SilentlyContinue
    Remove-Item Env:DISPOSABLE_INTERACTIVE_PASSWORD -ErrorAction SilentlyContinue
}
```

The test prompts locally with echo disabled; the password remains in process memory only and is not written to the repository. Provider and participant authentication are simulated. The harness source is read to build its transactional synthetic setup; no research data are accessed and the transaction rolls back. This test has not passed yet: this session lacked the administrator password.
