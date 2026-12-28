BEGIN READ ONLY;
DO $$ DECLARE n integer; BEGIN
 IF current_database()<>'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong target'; END IF;
 SELECT count(*) INTO n FROM pg_constraint WHERE connamespace='public'::regnamespace AND convalidated AND conname IN ('study_orders_protocol_day_kind_key','quiz_attempts_id_owner_lecture_key','snapshot_session_owner_fkey','snapshot_quiz_owner_lecture_fkey','quiz_attempts_phase_check');
 IF n<>5 THEN RAISE EXCEPTION 'Expected validated constraints missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sleep_session_quiz_snapshots' AND column_name='participant_id' AND is_nullable='NO') THEN RAISE EXCEPTION 'Snapshot participant_id missing'; END IF;
 IF EXISTS(SELECT 1 FROM sleep_session_quiz_snapshots s JOIN sleep_sessions x ON x.id=s.session_id JOIN quiz_attempts q ON q.id=s.quiz_attempt_id WHERE s.participant_id<>x.participant_id OR s.participant_id<>q.user_id OR s.lecture_id<>q.lecture_id) THEN RAISE EXCEPTION 'Snapshot ownership violation'; END IF;
END $$;
SELECT c.conrelid::regclass AS table_name,c.conname,pg_get_constraintdef(c.oid) AS definition,c.convalidated FROM pg_constraint c WHERE c.connamespace='public'::regnamespace AND c.conname IN ('study_orders_protocol_day_kind_key','quiz_attempts_id_owner_lecture_key','snapshot_session_owner_fkey','snapshot_quiz_owner_lecture_fkey','quiz_attempts_phase_check') ORDER BY 1,2;
COMMIT;
