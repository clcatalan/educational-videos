-- Disposable cluster roles only. Configure restrictive pg_hba rules first.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong disposable target'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('tmr_phase67_app_login','tmr_phase67_identity_login')) THEN RAISE EXCEPTION 'A disposable login role already exists'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('tmr_phase67_disposable_app','tmr_phase67_disposable_identity') AND NOT (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit))<>2 THEN RAISE EXCEPTION 'Unexpected NOLOGIN role configuration'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname IN ('tmr_phase67_disposable_app','tmr_phase67_disposable_identity')) THEN RAISE EXCEPTION 'Unexpected role membership'; END IF;
 EXECUTE format('CREATE ROLE tmr_phase67_app_login LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1 VALID UNTIL %L',clock_timestamp()+interval '1 day');
 EXECUTE format('CREATE ROLE tmr_phase67_identity_login LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 1 VALID UNTIL %L',clock_timestamp()+interval '1 day');
END $$;
GRANT CONNECT ON DATABASE tmr_phase67_privilege_disposable TO tmr_phase67_app_login,tmr_phase67_identity_login;
GRANT tmr_phase67_disposable_app TO tmr_phase67_app_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT tmr_phase67_disposable_identity TO tmr_phase67_identity_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
COMMIT;
