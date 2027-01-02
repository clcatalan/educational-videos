\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'tmr_phase67_identity_login' OR current_user<>session_user OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong identity login or target'; END IF;
END $$;
SET LOCAL ROLE tmr_phase67_disposable_identity;
SELECT session_user AS authenticated_login,current_user AS effective_role;
ROLLBACK;
