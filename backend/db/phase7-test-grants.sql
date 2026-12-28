BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong test target'; END IF;
END $$;
GRANT SELECT ON public.asleep_identity_claims TO sc3020_tester;
GRANT INSERT(participant_id,state) ON public.asleep_identity_claims TO sc3020_tester;
GRANT UPDATE(state,sdk_user_id,updated_at) ON public.asleep_identity_claims TO sc3020_tester;
GRANT INSERT(participant_id,asleep_user_id,verified_at) ON public.participant_asleep_identities TO sc3020_tester;
COMMIT;