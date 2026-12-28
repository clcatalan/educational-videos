-- Read-only guard: run before any migration against the disposable database.
BEGIN READ ONLY;
DO $$
DECLARE n integer;
BEGIN
 IF current_database() <> 'tmr_phase1_test' OR current_user <> 'postgres'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Expected postgres on local tmr_phase1_test'; END IF;
 SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema='public'
 AND (table_name,column_name,data_type) IN (('users','id','integer'),('lectures','id','integer'),('quiz_attempts','id','integer'));
 IF n <> 3 THEN RAISE EXCEPTION 'Missing migration foreign-key dependencies'; END IF;
 IF to_regclass('public.study_orders') IS NULL OR to_regclass('public.study_order_items') IS NULL THEN RAISE EXCEPTION 'Missing Phase 2 tables'; END IF;
 IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='protocol_version')
 OR to_regclass('public.sleep_sessions') IS NOT NULL OR to_regclass('public.sleep_events') IS NOT NULL
 OR to_regclass('public.participant_asleep_identities') IS NOT NULL OR to_regclass('public.sleep_session_summaries') IS NOT NULL
 OR to_regclass('public.sleep_session_quiz_snapshots') IS NOT NULL OR to_regclass('public.participant_access_tokens') IS NOT NULL
 THEN RAISE EXCEPTION 'One or more target objects already exist; review before proceeding'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sc3020_tester') THEN RAISE EXCEPTION 'Missing test role'; END IF;
END $$;
SELECT current_database() AS target, current_user AS administrator, 'preflight passed' AS result;
COMMIT;
