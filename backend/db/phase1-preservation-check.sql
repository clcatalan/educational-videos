-- Run before and after migration; compare outputs with identical psql options.
BEGIN READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT 'users' AS object, count(*) AS rows, md5(COALESCE(string_agg((to_jsonb(t)-'study_start_date'-'study_timezone')::text, E'\n' ORDER BY (to_jsonb(t)-'study_start_date'-'study_timezone')::text),'')) AS fingerprint FROM public.users t
UNION ALL SELECT 'lectures',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.lectures t
UNION ALL SELECT 'watched_lectures',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.watched_lectures t
UNION ALL SELECT 'lecture_playlist',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.lecture_playlist t
UNION ALL SELECT 'quizzes',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.quizzes t
UNION ALL SELECT 'quiz_questions',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.quiz_questions t
UNION ALL SELECT 'quiz_question_options',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM public.quiz_question_options t
UNION ALL SELECT 'attention_samples',count(*),md5(COALESCE(string_agg((to_jsonb(t)-'video_volume'-'audio_volume')::text,E'\n' ORDER BY (to_jsonb(t)-'video_volume'-'audio_volume')::text),'')) FROM public.attention_samples t
ORDER BY object;
ROLLBACK;