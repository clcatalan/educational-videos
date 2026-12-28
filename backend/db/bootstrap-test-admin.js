// Test-only interactive bootstrap. Never run on production databases.
// Requires preconfigured local postgres authentication; never pass passwords as arguments.
const {Client}=require('pg');const{randomBytes,createHash}=require('node:crypto');const readline=require('node:readline/promises');
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Interactive terminal required');
 const raw=process.argv[2];if(!/^\d+$/.test(raw||'')||!Number.isSafeInteger(Number(raw))||Number(raw)<1)throw Error('Provide the existing test administrator numeric ID');
 const id=Number(raw);const c=new Client({host:'127.0.0.1',port:5432,user:'postgres',database:'tmr_phase1_test',connectionTimeoutMillis:5000});await c.connect();
 try{
  const identity=(await c.query('SELECT current_database() db,current_user role,host(inet_server_addr()) host')).rows[0];
  if(identity.db!=='tmr_phase1_test'||identity.role!=='postgres'||!['127.0.0.1','::1'].includes(identity.host))throw Error('Wrong test target');
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(724211025)');
  const a=await c.query('SELECT id,is_admin FROM users WHERE id=$1 FOR UPDATE',[id]);if(a.rows.length!==1||a.rows[0].is_admin!==true)throw Error('Existing administrator account required');
  const active=await c.query("SELECT EXISTS (SELECT 1 FROM participant_access_tokens t JOIN users u ON u.id=t.participant_id WHERE u.is_admin AND t.credential_scope='admin' AND t.revoked_at IS NULL AND t.expires_at>now()) AS present");
  if(active.rows[0].present)throw Error('Active administrator credential exists; use normal administrative enrollment');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});let answer;try{answer=await rl.question(`Confirm verified test administrator ${id} by typing BOOTSTRAP ${id}: `)}finally{rl.close()}
  if(answer!==`BOOTSTRAP ${id}`)throw Error('Confirmation did not match');
  const token=randomBytes(32).toString('base64url'),digest=createHash('sha256').update(Buffer.from(token,'base64url')).digest();
  await c.query("INSERT INTO participant_access_tokens(token_digest,participant_id,expires_at,credential_scope) VALUES($1,$2,now()+interval '12 hours','admin')",[digest,id]);
  await c.query('COMMIT');process.stdout.write(`Test administrator token (shown once; protect terminal output): ${token}\n`);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{await c.end()}
}
main().catch(e=>{process.stderr.write(`Bootstrap failed: ${e.message}\n`);process.exitCode=1});
