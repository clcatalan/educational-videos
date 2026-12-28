-- Authentication infrastructure only. No existing user receives a credential.
BEGIN;
CREATE TABLE public.participant_access_tokens (
  token_digest BYTEA PRIMARY KEY CHECK (octet_length(token_digest)=32),
  participant_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX participant_access_tokens_user ON public.participant_access_tokens(participant_id);
COMMIT;
