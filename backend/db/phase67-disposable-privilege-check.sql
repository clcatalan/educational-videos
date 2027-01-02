-- Retired: the former script tested SET ROLE from a postgres session and used
-- real application role names. Use phase67-disposable-harness.sql instead.
DO $$ BEGIN RAISE EXCEPTION 'Retired script; review phase67-disposable-harness.sql'; END $$;
