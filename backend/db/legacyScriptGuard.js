// These legacy scripts are incompatible with the current study schema.
// Only a deliberately named disposable local database can opt in.
async function assertLegacyScriptAllowed(db, env = process.env) {
  if (env.ALLOW_LEGACY_DISPOSABLE_DB !== "educational_videos_disposable")
    throw new Error("Legacy migration/seed disabled: explicit disposable-database opt-in required");
  const result = await db.query(`SELECT current_database() AS name, current_schema() AS schema,
    COALESCE(inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1', false) AS client_local,
    COALESCE(inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1', false) AS server_local,
    to_regclass('public.participant_study_lectures') IS NOT NULL AS phase1_mapping,
    to_regclass('public.study_orders') IS NOT NULL AS phase2_orders,
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users'
      AND column_name IN ('study_start_date','study_timezone')) AS phase1_columns,
    EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.users')
      AND conname='users_study_group_check'
      AND (pg_get_constraintdef(oid) LIKE '%TMR%' OR pg_get_constraintdef(oid) LIKE '%CONTROL%')) AS approved_or_legacy_constraint`);
  const t = result.rows[0];
  if (!t || t.name !== "educational_videos_disposable" || t.schema !== "public" ||
      !t.client_local || !t.server_local || t.phase1_mapping || t.phase2_orders ||
      t.phase1_columns || t.approved_or_legacy_constraint)
    throw new Error("Legacy migration/seed refused: target is not an eligible disposable local database");
}
module.exports = { assertLegacyScriptAllowed };