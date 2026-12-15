-- Grants for the existing backend routes, restricted to the restored test DB.
-- No ownership, CREATE, superuser or blanket DELETE grants.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' THEN RAISE EXCEPTION 'Wrong database'; END IF;
 IF current_schema() <> 'public' THEN RAISE EXCEPTION 'Expected public schema'; END IF;
END $$;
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