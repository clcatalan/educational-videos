// Fail closed if the web connection can perform identity/invitation writes or
// has elevated PostgreSQL role attributes. Does not replace a role audit.
async function assertWebDatabaseAccess(db){
 if(typeof db?.query!=='function')throw TypeError('Database required');
 const q=await db.query(`SELECT r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls AS elevated,
  pg_has_role(current_user,(SELECT datdba FROM pg_database WHERE datname=current_database()),'USAGE') AS database_owner,
  EXISTS(SELECT 1 FROM pg_roles member_role WHERE member_role.oid<>current_user::regrole AND pg_has_role(current_user,member_role.oid,'MEMBER')) AS role_membership,
  EXISTS(SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace WHERE f.prosecdef AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_temp_%' AND has_function_privilege(current_user,f.oid,'EXECUTE')) AS definer_access,
  CASE WHEN to_regclass('public.participant_asleep_identities') IS NULL THEN false ELSE has_any_column_privilege(current_user,to_regclass('public.participant_asleep_identities'),'INSERT') OR has_any_column_privilege(current_user,to_regclass('public.participant_asleep_identities'),'UPDATE') OR has_table_privilege(current_user,to_regclass('public.participant_asleep_identities'),'DELETE') END AS identity_write,
  CASE WHEN to_regclass('public.asleep_identity_claims') IS NULL THEN false ELSE has_any_column_privilege(current_user,to_regclass('public.asleep_identity_claims'),'INSERT') OR has_any_column_privilege(current_user,to_regclass('public.asleep_identity_claims'),'UPDATE') OR has_table_privilege(current_user,to_regclass('public.asleep_identity_claims'),'DELETE') END AS claim_write,
  CASE WHEN to_regclass('public.asleep_identity_reconciliation_audit') IS NULL THEN false ELSE has_any_column_privilege(current_user,to_regclass('public.asleep_identity_reconciliation_audit'),'INSERT') OR has_any_column_privilege(current_user,to_regclass('public.asleep_identity_reconciliation_audit'),'UPDATE') OR has_table_privilege(current_user,to_regclass('public.asleep_identity_reconciliation_audit'),'DELETE') END AS audit_write,
  CASE WHEN to_regclass('public.participant_enrollment_invites') IS NULL THEN false ELSE has_any_column_privilege(current_user,to_regclass('public.participant_enrollment_invites'),'INSERT') END AS invite_write,
  CASE WHEN NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.participant_access_tokens') AND attname='credential_scope' AND NOT attisdropped) THEN false ELSE has_column_privilege(current_user,to_regclass('public.participant_access_tokens'),'credential_scope','INSERT') OR has_column_privilege(current_user,to_regclass('public.participant_access_tokens'),'credential_scope','UPDATE') END AS admin_scope_write
 FROM pg_roles r WHERE r.rolname=current_user`);
 if(q.rows.length!==1||Object.values(q.rows[0]).some(value=>value!==false))throw Error('Unsafe web database role');
}
module.exports={assertWebDatabaseAccess};
