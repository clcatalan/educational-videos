# Review-only cleanup for disposable login roles and scoped HBA rules

Do not run until the independent tests are complete and the administrator confirms the two temporary login roles are disabled, their password verifiers are null, and no sessions remain. The user verified that both temporary LOGIN roles were disabled, their passwords were cleared, and neither role had active connections. Verify these conditions again before cleanup. Do not change `tmr_phase67_disposable_app`, `tmr_phase67_disposable_identity`, any research role, or either research database. Never use DROP OWNED, CASCADE, forced disconnection or an automatic database deletion.

Connect as postgres only to `tmr_phase67_privilege_disposable`, with a local password prompt. First inspect:

```sql
SELECT rolname, rolcanlogin, rolpassword IS NULL AS password_cleared
FROM pg_authid
WHERE rolname IN ('tmr_phase67_app_login','tmr_phase67_identity_login')
ORDER BY rolname;
SELECT usename, count(*) FROM pg_stat_activity
WHERE usename IN ('tmr_phase67_app_login','tmr_phase67_identity_login') GROUP BY usename;
SELECT r.rolname AS member, p.rolname AS granted_role
FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles p ON p.oid=m.roleid
WHERE r.rolname IN ('tmr_phase67_app_login','tmr_phase67_identity_login');
```

Stop if either role is missing, can log in, has a password verifier, has an active session, or has unexpected memberships. If approved, the following transaction checks the target again and removes only the two named temporary LOGIN roles. `DROP ROLE` without CASCADE will fail on unexpected dependencies; in that case stop and inspect, rather than dropping owned objects.

```sql
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong disposable target'; END IF;
 IF (SELECT count(*) FROM pg_authid WHERE rolname IN ('tmr_phase67_app_login','tmr_phase67_identity_login') AND NOT rolcanlogin AND rolpassword IS NULL)<>2 THEN RAISE EXCEPTION 'Temporary logins are not both disabled and cleared'; END IF;
 IF EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename IN ('tmr_phase67_app_login','tmr_phase67_identity_login')) THEN RAISE EXCEPTION 'Temporary login has an active session'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid WHERE r.rolname IN ('tmr_phase67_app_login','tmr_phase67_identity_login')) THEN RAISE EXCEPTION 'Temporary login role has members'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles p ON p.oid=m.roleid WHERE (r.rolname='tmr_phase67_app_login' AND p.rolname<>'tmr_phase67_disposable_app') OR (r.rolname='tmr_phase67_identity_login' AND p.rolname<>'tmr_phase67_disposable_identity')) THEN RAISE EXCEPTION 'Unexpected membership'; END IF;
END $$;
REVOKE CONNECT ON DATABASE tmr_phase67_privilege_disposable FROM tmr_phase67_app_login,tmr_phase67_identity_login;
REVOKE tmr_phase67_disposable_app FROM tmr_phase67_app_login;
REVOKE tmr_phase67_disposable_identity FROM tmr_phase67_identity_login;
DROP ROLE tmr_phase67_app_login,tmr_phase67_identity_login;
COMMIT;
```

After successful role removal, back up the *current* HBA file and manually remove only the four exact rules for these two login names. Do not blindly restore the earlier backup: it could erase other legitimate changes made since it was created. Inspect `pg_hba_file_rules` for errors and rule ordering, reload with `SELECT pg_reload_conf()`, and verify the remaining rules and server connectivity. The reported previous backup is `C:/Program Files/PostgreSQL/18/data/pg_hba.conf.backup_20261229_153901`. No cleanup has been performed by the agent.
