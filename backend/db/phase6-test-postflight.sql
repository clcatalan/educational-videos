BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong target'; END IF;
 IF to_regclass('public.participant_enrollment_invites') IS NULL THEN RAISE EXCEPTION 'Enrollment table missing'; END IF;
 IF NOT has_table_privilege('sc3020_tester','public.participant_enrollment_invites','SELECT') OR NOT has_table_privilege('sc3020_tester','public.participant_enrollment_invites','INSERT') OR NOT has_column_privilege('sc3020_tester','public.participant_enrollment_invites','redeemed_at','UPDATE') OR NOT has_table_privilege('sc3020_tester','public.participant_access_tokens','INSERT') OR NOT has_column_privilege('sc3020_tester','public.participant_access_tokens','revoked_at','UPDATE') THEN RAISE EXCEPTION 'Expected enrollment privileges missing'; END IF;
END $$;
SELECT c.conname,pg_get_constraintdef(c.oid),c.convalidated FROM pg_constraint c WHERE c.conrelid='public.participant_enrollment_invites'::regclass ORDER BY c.conname;
COMMIT;

