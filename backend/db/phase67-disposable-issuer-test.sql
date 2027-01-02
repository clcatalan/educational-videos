-- Disposable-only issuer privilege check. Creates a synthetic role and tables
-- inside a transaction; rollback removes them. No existing roles are changed.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF current_database()<>'tmr_phase67_privilege_disposable' OR session_user<>'postgres' OR current_user<>'postgres' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong disposable target'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='tmr_phase67_disposable_issuer') OR to_regclass('public.users') IS NOT NULL OR to_regclass('public.participant_enrollment_invites') IS NOT NULL THEN RAISE EXCEPTION 'Fixture names already exist'; END IF;
END $$;
CREATE ROLE tmr_phase67_disposable_issuer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE TABLE public.users(id integer PRIMARY KEY,is_admin boolean NOT NULL);
CREATE TABLE public.participant_enrollment_invites(token_digest bytea PRIMARY KEY,participant_id integer REFERENCES public.users,created_by integer REFERENCES public.users,expires_at timestamptz NOT NULL);
INSERT INTO public.users VALUES(1,false),(2,true);
GRANT USAGE ON SCHEMA public TO tmr_phase67_disposable_issuer;
GRANT SELECT(id,is_admin) ON public.users TO tmr_phase67_disposable_issuer;
GRANT INSERT(token_digest,participant_id,created_by,expires_at),SELECT(participant_id) ON public.participant_enrollment_invites TO tmr_phase67_disposable_issuer;
SET LOCAL ROLE tmr_phase67_disposable_issuer;
INSERT INTO public.participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) SELECT decode(repeat('a1',32),'hex'),id,2,now()+interval '24 hours' FROM public.users WHERE id=1 AND is_admin IS NOT TRUE RETURNING participant_id;
DO $$ BEGIN
 BEGIN UPDATE public.users SET is_admin=true WHERE false; RAISE EXCEPTION 'issuer user update unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.participant_enrollment_invites WHERE false; RAISE EXCEPTION 'issuer invite delete unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE tmr_phase67_disposable_app;
DO $$ BEGIN
 BEGIN INSERT INTO public.participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) VALUES(decode(repeat('a2',32),'hex'),1,2,now()+interval '24 hours'); RAISE EXCEPTION 'app insert unexpectedly allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'Disposable issuer SQL checks passed' AS result;
ROLLBACK;
