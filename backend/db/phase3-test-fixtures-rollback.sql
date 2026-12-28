-- Disposable data; all rows rolled back. Run only after guarded Phase 2 fixtures.
BEGIN;
DO $$
DECLARE uid integer; lid integer; aid integer; sid uuid := 'ac4a06f7-1731-4bb9-9003-71ecc2ba1001';
BEGIN
 IF current_database() <> 'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Wrong target'; END IF;
 SELECT id INTO STRICT uid FROM users WHERE username='phase2_fixture_control_a';
 SELECT lecture_id INTO STRICT lid FROM participant_study_lectures WHERE user_id=uid AND sequence_position=1;
 INSERT INTO participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES(uid,'phase3-fixture-sdk-user',now());
 INSERT INTO sleep_sessions(id,participant_id,asleep_user_id,asleep_session_id,study_group,study_day,protocol_version,started_at,status,planned_exposure,device_platform,initial_player_volume)
 VALUES(sid,uid,'phase3-fixture-sdk-user','phase3-fixture-sdk-session','CONTROL',1,'ureca-12-day-v2',now(),'active','{"type":"white_noise"}'::jsonb,'android',0.5);
 INSERT INTO sleep_events(session_id,event_id,event_kind,observed_at,payload) VALUES
 (sid,'ac4a06f7-1731-4bb9-9003-71ecc2ba1002','stage',now(),'{"stage":"deep","source":"fixture","sequence":"1"}'),
 (sid,'ac4a06f7-1731-4bb9-9003-71ecc2ba1003','playback',now(),'{"audioId":"white_noise","audioType":"white_noise","eventType":"started"}'),
 (sid,'ac4a06f7-1731-4bb9-9003-71ecc2ba1004','volume',now(),'{"newPlayerVolume":0.5,"reason":"calibration"}');
 INSERT INTO sleep_session_summaries(session_id,sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields)
 VALUES(sid,'phase3-fixture-sdk-session','available',now(),'fixture','{"fixture":true}');
 INSERT INTO quiz_attempts(user_id,lecture_id,phase,correct,total,score_pct) VALUES(uid,lid,'pre_sleep',1,1,100) RETURNING id INTO aid;
 IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sleep_session_quiz_snapshots' AND column_name='participant_id') THEN
   INSERT INTO sleep_session_quiz_snapshots(session_id,quiz_attempt_id,lecture_id,participant_id,phase,score,score_max,submitted_at) VALUES(sid,aid,lid,uid,'pre_sleep',1,1,now());
 ELSE
   INSERT INTO sleep_session_quiz_snapshots(session_id,quiz_attempt_id,lecture_id,phase,score,score_max,submitted_at) VALUES(sid,aid,lid,'pre_sleep',1,1,now());
 END IF;
 IF (SELECT count(*) FROM sleep_events WHERE session_id=sid) <> 3 OR NOT EXISTS(SELECT 1 FROM sleep_session_summaries WHERE session_id=sid) OR NOT EXISTS(SELECT 1 FROM sleep_session_quiz_snapshots WHERE session_id=sid) THEN RAISE EXCEPTION 'Fixture persistence verification failed'; END IF;
 BEGIN
   INSERT INTO sleep_events(session_id,event_id,event_kind,observed_at,payload) VALUES(sid,'ac4a06f7-1731-4bb9-9003-71ecc2ba1005','stage',now(),'{"stage":"deep","source":"fixture","sequence":"1"}');
   RAISE EXCEPTION 'Duplicate stage sequence was accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 RAISE NOTICE 'Fixture session, three event kinds, summary, quiz linkage and duplicate constraint verified; transaction will roll back';
END $$;
ROLLBACK;

