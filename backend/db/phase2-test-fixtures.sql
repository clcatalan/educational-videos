-- Test fixtures only. Requires local tmr_phase1_test and the Phase 2B migration.
BEGIN;
DO $$
DECLARE
  names text[] := ARRAY['phase2_fixture_control_a','phase2_fixture_control_b','phase2_fixture_standard','phase2_fixture_adaptive','phase2_fixture_incomplete','phase2_fixture_legacy'];
  cues text[] := ARRAY['forest','piano','lofi','ocean','ambient'];
  groups text[] := ARRAY['CONTROL','CONTROL','STANDARD_TMR','ADAPTIVE_TMR','CONTROL','TMR'];
  ids integer[] := ARRAY[]::integer[];
  lecture integer; quiz integer; question integer; participant integer; i integer; j integer;
  candidate bigint; attempts integer; lecture_sequence regclass;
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
 OR to_regclass('public.phase2_fixture_registry') IS NOT NULL
 THEN RAISE EXCEPTION 'Fixture records already exist'; END IF;
 -- Block concurrent lecture/playlist inserts while allocating and inserting.
 -- nextval only moves forward and is intentionally not rolled back if this
 -- transaction fails. Never change or delete pre-existing orphan rows.
 LOCK TABLE public.lectures, public.lecture_playlist IN SHARE ROW EXCLUSIVE MODE;
 CREATE TABLE public.phase2_fixture_registry (kind TEXT NOT NULL CHECK(kind IN ('user','lecture')), record_id INTEGER NOT NULL, PRIMARY KEY(kind,record_id));
 lecture_sequence := pg_get_serial_sequence('public.lectures','id')::regclass;
 IF lecture_sequence IS NULL THEN RAISE EXCEPTION 'lectures.id has no owned sequence'; END IF;
 FOR i IN 1..5 LOOP
   attempts := 0;
   LOOP
     attempts := attempts + 1;
     IF attempts > 100000 THEN RAISE EXCEPTION 'Unable to find an unused lecture ID'; END IF;
     candidate := nextval(lecture_sequence);
     IF candidate < 1 OR candidate > 2147483647 THEN RAISE EXCEPTION 'Lecture sequence out of integer range'; END IF;
     EXIT WHEN NOT EXISTS (SELECT 1 FROM public.lectures WHERE id=candidate)
       AND NOT EXISTS (SELECT 1 FROM public.lecture_playlist WHERE lecture_id=candidate);
   END LOOP;
   lecture := candidate::integer;
   INSERT INTO lectures(id,title,description) VALUES (lecture,'phase2_fixture_lecture_'||i,'Disposable Phase 2B test fixture');
   INSERT INTO public.phase2_fixture_registry(kind,record_id) VALUES('lecture',lecture);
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
   INSERT INTO public.phase2_fixture_registry(kind,record_id) VALUES('user',participant);
   FOR j IN 1..(CASE WHEN i=5 THEN 4 ELSE 5 END) LOOP
     INSERT INTO participant_study_lectures(user_id,lecture_id,sequence_position) VALUES(participant,ids[j],j);
   END LOOP;
 END LOOP;
END $$;
COMMIT;

