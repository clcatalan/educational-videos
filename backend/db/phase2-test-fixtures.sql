-- Test fixtures only. Requires local tmr_phase1_test and the Phase 2B migration.
BEGIN;
DO $$
DECLARE
  names text[] := ARRAY['phase2_fixture_control_a','phase2_fixture_control_b','phase2_fixture_standard','phase2_fixture_adaptive','phase2_fixture_incomplete','phase2_fixture_legacy'];
  cues text[] := ARRAY['forest','piano','lofi','ocean','ambient'];
  groups text[] := ARRAY['CONTROL','CONTROL','STANDARD_TMR','ADAPTIVE_TMR','CONTROL','TMR'];
  ids integer[] := ARRAY[]::integer[];
  lecture integer; quiz integer; question integer; participant integer; i integer; j integer;
BEGIN
 IF current_database() <> 'tmr_phase1_test' OR current_schema() <> 'public'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Wrong test target'; END IF;
 IF to_regclass('public.study_orders') IS NULL OR to_regclass('public.study_order_items') IS NULL
 THEN RAISE EXCEPTION 'Apply Phase 2B migration first'; END IF;
 IF EXISTS (SELECT 1 FROM users WHERE username=ANY(names))
 OR EXISTS (SELECT 1 FROM lectures WHERE title LIKE 'phase2_fixture_lecture_%')
 THEN RAISE EXCEPTION 'Fixture records already exist'; END IF;
 FOR i IN 1..5 LOOP
   INSERT INTO lectures(title,description) VALUES ('phase2_fixture_lecture_'||i,'Disposable Phase 2B test fixture') RETURNING id INTO lecture;
   ids := array_append(ids,lecture);
   INSERT INTO quizzes(lecture_id) VALUES (lecture) RETURNING id INTO quiz;
   INSERT INTO quiz_questions(quiz_id,prompt,position) VALUES (quiz,'Disposable fixture question',1) RETURNING id INTO question;
   INSERT INTO quiz_question_options(question_id,option_text,is_correct,position)
     VALUES (question,'Correct fixture answer',true,1),(question,'Incorrect fixture answer',false,2);
   INSERT INTO lecture_playlist(lecture_id,playlist_id) VALUES (lecture,cues[i]);
 END LOOP;
 FOR i IN 1..array_length(names,1) LOOP
   INSERT INTO users(username,study_group,study_start_date,study_timezone)
     VALUES (names[i],groups[i],DATE '2026-01-01','UTC') RETURNING id INTO participant;
   FOR j IN 1..(CASE WHEN i=5 THEN 4 ELSE 5 END) LOOP
     INSERT INTO participant_study_lectures(user_id,lecture_id,sequence_position) VALUES(participant,ids[j],j);
   END LOOP;
 END LOOP;
END $$;
COMMIT;