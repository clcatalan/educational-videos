-- Destructive ONLY to named Phase 2 fixture records in local tmr_phase1_test.
BEGIN;
DO $$
DECLARE
 names text[] := ARRAY['phase2_fixture_control_a','phase2_fixture_control_b','phase2_fixture_standard','phase2_fixture_adaptive','phase2_fixture_incomplete','phase2_fixture_legacy'];
 uids integer[]; lids integer[];
BEGIN
 IF current_database() <> 'tmr_phase1_test' OR current_schema() <> 'public'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Wrong test target'; END IF;
 IF to_regclass('public.phase2_fixture_registry') IS NULL THEN RAISE EXCEPTION 'Missing fixture provenance registry; inspect manually'; END IF;
 SELECT array_agg(id) INTO uids FROM users WHERE username=ANY(names);
 SELECT array_agg(id) INTO lids FROM lectures WHERE title IN
 ('phase2_fixture_lecture_1','phase2_fixture_lecture_2','phase2_fixture_lecture_3','phase2_fixture_lecture_4','phase2_fixture_lecture_5');
 IF coalesce(array_length(uids,1),0) <> 6 OR coalesce(array_length(lids,1),0) <> 5
 THEN RAISE EXCEPTION 'Fixture set incomplete; inspect manually'; END IF;
 IF (SELECT count(*) FROM public.phase2_fixture_registry) <> 11
 OR (SELECT count(*) FROM public.phase2_fixture_registry WHERE kind='user' AND record_id=ANY(uids)) <> 6
 OR (SELECT count(*) FROM public.phase2_fixture_registry WHERE kind='lecture' AND record_id=ANY(lids)) <> 5
 THEN RAISE EXCEPTION 'Fixture provenance does not match; inspect manually'; END IF;
 -- Names alone are not sufficient evidence that rows still belong to this fixture.
 IF EXISTS (SELECT 1 FROM unnest(names,ARRAY['CONTROL','CONTROL','STANDARD_TMR','ADAPTIVE_TMR','CONTROL','TMR']) AS expected(username,study_group)
   LEFT JOIN users u ON u.username=expected.username
   WHERE u.study_group IS DISTINCT FROM expected.study_group OR u.study_timezone IS DISTINCT FROM 'UTC'
   OR u.study_start_date IS DISTINCT FROM DATE '2026-01-01')
 OR EXISTS (SELECT 1 FROM lectures WHERE id=ANY(lids) AND description IS DISTINCT FROM 'Disposable Phase 2B test fixture')
 OR EXISTS (SELECT 1 FROM unnest(ARRAY['forest','piano','lofi','ocean','ambient']) WITH ORDINALITY AS expected(cue,pos)
   LEFT JOIN lectures l ON l.title='phase2_fixture_lecture_'||expected.pos
   LEFT JOIN lecture_playlist lp ON lp.lecture_id=l.id
   WHERE lp.playlist_id IS DISTINCT FROM expected.cue)
 OR EXISTS (SELECT 1 FROM lectures l WHERE l.id=ANY(lids) AND
   ((SELECT count(*) FROM quizzes z WHERE z.lecture_id=l.id) <> 1 OR
    (SELECT count(*) FROM quiz_questions q JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=l.id AND q.prompt='Disposable fixture question' AND q.position=1) <> 1 OR
    (SELECT count(*) FROM quiz_questions q JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=l.id) <> 1 OR
    (SELECT count(*) FROM quiz_question_options a JOIN quiz_questions q ON q.id=a.question_id JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=l.id) <> 2 OR
    (SELECT count(*) FROM quiz_question_options a JOIN quiz_questions q ON q.id=a.question_id JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=l.id AND ((a.option_text='Correct fixture answer' AND a.is_correct AND a.position=1) OR (a.option_text='Incorrect fixture answer' AND NOT a.is_correct AND a.position=2))) <> 2))
 THEN RAISE EXCEPTION 'Fixture content changed; inspect manually'; END IF;
 -- Refuse when any non-fixture study data might be affected by cascade.
 IF EXISTS (SELECT 1 FROM participant_asleep_identities WHERE participant_id=ANY(uids))
 OR EXISTS (SELECT 1 FROM participant_access_tokens WHERE participant_id=ANY(uids))
 OR EXISTS (SELECT 1 FROM sleep_sessions WHERE participant_id=ANY(uids))
 OR EXISTS (SELECT 1 FROM sleep_session_quiz_snapshots WHERE lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM study_order_items i JOIN study_orders o ON o.id=i.order_id WHERE o.user_id=ANY(uids) AND NOT(i.lecture_id=ANY(lids)))
 OR EXISTS (SELECT 1 FROM participant_study_lectures WHERE lecture_id=ANY(lids) AND NOT(user_id=ANY(uids)))
 OR EXISTS (SELECT 1 FROM participant_study_lectures WHERE user_id=ANY(uids) AND NOT(lecture_id=ANY(lids)))
 OR EXISTS (SELECT 1 FROM study_order_items i JOIN study_orders o ON o.id=i.order_id WHERE i.lecture_id=ANY(lids) AND NOT(o.user_id=ANY(uids)))
 OR EXISTS (SELECT 1 FROM watched_lectures WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM cue_playback_logs WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM attention_samples WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM attention_scores WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM lecture_reviews WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM quiz_attempts WHERE user_id=ANY(uids) OR lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM quiz_attempt_answers a JOIN quiz_questions q ON q.id=a.question_id JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=ANY(lids))
 OR EXISTS (SELECT 1 FROM quiz_attempt_answers a JOIN quiz_question_options v ON v.id=a.option_id JOIN quiz_questions q ON q.id=v.question_id JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=ANY(lids))
 THEN RAISE EXCEPTION 'Unexpected references to fixtures; inspect manually'; END IF;
 DELETE FROM study_order_items WHERE order_id IN (SELECT id FROM study_orders WHERE user_id=ANY(uids));
 DELETE FROM study_orders WHERE user_id=ANY(uids);
 DELETE FROM participant_study_lectures WHERE user_id=ANY(uids);
 DELETE FROM users WHERE id=ANY(uids);
 DELETE FROM quiz_question_options WHERE question_id IN (SELECT q.id FROM quiz_questions q JOIN quizzes z ON z.id=q.quiz_id WHERE z.lecture_id=ANY(lids));
 DELETE FROM quiz_questions WHERE quiz_id IN (SELECT id FROM quizzes WHERE lecture_id=ANY(lids));
 DELETE FROM quizzes WHERE lecture_id=ANY(lids);
 DELETE FROM lecture_playlist WHERE lecture_id=ANY(lids);
 DELETE FROM lectures WHERE id=ANY(lids);
 DROP TABLE public.phase2_fixture_registry;
END $$;
COMMIT;
