BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong target'; END IF;
END $$;
-- Invitation issuance requires a separately authenticated issuer; the app may only read and redeem.
GRANT SELECT ON public.participant_enrollment_invites TO sc3020_tester;
GRANT UPDATE(redeemed_at,revoked_at) ON public.participant_enrollment_invites TO sc3020_tester;
GRANT INSERT(token_digest,participant_id,expires_at) ON public.participant_access_tokens TO sc3020_tester;
GRANT UPDATE(revoked_at) ON public.participant_access_tokens TO sc3020_tester;
GRANT SELECT,INSERT ON public.enrollment_rate_limits TO sc3020_tester;
GRANT UPDATE(attempt_count,window_expires_at) ON public.enrollment_rate_limits TO sc3020_tester;
COMMIT;
