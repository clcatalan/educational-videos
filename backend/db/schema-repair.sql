-- Schema-only repair for the restored Phase 1 test database.
-- Refuses an unexpected target or pre-existing repair tables rather than silently
-- accepting an incompatible definition. This deliberately makes reruns fail safely.
BEGIN;
DO $$
DECLARE n text;
BEGIN
  IF current_database() <> 'tmr_phase1_test' THEN RAISE EXCEPTION 'Wrong database'; END IF;
  IF current_schema() <> 'public' THEN RAISE EXCEPTION 'Expected public schema'; END IF;
  FOREACH n IN ARRAY ARRAY['cue_playback_logs','lecture_reviews','quiz_attempts','quiz_attempt_answers','app_settings','attention_scores'] LOOP
    IF to_regclass('public.' || n) IS NOT NULL THEN
      RAISE EXCEPTION 'Existing object public.% requires schema review', n;
    END IF;
  END LOOP;
  IF to_regclass('public.users') IS NULL OR to_regclass('public.lectures') IS NULL
     OR to_regclass('public.attention_samples') IS NULL
     OR to_regclass('public.quiz_questions') IS NULL OR to_regclass('public.quiz_question_options') IS NULL THEN
    RAISE EXCEPTION 'Required base tables are missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.attention_samples'::regclass
             AND attname IN ('video_volume','audio_volume') AND attnum > 0 AND NOT attisdropped) THEN
    RAISE EXCEPTION 'Existing attention volume columns require schema review';
  END IF;
END $$;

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
COMMIT;