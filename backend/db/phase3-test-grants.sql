-- Test database privileges; application-layer authorization remains mandatory.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' OR current_user <> 'postgres'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Expected postgres on local tmr_phase1_test'; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO sc3020_tester;
GRANT SELECT ON public.participant_asleep_identities, public.participant_access_tokens TO sc3020_tester;
GRANT SELECT, INSERT ON public.sleep_sessions, public.sleep_events, public.sleep_session_summaries, public.sleep_session_quiz_snapshots TO sc3020_tester;
GRANT UPDATE (ended_at,status,actual_audio_ms,detected_deep_sleep_ms) ON public.sleep_sessions TO sc3020_tester;
GRANT UPDATE (sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields) ON public.sleep_session_summaries TO sc3020_tester;
COMMIT;
