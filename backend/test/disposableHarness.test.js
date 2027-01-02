const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'../db'),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
test('disposable harness contains all proposed grant statements with only role names changed',()=>{
 const harness=read('phase67-disposable-harness.sql');
 for(const file of ['phase3-test-grants.sql','phase6-test-grants.sql','phase7-test-grants.sql']){
  const grants=read(file).match(/^GRANT\b[^;]*;/gm)||[];assert.ok(grants.length>0,file);
  for(const sql of grants){const expected=sql.replaceAll('sc3020_tester','tmr_phase67_disposable_app').replaceAll('tmr_identity_provisioner','tmr_phase67_disposable_identity');assert.ok(harness.includes(expected),file+': '+expected)}
 }
 assert.match(harness,/current_database\(\)<>'tmr_phase67_privilege_disposable'/);assert.match(harness,/ROLLBACK;/);
});
