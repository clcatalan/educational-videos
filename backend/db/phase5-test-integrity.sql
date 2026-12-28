-- Test database only. Incremental, transactional, requires owner privileges.
-- Review and back up before execution. Never run on tmr_lectures.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' OR current_user <> 'postgres'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Expected postgres on local tmr_phase1_test'; END IF;
 IF EXISTS (SELECT 1 FROM sleep_session_quiz_snapshots s JOIN sleep_sessions x ON x.id=s.session_id JOIN quiz_attempts q ON q.id=s.quiz_attempt_id WHERE x.participant_id<>q.user_id OR s.lecture_id<>q.lecture_id)
 THEN RAISE EXCEPTION 'Existing quiz snapshot ownership mismatch: inspect manually'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_orders'::regclass AND conname='study_orders_user_id_study_day_order_kind_key')
 OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.quiz_attempts'::regclass AND conname='quiz_attempts_phase_check')
 THEN RAISE EXCEPTION 'Unexpected existing constraints; inspect manually'; END IF;
END $$;
ALTER TABLE public.quiz_attempts DROP CONSTRAINT quiz_attempts_phase_check;
ALTER TABLE public.quiz_attempts ADD CONSTRAINT quiz_attempts_phase_check CHECK (phase IN ('pre_sleep','post_sleep','delayed_post_sleep'));
ALTER TABLE public.study_orders DROP CONSTRAINT study_orders_user_id_study_day_order_kind_key;
ALTER TABLE public.study_orders ADD CONSTRAINT study_orders_protocol_day_kind_key UNIQUE(user_id,protocol_version,study_day,order_kind);
ALTER TABLE public.quiz_attempts ADD CONSTRAINT quiz_attempts_id_owner_lecture_key UNIQUE(id,user_id,lecture_id);
ALTER TABLE public.sleep_session_quiz_snapshots ADD COLUMN participant_id INTEGER;
UPDATE public.sleep_session_quiz_snapshots s SET participant_id=x.participant_id FROM public.sleep_sessions x WHERE x.id=s.session_id;
ALTER TABLE public.sleep_session_quiz_snapshots ALTER COLUMN participant_id SET NOT NULL;
ALTER TABLE public.sleep_session_quiz_snapshots ADD CONSTRAINT snapshot_session_owner_fkey FOREIGN KEY(participant_id,session_id) REFERENCES public.sleep_sessions(participant_id,id) ON DELETE RESTRICT;
ALTER TABLE public.sleep_session_quiz_snapshots ADD CONSTRAINT snapshot_quiz_owner_lecture_fkey FOREIGN KEY(quiz_attempt_id,participant_id,lecture_id) REFERENCES public.quiz_attempts(id,user_id,lecture_id) ON DELETE RESTRICT;
COMMIT;
