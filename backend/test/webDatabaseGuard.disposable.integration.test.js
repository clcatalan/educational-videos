// Actual PostgreSQL test. All objects and roles are disposable and rolled back.
const test=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('pg'),{parse}=require('pg-connection-string');
const {assertWebDatabaseAccess}=require('../services/webDatabaseGuard');
test('web role guard rejects inherited, owned and security-definer privileges',async()=>{
 const cfg=parse(process.env.DISPOSABLE_TEST_DATABASE_URL||'');
 if(cfg.database!=='tmr_phase67_privilege_disposable'||cfg.user!=='postgres'||!['127.0.0.1','localhost','::1'].includes(cfg.host))throw Error('Wrong disposable target');
 let password;
 if(process.env.DISPOSABLE_INTERACTIVE_PASSWORD==='1'){
  if(!process.stdin.isTTY||!process.stderr.isTTY)throw Error('A private interactive terminal is required');
  const readline=require('node:readline/promises'),{Writable}=require('node:stream');
  const hidden=new Writable({write(chunk,encoding,callback){callback()}});hidden.isTTY=true;
  const rl=readline.createInterface({input:process.stdin,output:hidden,terminal:true});
  process.stderr.write('Local PostgreSQL administrator password (input hidden): ');
  try{password=await rl.question('')}finally{rl.close();process.stderr.write('\n')}
 }
 const c=new Client({...cfg,...(password===undefined?{}:{password}),connectionTimeoutMillis:5000});
 try{await c.connect()}finally{password=undefined}
 try{
  const info=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host,host(inet_client_addr()) client')).rows[0];
  assert.equal(info.db,'tmr_phase67_privilege_disposable');assert.equal(info.role,'postgres');
  assert.ok(['127.0.0.1','::1'].includes(info.host));assert.ok(['127.0.0.1','::1'].includes(info.client));
  await c.query('BEGIN');
  const existing=await c.query("SELECT to_regclass('public.participant_asleep_identities') IS NOT NULL AS tab, to_regprocedure('public.tmr_guard_test_function()') IS NOT NULL AS fn, EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('tmr_phase67_guard_subject','tmr_phase67_guard_parent')) AS roles");
  assert.deepEqual(existing.rows[0],{tab:false,fn:false,roles:false},'Fixture names already in use');
  await c.query(`CREATE ROLE tmr_phase67_guard_subject NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE ROLE tmr_phase67_guard_parent NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO tmr_phase67_guard_subject;
    CREATE TABLE public.participant_asleep_identities(id integer)`);
  const asSubject=()=>c.query('SET LOCAL ROLE tmr_phase67_guard_subject');
  const reset=()=>c.query('RESET ROLE');
  await asSubject();await assertWebDatabaseAccess(c);await reset();
  await c.query("CREATE FUNCTION public.tmr_guard_test_function() RETURNS integer LANGUAGE SQL SECURITY DEFINER SET search_path=pg_catalog AS 'SELECT 1'");
  await asSubject();await assert.rejects(()=>assertWebDatabaseAccess(c),/Unsafe web database role/);await reset();
  await c.query('REVOKE ALL ON FUNCTION public.tmr_guard_test_function() FROM PUBLIC');
  await asSubject();await assertWebDatabaseAccess(c);await reset();
  await c.query('GRANT INSERT ON public.participant_asleep_identities TO tmr_phase67_guard_parent; GRANT tmr_phase67_guard_parent TO tmr_phase67_guard_subject WITH INHERIT TRUE, SET TRUE');
  await asSubject();assert.equal((await c.query("SELECT has_table_privilege(current_user,'public.participant_asleep_identities','INSERT') AS allowed")).rows[0].allowed,true);
  await assert.rejects(()=>assertWebDatabaseAccess(c),/Unsafe web database role/);await reset();
  await c.query('REVOKE tmr_phase67_guard_parent FROM tmr_phase67_guard_subject; GRANT CREATE ON SCHEMA public TO tmr_phase67_guard_subject; ALTER TABLE public.participant_asleep_identities OWNER TO tmr_phase67_guard_subject');
  await asSubject();await assert.rejects(()=>assertWebDatabaseAccess(c),/Unsafe web database role/);await reset();
  await assert.rejects(()=>assertWebDatabaseAccess(c),/Unsafe web database role/);
 }finally{
  try{await c.query('ROLLBACK');const check=await c.query("SELECT to_regclass('public.participant_asleep_identities') IS NULL AND to_regprocedure('public.tmr_guard_test_function()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('tmr_phase67_guard_subject','tmr_phase67_guard_parent')) AS cleared");assert.equal(check.rows[0].cleared,true,'Fixture rollback not verified')}finally{await c.end()}
 }
});
