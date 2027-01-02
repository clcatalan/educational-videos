-- Disposable SQL test, rolled back. Production audit must use a separately
-- administered database and separate writer credentials; never apply there.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong disposable target'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('tmr_phase67_disposable_audit_writer','tmr_phase67_disposable_audit_issuer')) OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='controlled_audit') THEN RAISE EXCEPTION 'Fixture names already exist'; END IF;
END $$;
CREATE ROLE tmr_phase67_disposable_audit_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE tmr_phase67_disposable_audit_issuer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA controlled_audit AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA controlled_audit FROM PUBLIC;
CREATE TABLE controlled_audit.events(event_id uuid PRIMARY KEY,producer text NOT NULL CHECK(producer IN ('identity_worker','invitation_issuer')),action text NOT NULL CHECK(action IN ('identity_provision_attempt','identity_session_read','invitation_issue_attempt')),actor_id integer,participant_id integer NOT NULL CHECK(participant_id>0),recorded_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON controlled_audit.events FROM PUBLIC;
CREATE VIEW controlled_audit.identity_events AS SELECT event_id,producer,action,actor_id,participant_id FROM controlled_audit.events WHERE producer='identity_worker' AND action IN ('identity_provision_attempt','identity_session_read') WITH LOCAL CHECK OPTION;
CREATE VIEW controlled_audit.issuer_events AS SELECT event_id,producer,action,actor_id,participant_id FROM controlled_audit.events WHERE producer='invitation_issuer' AND action='invitation_issue_attempt' AND actor_id IS NOT NULL WITH LOCAL CHECK OPTION;
REVOKE ALL ON controlled_audit.identity_events,controlled_audit.issuer_events FROM PUBLIC;
GRANT USAGE ON SCHEMA controlled_audit TO tmr_phase67_disposable_audit_writer,tmr_phase67_disposable_audit_issuer;
GRANT INSERT(event_id,producer,action,actor_id,participant_id) ON controlled_audit.identity_events TO tmr_phase67_disposable_audit_writer;
GRANT INSERT(event_id,producer,action,actor_id,participant_id) ON controlled_audit.issuer_events TO tmr_phase67_disposable_audit_issuer;

SET LOCAL ROLE tmr_phase67_disposable_audit_writer;
INSERT INTO controlled_audit.identity_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000001','identity_worker','identity_provision_attempt',NULL,1);
DO $$ BEGIN
 BEGIN PERFORM count(*) FROM controlled_audit.events; RAISE EXCEPTION 'audit read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE controlled_audit.events SET action='invitation_issue_attempt' WHERE false; RAISE EXCEPTION 'audit update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM controlled_audit.events WHERE false; RAISE EXCEPTION 'audit delete unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO controlled_audit.issuer_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000002','invitation_issuer','invitation_issue_attempt',2,1); RAISE EXCEPTION 'cross-producer insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO controlled_audit.identity_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000003','invitation_issuer','invitation_issue_attempt',2,1); RAISE EXCEPTION 'check option unexpectedly bypassed'; EXCEPTION WHEN with_check_option_violation THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE tmr_phase67_disposable_audit_issuer;
INSERT INTO controlled_audit.issuer_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000004','invitation_issuer','invitation_issue_attempt',2,1);
DO $$ BEGIN
 BEGIN PERFORM count(*) FROM controlled_audit.events; RAISE EXCEPTION 'issuer audit read unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE controlled_audit.events SET action='identity_session_read' WHERE false; RAISE EXCEPTION 'issuer audit update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM controlled_audit.events WHERE false; RAISE EXCEPTION 'issuer audit delete unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO controlled_audit.identity_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000005','identity_worker','identity_session_read',NULL,1); RAISE EXCEPTION 'issuer cross-producer insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO controlled_audit.issuer_events(event_id,producer,action,actor_id,participant_id) VALUES('00000000-0000-4000-8000-000000000006','identity_worker','identity_session_read',NULL,1); RAISE EXCEPTION 'issuer check option unexpectedly bypassed'; EXCEPTION WHEN with_check_option_violation THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'Disposable append-only audit SQL checks passed' AS result;
ROLLBACK;
