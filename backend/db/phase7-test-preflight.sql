BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong test target'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='tmr_identity_provisioner' AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN RAISE EXCEPTION 'Restricted identity worker role required before migration'; END IF;
 IF pg_has_role('sc3020_tester','tmr_identity_provisioner','MEMBER') THEN RAISE EXCEPTION 'Application role can assume identity role'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='tmr_identity_provisioner') THEN RAISE EXCEPTION 'Identity role must not belong to other roles'; END IF;
 IF to_regclass('public.participant_asleep_identities') IS NULL OR to_regclass('public.users') IS NULL THEN RAISE EXCEPTION 'Missing Phase 3 dependency'; END IF;
 IF has_any_column_privilege('sc3020_tester','public.participant_asleep_identities','INSERT') THEN RAISE EXCEPTION 'Unexpected existing identity insertion privilege'; END IF;
 IF to_regclass('public.asleep_identity_reconciliation_audit') IS NOT NULL THEN RAISE EXCEPTION 'Reconciliation audit table already exists'; END IF;
 IF to_regclass('public.asleep_identity_claims') IS NOT NULL THEN RAISE EXCEPTION 'Phase 7 object already exists; inspect before retry'; END IF;
END $$;
SELECT 'phase7 preflight passed; existing identities are preserved and require provenance review' AS result;
COMMIT;