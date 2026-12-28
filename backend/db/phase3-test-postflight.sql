-- Postflight is read-only and prints schema metadata, not research records.
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' THEN RAISE EXCEPTION 'Wrong database'; END IF;
 IF to_regclass('public.sleep_events') IS NULL OR to_regclass('public.participant_access_tokens') IS NULL
 THEN RAISE EXCEPTION 'Expected migrations are absent'; END IF;
 IF EXISTS (SELECT 1 FROM users WHERE protocol_version <> 'legacy') THEN RAISE EXCEPTION 'Unexpected historical protocol assignment'; END IF;
END $$;
SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns
 WHERE table_schema='public' AND table_name IN ('participant_asleep_identities','participant_access_tokens','sleep_sessions','sleep_events','sleep_session_summaries','sleep_session_quiz_snapshots') ORDER BY table_name,ordinal_position;
SELECT c.conrelid::regclass AS table_name,c.conname,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
 WHERE c.conrelid IN ('public.participant_asleep_identities'::regclass,'public.participant_access_tokens'::regclass,'public.sleep_sessions'::regclass,'public.sleep_events'::regclass,'public.sleep_session_summaries'::regclass,'public.sleep_session_quiz_snapshots'::regclass) ORDER BY 1,2;
SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('participant_asleep_identities','participant_access_tokens','sleep_sessions','sleep_events','sleep_session_summaries','sleep_session_quiz_snapshots') ORDER BY tablename,indexname;
SELECT name,has_table_privilege('sc3020_tester',name,'SELECT') AS can_select,has_table_privilege('sc3020_tester',name,'INSERT') AS can_insert
 FROM unnest(ARRAY['public.participant_asleep_identities','public.participant_access_tokens','public.sleep_sessions','public.sleep_events','public.sleep_session_summaries','public.sleep_session_quiz_snapshots']) name;
COMMIT;
