BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong target'; END IF;
 IF to_regclass('public.users') IS NULL OR to_regclass('public.participant_access_tokens') IS NULL OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sc3020_tester') THEN RAISE EXCEPTION 'Missing dependencies'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='participant_access_tokens' AND column_name='credential_scope') OR has_table_privilege('sc3020_tester','public.participant_access_tokens','INSERT') OR has_column_privilege('sc3020_tester','public.participant_access_tokens','token_digest','INSERT') THEN RAISE EXCEPTION 'Unexpected token schema or existing insert privilege'; END IF;
 IF to_regclass('public.enrollment_rate_limits') IS NOT NULL THEN RAISE EXCEPTION 'Rate-limit table already exists'; END IF;
 IF to_regclass('public.participant_enrollment_invites') IS NOT NULL THEN RAISE EXCEPTION 'Enrollment table already exists'; END IF;
END $$;
SELECT 'phase6 preflight passed' AS result;
COMMIT;
