-- Phase 1: run explicitly against a chosen local database, never as an implicit deployment step.
BEGIN;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_study_group_check;
ALTER TABLE users ADD CONSTRAINT users_study_group_check
  CHECK (study_group IN ('CONTROL', 'TMR', 'ADAPTIVE_TMR', 'STANDARD_TMR'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS study_start_date DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS study_timezone TEXT NOT NULL DEFAULT 'Asia/Singapore';
CREATE TABLE IF NOT EXISTS participant_study_lectures (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lecture_id INTEGER NOT NULL REFERENCES lectures(id) ON DELETE RESTRICT,
  sequence_position SMALLINT NOT NULL CHECK (sequence_position BETWEEN 1 AND 5),
  PRIMARY KEY (user_id, sequence_position),
  UNIQUE (user_id, lecture_id)
);
COMMIT;
