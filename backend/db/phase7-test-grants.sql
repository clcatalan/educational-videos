-- Proposed only: separate login with no membership in the web role is required.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong test target'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='tmr_identity_provisioner' AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN RAISE EXCEPTION 'A restricted, separately authenticated identity role is required'; END IF;
 IF pg_has_role('sc3020_tester','tmr_identity_provisioner','MEMBER') THEN RAISE EXCEPTION 'Application role must not inherit or assume identity role'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='tmr_identity_provisioner') THEN RAISE EXCEPTION 'Identity role must not belong to other roles'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE c.oid IN ('public.asleep_identity_claims'::regclass,'public.participant_asleep_identities'::regclass,'public.asleep_identity_reconciliation_audit'::regclass) AND r.rolname='tmr_identity_provisioner') THEN RAISE EXCEPTION 'Identity role must not own protected objects'; END IF;
END $$;
REVOKE ALL ON public.asleep_identity_claims, public.asleep_identity_reconciliation_audit, public.participant_asleep_identities FROM PUBLIC, sc3020_tester;
REVOKE INSERT(participant_id,state), UPDATE(state,sdk_user_id,updated_at) ON public.asleep_identity_claims FROM sc3020_tester;
REVOKE INSERT(participant_id,asleep_user_id,verified_at) ON public.participant_asleep_identities FROM sc3020_tester;
REVOKE INSERT(actor_id,participant_id,action) ON public.asleep_identity_reconciliation_audit FROM sc3020_tester;
GRANT SELECT ON public.asleep_identity_claims, public.participant_asleep_identities TO sc3020_tester;
GRANT SELECT ON public.asleep_identity_claims, public.participant_asleep_identities TO tmr_identity_provisioner;
GRANT INSERT(participant_id,state), UPDATE(state,sdk_user_id,updated_at) ON public.asleep_identity_claims TO tmr_identity_provisioner;
GRANT INSERT(participant_id,asleep_user_id,verified_at) ON public.participant_asleep_identities TO tmr_identity_provisioner;
GRANT INSERT(actor_id,participant_id,action) ON public.asleep_identity_reconciliation_audit TO tmr_identity_provisioner;
DO $$ BEGIN
 IF has_any_column_privilege('sc3020_tester','public.asleep_identity_claims','INSERT') OR has_any_column_privilege('sc3020_tester','public.asleep_identity_claims','UPDATE') OR has_table_privilege('sc3020_tester','public.asleep_identity_claims','DELETE') OR has_any_column_privilege('sc3020_tester','public.participant_asleep_identities','INSERT') OR has_any_column_privilege('sc3020_tester','public.participant_asleep_identities','UPDATE') OR has_table_privilege('sc3020_tester','public.participant_asleep_identities','DELETE') OR has_any_column_privilege('sc3020_tester','public.asleep_identity_reconciliation_audit','INSERT') OR has_any_column_privilege('sc3020_tester','public.asleep_identity_reconciliation_audit','UPDATE') OR has_table_privilege('sc3020_tester','public.asleep_identity_reconciliation_audit','DELETE') THEN RAISE EXCEPTION 'Application role retains inherited write privileges'; END IF;
END $$;
COMMIT;
