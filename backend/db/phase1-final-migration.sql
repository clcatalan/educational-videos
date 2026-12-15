-- Final Phase 1 migration. Execute only after a verified backup.
BEGIN;
DO $$
DECLARE n text; item record;
BEGIN
 IF current_database() <> 'tmr_lectures' OR current_schema() <> 'public'
    OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
    OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
    OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Expected local TCP connection to public schema of tmr_lectures'; END IF;
 FOREACH n IN ARRAY ARRAY['users','lectures','watched_lectures','lecture_playlist','quizzes','quiz_questions','quiz_question_options','attention_samples'] LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
                  WHERE s.nspname='public' AND c.relname=n AND c.relkind IN ('r','p'))
   THEN RAISE EXCEPTION 'Missing base table: %', n; END IF;
 END LOOP;
 FOREACH n IN ARRAY ARRAY['participant_study_lectures','cue_playback_logs','lecture_reviews','quiz_attempts','quiz_attempt_answers','app_settings','attention_scores'] LOOP
   IF to_regclass('public.'||n) IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing object: %', n; END IF;
 END LOOP;
 FOR item IN SELECT * FROM (VALUES
   ('users','id','integer'),('users','study_group','text'),('users','is_admin','boolean'),
   ('lectures','id','integer'),('quiz_questions','id','integer'),
   ('quiz_question_options','id','integer'),('attention_samples','user_id','integer'),
   ('attention_samples','lecture_id','integer')) AS x(tbl,col,typ)
 LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
     JOIN pg_namespace s ON s.oid=c.relnamespace
     WHERE s.nspname='public' AND c.relname=item.tbl AND a.attname=item.col
       AND format_type(a.atttypid,a.atttypmod)=item.typ AND a.attnum>0 AND NOT a.attisdropped)
   THEN RAISE EXCEPTION 'Unexpected column definition: %.%', item.tbl,item.col; END IF;
 END LOOP;
 IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.users'::regclass AND attname IN ('study_start_date','study_timezone') AND attnum>0 AND NOT attisdropped)
    OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.attention_samples'::regclass AND attname IN ('video_volume','audio_volume') AND attnum>0 AND NOT attisdropped)
 THEN RAISE EXCEPTION 'Phase 1 columns already exist; inspect schema'; END IF;
 IF EXISTS (SELECT 1 FROM public.users WHERE study_group IS NOT NULL AND study_group NOT IN ('TMR','CONTROL'))
 THEN RAISE EXCEPTION 'Unexpected participant study group'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.users'::regclass
   AND conname='users_study_group_check' AND convalidated
   AND pg_get_constraintdef(oid) = 'CHECK ((study_group = ANY (ARRAY[''TMR''::text, ''CONTROL''::text])))')
 THEN RAISE EXCEPTION 'Unexpected legacy study group constraint'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sc3020_tester')
 THEN RAISE EXCEPTION 'Missing backend role'; END IF;
END $$;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_study_group_check;
ALTER TABLE users ADD CONSTRAINT users_study_group_check
  CHECK (study_group IN ('CONTROL', 'TMR', 'ADAPTIVE_TMR', 'STANDARD_TMR'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS study_start_date DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS study_timezone TEXT NOT NULL DEFAULT 'Asia/Singapore';
CREATE TABLE IF NOT EXISTS participant_study_lectures (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lecture_id INTEGER NOT NULL REFERENCES lectures(id) ON DELETE RESTRICT,
  sequence_position SMALLINT NOT NULL CHECK (sequence_position BETWEEN 1 AND 5),
  PRIMARY KEY (user_id, sequence_position),
  UNIQUE (user_id, lecture_id)
);

CREATE TABLE public.cue_playback_logs (
 id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE CASCADE,
 playlist_id TEXT NOT NULL, event TEXT NOT NULL CHECK (event IN ('selected','play','pause','end')),
 video_time REAL, audio_playing BOOLEAN, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE public.lecture_reviews (
 user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE CASCADE,
 repetition INTEGER NOT NULL DEFAULT 0, interval_days INTEGER NOT NULL DEFAULT 0,
 easiness REAL NOT NULL DEFAULT 2.5, next_review_on DATE NOT NULL,
 review_count INTEGER NOT NULL DEFAULT 0, last_reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY (user_id, lecture_id)
);
CREATE TABLE public.quiz_attempts (
 id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE CASCADE,
 correct INTEGER NOT NULL, total INTEGER NOT NULL, score_pct REAL NOT NULL,
 quality INTEGER CHECK (quality BETWEEN 0 AND 5), next_review_on DATE,
 submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 phase TEXT NOT NULL DEFAULT 'pre_sleep' CHECK (phase IN ('pre_sleep','post_sleep'))
);
CREATE TABLE public.quiz_attempt_answers (
 attempt_id INTEGER NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
 question_id INTEGER NOT NULL REFERENCES public.quiz_questions(id) ON DELETE CASCADE,
 option_id INTEGER NOT NULL REFERENCES public.quiz_question_options(id) ON DELETE CASCADE,
 PRIMARY KEY (attempt_id, question_id)
);
CREATE TABLE public.app_settings (
 id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
 all_lectures_unlocked BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO public.app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
CREATE TABLE public.attention_scores (
 session_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE CASCADE,
 on_screen_pct REAL NOT NULL, seconds_tracked INTEGER NOT NULL, off_screen_seconds INTEGER NOT NULL,
 look_away_episodes INTEGER NOT NULL, mean_episode_seconds REAL NOT NULL,
 longest_episode_seconds INTEGER NOT NULL, completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 avg_video_volume REAL, avg_audio_volume REAL
);
ALTER TABLE public.attention_samples ADD COLUMN video_volume REAL CHECK (video_volume BETWEEN 0 AND 100);
ALTER TABLE public.attention_samples ADD COLUMN audio_volume REAL CHECK (audio_volume BETWEEN 0 AND 100);
-- Verify a same-named index before relying on it.
DO $$ BEGIN
 IF to_regclass('public.attention_samples_user_lecture_idx') IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public.attention_samples_user_lecture_idx')
   AND i.indrelid='public.attention_samples'::regclass AND i.indisvalid
   AND (SELECT array_agg(a.attname ORDER BY k.ord)
        FROM unnest(i.indkey) WITH ORDINALITY k(attnum,ord)
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum) = ARRAY['user_id','lecture_id']::name[]
   AND i.indpred IS NULL AND i.indexprs IS NULL
 ) THEN RAISE EXCEPTION 'Existing attention index requires review'; END IF;
END $$;
CREATE INDEX IF NOT EXISTS attention_samples_user_lecture_idx ON public.attention_samples (user_id,lecture_id);

GRANT USAGE ON SCHEMA public TO sc3020_tester;
GRANT SELECT ON public.users, public.lectures, public.watched_lectures,
 public.lecture_playlist, public.quizzes, public.quiz_questions, public.quiz_question_options,
 public.app_settings, public.lecture_reviews, public.quiz_attempts,
 public.cue_playback_logs, public.attention_samples, public.attention_scores,
 public.participant_study_lectures TO sc3020_tester;
GRANT INSERT ON public.users, public.watched_lectures, public.lecture_playlist,
 public.quizzes, public.app_settings, public.lecture_reviews, public.quiz_attempts,
 public.quiz_attempt_answers, public.cue_playback_logs, public.attention_samples,
 public.attention_scores, public.participant_study_lectures TO sc3020_tester;
GRANT UPDATE (preferred_lecture_ids, preferences_set, study_group, study_start_date, study_timezone)
 ON public.users TO sc3020_tester;
GRANT UPDATE (available_on) ON public.lectures TO sc3020_tester;
GRANT UPDATE (watched_at) ON public.watched_lectures TO sc3020_tester;
GRANT UPDATE (playlist_id) ON public.lecture_playlist TO sc3020_tester;
GRANT UPDATE (link, updated_at) ON public.quizzes TO sc3020_tester;
GRANT UPDATE (all_lectures_unlocked) ON public.app_settings TO sc3020_tester;
GRANT UPDATE (repetition, interval_days, easiness, next_review_on, review_count, last_reviewed_at)
 ON public.lecture_reviews TO sc3020_tester;
GRANT UPDATE (on_screen_pct, seconds_tracked, off_screen_seconds, look_away_episodes,
 mean_episode_seconds, longest_episode_seconds, avg_video_volume, avg_audio_volume, completed_at)
 ON public.attention_scores TO sc3020_tester;
-- Replacement of a participant's five mappings is the only current DELETE query.
GRANT DELETE ON public.participant_study_lectures TO sc3020_tester;
GRANT USAGE ON SEQUENCE public.users_id_seq, public.quizzes_id_seq,
 public.cue_playback_logs_id_seq, public.attention_samples_id_seq, public.quiz_attempts_id_seq TO sc3020_tester;
-- sleep_stage_events is referenced by sleepStage.js, but has no repository DDL.
-- Its schema and privileges require a separate reviewed migration.

COMMIT;
