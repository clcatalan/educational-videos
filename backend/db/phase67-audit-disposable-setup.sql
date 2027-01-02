-- Proposed dedicated disposable audit database only; never run on a study DB.
-- Requires an independently created restricted LOGIN roles tmr_audit_identity_writer and tmr_audit_issuer_writer.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_audit_disposable' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong dedicated audit target'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('tmr_audit_identity_writer','tmr_audit_issuer_writer') AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))<>2 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname IN ('tmr_audit_identity_writer','tmr_audit_issuer_writer')) THEN RAISE EXCEPTION 'Restricted audit writer roles required'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='controlled_audit') THEN RAISE EXCEPTION 'Audit schema already exists'; END IF;
END $$;
CREATE SCHEMA controlled_audit AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA controlled_audit FROM PUBLIC;
CREATE TABLE controlled_audit.events(event_id uuid PRIMARY KEY,producer text NOT NULL CHECK(producer IN ('identity_worker','invitation_issuer')),action text NOT NULL CHECK(action IN ('identity_provision_attempt','identity_session_read','invitation_issue_attempt')),actor_id integer,participant_id integer NOT NULL CHECK(participant_id>0),recorded_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON controlled_audit.events FROM PUBLIC;
CREATE VIEW controlled_audit.identity_events AS SELECT event_id,producer,action,actor_id,participant_id FROM controlled_audit.events WHERE producer='identity_worker' AND action IN ('identity_provision_attempt','identity_session_read') WITH LOCAL CHECK OPTION;
CREATE VIEW controlled_audit.issuer_events AS SELECT event_id,producer,action,actor_id,participant_id FROM controlled_audit.events WHERE producer='invitation_issuer' AND action='invitation_issue_attempt' AND actor_id IS NOT NULL WITH LOCAL CHECK OPTION;
REVOKE ALL ON controlled_audit.identity_events,controlled_audit.issuer_events FROM PUBLIC;
GRANT USAGE ON SCHEMA controlled_audit TO tmr_audit_identity_writer,tmr_audit_issuer_writer;
GRANT INSERT(event_id,producer,action,actor_id,participant_id) ON controlled_audit.identity_events TO tmr_audit_identity_writer;
GRANT INSERT(event_id,producer,action,actor_id,participant_id) ON controlled_audit.issuer_events TO tmr_audit_issuer_writer;
COMMIT;
