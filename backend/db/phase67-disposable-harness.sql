-- Disposable-only, synthetic, transactional; ALL changes roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'postgres' OR current_user<>'postgres'
 OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong disposable database or administrator'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('tmr_phase67_disposable_app','tmr_phase67_disposable_identity') AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit)) OR (SELECT count(*) FROM pg_roles WHERE rolname IN ('tmr_phase67_disposable_app','tmr_phase67_disposable_identity'))<>2 THEN RAISE EXCEPTION 'Unexpected test role attributes'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname IN ('tmr_phase67_disposable_app','tmr_phase67_disposable_identity')) THEN RAISE EXCEPTION 'Unexpected test role membership'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('users','participant_asleep_identities','asleep_identity_claims','participant_access_tokens')) THEN RAISE EXCEPTION 'Disposable schema not empty'; END IF;
END $$;
-- Minimal dependencies are synthetic, not a copy of research data.
CREATE TABLE public.users(id integer PRIMARY KEY,is_admin boolean NOT NULL,study_group text,study_start_date date,study_timezone text,preferred_lecture_ids integer[],preferences_set boolean);
CREATE TABLE public.lectures(id integer PRIMARY KEY);
CREATE TABLE public.quiz_attempts(id integer PRIMARY KEY);
CREATE TABLE public.participant_access_tokens(token_digest bytea PRIMARY KEY,participant_id integer NOT NULL REFERENCES public.users(id),expires_at timestamptz NOT NULL,revoked_at timestamptz);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS protocol_version TEXT NOT NULL DEFAULT 'legacy';
CREATE TABLE public.participant_asleep_identities (
  participant_id INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  asleep_user_id TEXT NOT NULL UNIQUE CHECK (length(asleep_user_id) BETWEEN 1 AND 255),
  verified_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.sleep_sessions (
  id UUID PRIMARY KEY,
  participant_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  asleep_user_id TEXT NOT NULL,
  asleep_session_id TEXT,
  study_group TEXT NOT NULL CHECK (study_group IN ('CONTROL','STANDARD_TMR','ADAPTIVE_TMR')),
  study_day SMALLINT NOT NULL CHECK (study_day BETWEEN 1 AND 12),
  protocol_version TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('active','completed','incomplete')),
  planned_exposure JSONB NOT NULL CHECK (jsonb_typeof(planned_exposure) = 'object'),
  actual_audio_ms BIGINT NOT NULL DEFAULT 0 CHECK (actual_audio_ms >= 0),
  detected_deep_sleep_ms BIGINT NOT NULL DEFAULT 0 CHECK (detected_deep_sleep_ms >= 0),
  device_platform TEXT NOT NULL CHECK (device_platform IN ('android','ios')),
  initial_player_volume REAL CHECK (initial_player_volume BETWEEN 0 AND 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'active' AND ended_at IS NULL) OR (status <> 'active' AND ended_at >= started_at)),
  UNIQUE (participant_id, id), UNIQUE (asleep_user_id, asleep_session_id)
);
CREATE UNIQUE INDEX sleep_one_active_per_participant ON public.sleep_sessions(participant_id) WHERE status = 'active';
CREATE INDEX sleep_sessions_participant_time ON public.sleep_sessions(participant_id, started_at);
-- Client-generated event IDs give exactly-once ingestion. payload is retained for
-- conflict detection and future reconciliation; typed fields make exports usable.
CREATE TABLE public.sleep_events (
  session_id UUID NOT NULL REFERENCES public.sleep_sessions(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('stage','playback','volume')),
  observed_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  PRIMARY KEY (session_id,event_id)
);
CREATE INDEX sleep_events_session_time ON public.sleep_events(session_id,observed_at,event_id);
-- Only deduplicate when the SDK supplies a source-scoped sequence identifier.
CREATE UNIQUE INDEX sleep_stage_source_sequence ON public.sleep_events
  (session_id,(payload->>'source'),(payload->>'sequence'))
  WHERE event_kind='stage' AND payload ? 'sequence' AND payload->>'sequence' IS NOT NULL;
CREATE TABLE public.sleep_session_summaries (
  session_id UUID PRIMARY KEY REFERENCES public.sleep_sessions(id) ON DELETE RESTRICT,
  sdk_session_id TEXT,
  retrieval_status TEXT NOT NULL CHECK (retrieval_status IN ('available','unavailable','failed','pending')),
  retrieved_at TIMESTAMPTZ,
  sdk_version TEXT,
  available_fields JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(available_fields) = 'object')
);
CREATE TABLE public.sleep_session_quiz_snapshots (
  session_id UUID NOT NULL REFERENCES public.sleep_sessions(id) ON DELETE RESTRICT,
  quiz_attempt_id INTEGER NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE RESTRICT,
  lecture_id INTEGER NOT NULL REFERENCES public.lectures(id) ON DELETE RESTRICT,
  phase TEXT NOT NULL, score NUMERIC NOT NULL, score_max NUMERIC NOT NULL CHECK (score_max > 0),
  submitted_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id,quiz_attempt_id)
);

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


INSERT INTO public.users(id,is_admin,study_group) VALUES(1,false,'CONTROL'),(2,true,'CONTROL');
INSERT INTO public.lectures VALUES(1);
INSERT INTO public.quiz_attempts VALUES(1);
-- Prior application baseline: SELECT and its existing narrow users UPDATE grant.
GRANT SELECT ON public.users,public.lectures,public.quiz_attempts TO tmr_phase67_disposable_app;
GRANT UPDATE(preferred_lecture_ids,preferences_set,study_group,study_start_date,study_timezone) ON public.users TO tmr_phase67_disposable_app;

-- GRANTS COPIED FROM PHASE 3, 6, 7; ONLY ROLE NAMES SUBSTITUTED.
GRANT USAGE ON SCHEMA public TO tmr_phase67_disposable_app;
GRANT SELECT ON public.participant_asleep_identities, public.participant_access_tokens TO tmr_phase67_disposable_app;
GRANT SELECT, INSERT ON public.sleep_sessions, public.sleep_events, public.sleep_session_summaries, public.sleep_session_quiz_snapshots TO tmr_phase67_disposable_app;
GRANT UPDATE (ended_at,status,actual_audio_ms,detected_deep_sleep_ms) ON public.sleep_sessions TO tmr_phase67_disposable_app;
GRANT UPDATE (sdk_session_id,retrieval_status,retrieved_at,sdk_version,available_fields) ON public.sleep_session_summaries TO tmr_phase67_disposable_app;
GRANT SELECT ON public.participant_enrollment_invites TO tmr_phase67_disposable_app;
GRANT UPDATE(redeemed_at,revoked_at) ON public.participant_enrollment_invites TO tmr_phase67_disposable_app;
GRANT INSERT(token_digest,participant_id,expires_at) ON public.participant_access_tokens TO tmr_phase67_disposable_app;
GRANT UPDATE(revoked_at) ON public.participant_access_tokens TO tmr_phase67_disposable_app;
GRANT SELECT,INSERT ON public.enrollment_rate_limits TO tmr_phase67_disposable_app;
GRANT UPDATE(attempt_count,window_expires_at) ON public.enrollment_rate_limits TO tmr_phase67_disposable_app;
GRANT SELECT ON public.asleep_identity_claims, public.participant_asleep_identities TO tmr_phase67_disposable_app;
GRANT SELECT ON public.asleep_identity_claims, public.participant_asleep_identities TO tmr_phase67_disposable_identity;
GRANT INSERT(participant_id,state), UPDATE(state,sdk_user_id,updated_at) ON public.asleep_identity_claims TO tmr_phase67_disposable_identity;
GRANT INSERT(participant_id,asleep_user_id,verified_at) ON public.participant_asleep_identities TO tmr_phase67_disposable_identity;
GRANT INSERT(actor_id,participant_id,action) ON public.asleep_identity_reconciliation_audit TO tmr_phase67_disposable_identity;

-- The negative permission checks below run under the app role. They do not test
-- SET ROLE escalation: session_user is postgres, so a superuser session can switch.
SET LOCAL ROLE tmr_phase67_disposable_app;
DO $$ BEGIN
 BEGIN INSERT INTO public.participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) VALUES(decode(repeat('a3',32),'hex'),1,2,now()+interval '1 hour'); RAISE EXCEPTION 'invitation insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.asleep_identity_claims(participant_id,state) VALUES(1,'pending'); RAISE EXCEPTION 'claim insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.asleep_identity_claims SET state='created' WHERE false; RAISE EXCEPTION 'claim update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES(1,'synthetic',now()); RAISE EXCEPTION 'mapping insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.participant_asleep_identities SET asleep_user_id='synthetic' WHERE false; RAISE EXCEPTION 'mapping update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.asleep_identity_reconciliation_audit(actor_id,participant_id,action) VALUES(2,1,'resumed_created'); RAISE EXCEPTION 'audit insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.asleep_identity_reconciliation_audit SET action='already_bound' WHERE false; RAISE EXCEPTION 'audit update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.participant_access_tokens(token_digest,participant_id,expires_at,credential_scope) VALUES(decode(repeat('a1',32),'hex'),2,now()+interval '1 hour','admin'); RAISE EXCEPTION 'admin token insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.participant_access_tokens SET credential_scope='admin' WHERE false; RAISE EXCEPTION 'admin token update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
-- Participant token insertion and one-time invitation operations use the proposed grants.
INSERT INTO public.participant_access_tokens(token_digest,participant_id,expires_at) VALUES(decode(repeat('a2',32),'hex'),1,now()+interval '1 hour');
RESET ROLE;
INSERT INTO public.participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) VALUES(decode(repeat('a3',32),'hex'),1,2,now()+interval '1 hour');
SET LOCAL ROLE tmr_phase67_disposable_app;
UPDATE public.participant_enrollment_invites SET redeemed_at=now() WHERE token_digest=decode(repeat('a3',32),'hex');
RESET ROLE;
-- Membership inspection is not a substitute for a separate authenticated login test.
DO $$ BEGIN IF pg_has_role('tmr_phase67_disposable_app','tmr_phase67_disposable_identity','MEMBER') THEN RAISE EXCEPTION 'Unexpected role membership'; END IF; END $$;
SET LOCAL ROLE tmr_phase67_disposable_identity;
INSERT INTO public.asleep_identity_claims(participant_id,state) VALUES(1,'pending');
UPDATE public.asleep_identity_claims SET state='created',sdk_user_id='synthetic-provider-id',updated_at=now() WHERE participant_id=1;
INSERT INTO public.participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES(1,'synthetic-provider-id',now());
UPDATE public.asleep_identity_claims SET state='bound',updated_at=now() WHERE participant_id=1;
INSERT INTO public.asleep_identity_reconciliation_audit(actor_id,participant_id,action) VALUES(2,1,'resumed_created');
DO $$ BEGIN
 BEGIN UPDATE public.participant_asleep_identities SET asleep_user_id='forged' WHERE false; RAISE EXCEPTION 'worker mapping update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.asleep_identity_reconciliation_audit WHERE false; RAISE EXCEPTION 'worker audit delete unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE public.users SET is_admin=true WHERE false; RAISE EXCEPTION 'worker admin update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE tmr_phase67_disposable_app;
-- Representative recording operations, including the verified route's user lock.
SELECT u.id,i.asleep_user_id FROM public.users u JOIN public.participant_asleep_identities i ON i.participant_id=u.id JOIN public.asleep_identity_claims a ON a.participant_id=i.participant_id AND a.sdk_user_id=i.asleep_user_id AND a.state='bound' WHERE u.id=1 FOR UPDATE OF u;
INSERT INTO public.sleep_sessions(id,participant_id,asleep_user_id,study_group,study_day,protocol_version,started_at,status,planned_exposure,device_platform,initial_player_volume) VALUES('00000000-0000-4000-8000-000000000001',1,'synthetic-provider-id','CONTROL',1,'revised',now(),'active','{}','android',0.5);
INSERT INTO public.sleep_events(session_id,event_id,event_kind,observed_at,payload) VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','stage',now(),'{}');
UPDATE public.sleep_sessions SET actual_audio_ms=10 WHERE id='00000000-0000-4000-8000-000000000001';
RESET ROLE;
SELECT 'Disposable SQL checks passed; separate authenticated role-assumption test remains required' AS result;
ROLLBACK;
