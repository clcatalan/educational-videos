-- Compare output from the same psql flags before and after migration.
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_lectures' OR current_schema() <> 'public'
 OR inet_client_addr() IS NULL OR inet_server_addr() IS NULL
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Expected local tmr_lectures'; END IF;
END $$;
SET LOCAL TIME ZONE 'UTC';
SELECT 'users' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.users t
UNION ALL SELECT 'lectures' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.lectures t
UNION ALL SELECT 'participant_study_lectures' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.participant_study_lectures t
UNION ALL SELECT 'watched_lectures' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.watched_lectures t
UNION ALL SELECT 'lecture_playlist' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.lecture_playlist t
UNION ALL SELECT 'quizzes' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.quizzes t
UNION ALL SELECT 'quiz_questions' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.quiz_questions t
UNION ALL SELECT 'quiz_question_options' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.quiz_question_options t
UNION ALL SELECT 'quiz_attempts' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.quiz_attempts t
UNION ALL SELECT 'quiz_attempt_answers' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.quiz_attempt_answers t
UNION ALL SELECT 'lecture_reviews' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.lecture_reviews t
UNION ALL SELECT 'cue_playback_logs' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.cue_playback_logs t
UNION ALL SELECT 'attention_samples' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.attention_samples t
UNION ALL SELECT 'attention_scores' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.attention_scores t
UNION ALL SELECT 'app_settings' AS object, count(*) AS rows, md5(coalesce(string_agg(to_jsonb(t)::text, chr(10) ORDER BY to_jsonb(t)::text),'')) AS fingerprint FROM public.app_settings t
ORDER BY object;
ROLLBACK;