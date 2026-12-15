-- Read-only post-migration inspection; run as postgres against the local target.
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_lectures' OR current_schema() <> 'public'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Wrong target'; END IF;
END $$;
SELECT current_database() AS database, host(inet_server_addr()) AS local_server, current_user AS verification_role;
SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns
 WHERE table_schema='public' AND ((table_name='users' AND column_name IN ('study_group','study_start_date','study_timezone'))
 OR (table_name='attention_samples' AND column_name IN ('video_volume','audio_volume'))) ORDER BY table_name,column_name;
SELECT c.relname AS table_name,p.conname,pg_get_constraintdef(p.oid) AS definition
 FROM pg_constraint p JOIN pg_class c ON c.oid=p.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('users','participant_study_lectures','cue_playback_logs','lecture_reviews','quiz_attempts','quiz_attempt_answers','app_settings','attention_scores','attention_samples')
 ORDER BY c.relname,p.conname;
SELECT c.relname AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('participant_study_lectures','cue_playback_logs','lecture_reviews','quiz_attempts','quiz_attempt_answers','app_settings','attention_scores') AND c.relkind IN ('r','p') ORDER BY c.relname;
SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('participant_study_lectures','attention_samples') ORDER BY indexname;
SELECT is_admin,study_group,count(*) AS count FROM public.users GROUP BY is_admin,study_group ORDER BY is_admin,study_group NULLS FIRST;
SELECT count(*) AS assigned_lectures FROM public.participant_study_lectures;
SELECT id,all_lectures_unlocked FROM public.app_settings ORDER BY id;
SELECT name,privilege,has_table_privilege('sc3020_tester','public.'||name,privilege) AS granted FROM (VALUES
 ('users','SELECT'),('users','INSERT'),('lectures','SELECT'),
 ('watched_lectures','SELECT'),('watched_lectures','INSERT'),('lecture_playlist','SELECT'),('lecture_playlist','INSERT'),
 ('quizzes','SELECT'),('quizzes','INSERT'),('quiz_questions','SELECT'),('quiz_question_options','SELECT'),
 ('app_settings','SELECT'),('app_settings','INSERT'),('lecture_reviews','SELECT'),('lecture_reviews','INSERT'),
 ('quiz_attempts','SELECT'),('quiz_attempts','INSERT'),('quiz_attempt_answers','INSERT'),
 ('cue_playback_logs','SELECT'),('cue_playback_logs','INSERT'),('attention_samples','SELECT'),('attention_samples','INSERT'),
 ('attention_scores','SELECT'),('attention_scores','INSERT'),('participant_study_lectures','SELECT'),
 ('participant_study_lectures','INSERT'),('participant_study_lectures','DELETE')) x(name,privilege) ORDER BY name,privilege;
SELECT tbl,col,has_column_privilege('sc3020_tester','public.'||tbl,col,'UPDATE') AS granted FROM (VALUES
 ('users','preferred_lecture_ids'),('users','preferences_set'),('users','study_group'),('users','study_start_date'),('users','study_timezone'),
 ('lectures','available_on'),('watched_lectures','watched_at'),('lecture_playlist','playlist_id'),('quizzes','link'),('quizzes','updated_at'),
 ('app_settings','all_lectures_unlocked'),('lecture_reviews','repetition'),('lecture_reviews','interval_days'),('lecture_reviews','easiness'),
 ('lecture_reviews','next_review_on'),('lecture_reviews','review_count'),('lecture_reviews','last_reviewed_at'),
 ('attention_scores','on_screen_pct'),('attention_scores','seconds_tracked'),('attention_scores','off_screen_seconds'),
 ('attention_scores','look_away_episodes'),('attention_scores','mean_episode_seconds'),('attention_scores','longest_episode_seconds'),
 ('attention_scores','avg_video_volume'),('attention_scores','avg_audio_volume'),('attention_scores','completed_at')) x(tbl,col) ORDER BY tbl,col;
SELECT name,has_sequence_privilege('sc3020_tester','public.'||name,'USAGE') AS granted FROM (VALUES
 ('users_id_seq'),('quizzes_id_seq'),('cue_playback_logs_id_seq'),('attention_samples_id_seq'),('quiz_attempts_id_seq')) x(name) ORDER BY name;
SELECT has_schema_privilege('sc3020_tester','public','USAGE') AS schema_usage,
 to_regclass('public.sleep_stage_events') IS NOT NULL AS sleep_stage_table_exists;
ROLLBACK;