-- Safe, read-only fixture and orphan inspection for local test DB only.
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Wrong target'; END IF;
END $$;
SELECT lp.lecture_id FROM lecture_playlist lp LEFT JOIN lectures l ON l.id=lp.lecture_id WHERE l.id IS NULL ORDER BY lp.lecture_id;
SELECT pg_get_serial_sequence('public.lectures','id') AS sequence_name,
 (SELECT max(id) FROM lectures) AS max_lecture_id,
 (SELECT max(lecture_id) FROM lecture_playlist) AS max_playlist_lecture_id;
SELECT sequencename,last_value,increment_by FROM pg_sequences WHERE schemaname='public' AND sequencename='lectures_id_seq';
SELECT (SELECT count(*) FROM users WHERE username LIKE 'phase2_fixture_%') AS fixture_users,
 (SELECT count(*) FROM lectures WHERE title LIKE 'phase2_fixture_lecture_%') AS fixture_lectures,
 (SELECT count(*) FROM quiz_questions WHERE prompt='Disposable fixture question') AS fixture_questions;
SELECT to_regclass('public.phase2_fixture_registry') IS NOT NULL AS fixture_registry_present,
 to_regclass('public.sleep_sessions') IS NOT NULL AS phase3_present,
 to_regclass('public.participant_access_tokens') IS NOT NULL AS phase4_present;
COMMIT;

