-- Isolated test database only. Does not alter existing identities or users.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR current_user<>'postgres'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1')
 THEN RAISE EXCEPTION 'Expected postgres on local tmr_phase1_test'; END IF;
 IF to_regclass('public.participant_asleep_identities') IS NULL THEN RAISE EXCEPTION 'Phase 3 required'; END IF;
END $$;
CREATE TABLE public.asleep_identity_claims (
 participant_id INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
 state TEXT NOT NULL CHECK (state IN ('pending','uncertain','created','bound')),
 sdk_user_id TEXT UNIQUE CHECK (sdk_user_id IS NULL OR (length(sdk_user_id) BETWEEN 1 AND 255 AND btrim(sdk_user_id)=sdk_user_id)),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK ((state IN ('pending','uncertain') AND sdk_user_id IS NULL) OR (state IN ('created','bound') AND sdk_user_id IS NOT NULL))
);
CREATE TABLE public.asleep_identity_reconciliation_audit (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 participant_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 action TEXT NOT NULL CHECK(action IN ('resumed_created','already_bound')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMIT;