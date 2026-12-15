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
 SELECT array_agg(id) INTO uids FROM users WHERE username=ANY(names);
 SELECT array_agg(id) INTO lids FROM lectures WHERE title IN
 ('phase2_fixture_lecture_1','phase2_fixture_lecture_2','phase2_fixture_lecture_3','phase2_fixture_lecture_4','phase2_fixture_lecture_5');
 IF coalesce(array_length(uids,1),0) <> 6 OR coalesce(array_length(lids,1),0) <> 5
 THEN RAISE EXCEPTION 'Fixture set incomplete; inspect manually'; END IF;
 -- Refuse when any non-fixture study data might be affected by cascade.
 IF EXISTS (SELECT 1 FROM participant_study_lectures WHERE lecture_id=ANY(lids) AND NOT(user_id=ANY(uids)))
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
END $$;
COMMIT;