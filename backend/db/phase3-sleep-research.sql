-- Incremental research schema. Review and back up the target database before applying.
-- Existing users and quiz records are never rewritten or deleted.
BEGIN;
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
COMMIT;
