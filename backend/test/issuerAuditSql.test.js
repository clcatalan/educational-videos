const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const dir=path.join(__dirname,'../db');const read=n=>fs.readFileSync(path.join(dir,n),'utf8');
test('disposable issuer test uses the proposed grant statements',()=>{
 const target=read('phase67-disposable-issuer-test.sql');const grants=read('phase6-issuer-test-grants.sql').match(/^GRANT\b[^;]*;/gm)||[];assert.ok(grants.length);
 for(const grant of grants)assert.ok(target.includes(grant.replaceAll('tmr_invitation_issuer','tmr_phase67_disposable_issuer')));
 assert.match(target,/current_database\(\)<>'tmr_phase67_privilege_disposable'/);assert.match(target,/ROLLBACK;/);
});
test('disposable audit test uses the proposed checked views and grants',()=>{
 const source=read('phase67-audit-disposable-setup.sql'),target=read('phase67-disposable-audit-test.sql');
 for(const stmt of source.match(/^CREATE VIEW\b[^;]*;|^GRANT\b[^;]*;/gm)||[]){const expected=stmt.replaceAll('tmr_audit_identity_writer','tmr_phase67_disposable_audit_writer').replaceAll('tmr_audit_issuer_writer','tmr_phase67_disposable_audit_issuer');assert.ok(target.includes(expected),expected)}
 assert.match(target,/current_database\(\)<>'tmr_phase67_privilege_disposable'/);assert.match(target,/ROLLBACK;/);
});
