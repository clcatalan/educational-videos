-- Final Phase 2B migration for the original local database. Review before execution.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'tmr_lectures' OR current_schema() <> 'public'
 OR inet_client_addr() IS NULL OR inet_server_addr() IS NULL
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Expected local tmr_lectures'; END IF;
 IF to_regclass('public.users') IS NULL OR to_regclass('public.lectures') IS NULL
 OR to_regclass('public.participant_study_lectures') IS NULL OR to_regclass('public.quizzes') IS NULL
 OR to_regclass('public.quiz_questions') IS NULL OR to_regclass('public.quiz_question_options') IS NULL
 OR to_regclass('public.lecture_playlist') IS NULL
 THEN RAISE EXCEPTION 'Missing Phase 1 or backend prerequisite table'; END IF;
 IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='study_group' AND data_type='text')
 OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='study_start_date' AND data_type='date')
 OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='study_timezone' AND data_type='text')
 OR (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='participant_study_lectures'
     AND (column_name,data_type) IN (('user_id','integer'),('lecture_id','integer'),('sequence_position','smallint'))) <> 3
 THEN RAISE EXCEPTION 'Unexpected Phase 1 prerequisite columns'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sc3020_tester')
 THEN RAISE EXCEPTION 'Missing backend role'; END IF;
 IF to_regclass('public.study_orders') IS NOT NULL OR to_regclass('public.study_order_items') IS NOT NULL
 THEN RAISE EXCEPTION 'Study order tables already exist; review before rerun'; END IF;
END $$;
CREATE TABLE public.study_orders (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 study_day SMALLINT NOT NULL CHECK (study_day BETWEEN 1 AND 12),
 order_kind TEXT NOT NULL CHECK (order_kind IN ('night_cues','daily_quizzes')),
 local_plan_date DATE NOT NULL,
 study_group TEXT NOT NULL CHECK (study_group IN ('CONTROL','STANDARD_TMR','ADAPTIVE_TMR')),
 protocol_version TEXT NOT NULL,
 configuration_snapshot JSONB NOT NULL CHECK (jsonb_typeof(configuration_snapshot) = 'object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(user_id, study_day, order_kind)
);
CREATE TABLE public.study_order_items (
 order_id BIGINT NOT NULL REFERENCES public.study_orders(id) ON DELETE RESTRICT,
 position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 5),
 lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE RESTRICT,
 quiz_id INTEGER,
 cue_id TEXT,
 PRIMARY KEY(order_id, position),
 UNIQUE(order_id, lecture_id)
);
GRANT SELECT, INSERT ON public.study_orders, public.study_order_items TO sc3020_tester;
GRANT USAGE ON SEQUENCE public.study_orders_id_seq TO sc3020_tester;
COMMIT;