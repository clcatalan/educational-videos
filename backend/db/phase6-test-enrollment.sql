-- Isolated database only. Administrative enrollment infrastructure, no credentials created.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong test target'; END IF;
END $$;
-- Existing credentials remain valid for participant access; administrative scope must be explicitly issued.
ALTER TABLE public.participant_access_tokens ADD COLUMN credential_scope TEXT NOT NULL DEFAULT 'participant' CHECK(credential_scope IN ('participant','admin'));
CREATE TABLE public.participant_enrollment_invites (
 token_digest BYTEA PRIMARY KEY CHECK(octet_length(token_digest)=32),
 participant_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 created_by INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL,
 redeemed_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ,
 CHECK(expires_at>created_at)
);

CREATE TABLE public.enrollment_rate_limits (
 address_digest BYTEA PRIMARY KEY CHECK(octet_length(address_digest)=32),
 attempt_count INTEGER NOT NULL CHECK(attempt_count > 0),
 window_expires_at TIMESTAMPTZ NOT NULL
);

COMMIT;

