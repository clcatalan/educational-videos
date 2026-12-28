-- Read-only preflight; safe for the restricted role on the isolated test database.
BEGIN READ ONLY;
DO $$ DECLARE bad integer; BEGIN
 IF current_database() <> 'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Wrong target'; END IF;
 IF to_regclass('public.study_orders') IS NULL OR to_regclass('public.sleep_sessions') IS NULL OR to_regclass('public.sleep_session_quiz_snapshots') IS NULL OR to_regclass('public.quiz_attempts') IS NULL THEN RAISE EXCEPTION 'Missing dependencies'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_user_id_study_day_order_kind_key') OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.quiz_attempts'::regclass AND conname='quiz_attempts_phase_check') THEN RAISE EXCEPTION 'Unexpected original constraints'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sleep_session_quiz_snapshots' AND column_name='participant_id') OR EXISTS(SELECT 1 FROM pg_constraint WHERE conname IN ('study_orders_protocol_day_kind_key','quiz_attempts_id_owner_lecture_key','snapshot_session_owner_fkey','snapshot_quiz_owner_lecture_fkey') AND connamespace='public'::regnamespace) THEN RAISE EXCEPTION 'Target objects already exist'; END IF;
 SELECT count(*) INTO bad FROM sleep_session_quiz_snapshots s LEFT JOIN sleep_sessions x ON x.id=s.session_id LEFT JOIN quiz_attempts q ON q.id=s.quiz_attempt_id WHERE x.id IS NULL OR q.id IS NULL OR x.participant_id<>q.user_id OR s.lecture_id<>q.lecture_id;
 IF bad<>0 THEN RAISE EXCEPTION 'Snapshot ownership violations: %',bad; END IF;
 SELECT count(*) INTO bad FROM quiz_attempts WHERE phase NOT IN ('pre_sleep','post_sleep','delayed_post_sleep') OR phase IS NULL;
 IF bad<>0 THEN RAISE EXCEPTION 'Unsupported quiz phases: %',bad; END IF;
 SELECT count(*) INTO bad FROM (SELECT user_id,protocol_version,study_day,order_kind FROM study_orders GROUP BY 1,2,3,4 HAVING count(*)>1) d;
 IF bad<>0 THEN RAISE EXCEPTION 'Duplicate protocol orders: %',bad; END IF;
END $$;
SELECT 'phase5 preflight passed' AS result;
COMMIT;
