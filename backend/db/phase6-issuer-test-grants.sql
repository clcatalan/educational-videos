-- Proposed only. Isolated Phase 1 test DB; not applied.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong target'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='tmr_invitation_issuer' AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN RAISE EXCEPTION 'Restricted issuer role required'; END IF;
 IF pg_has_role('sc3020_tester','tmr_invitation_issuer','MEMBER') OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='tmr_invitation_issuer') THEN RAISE EXCEPTION 'Unexpected role membership'; END IF;
 IF has_any_column_privilege('sc3020_tester','public.participant_enrollment_invites','INSERT') THEN RAISE EXCEPTION 'Application retains invitation insert'; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO tmr_invitation_issuer;
GRANT SELECT(id,is_admin) ON public.users TO tmr_invitation_issuer;
GRANT INSERT(token_digest,participant_id,created_by,expires_at),SELECT(participant_id) ON public.participant_enrollment_invites TO tmr_invitation_issuer;
COMMIT;
