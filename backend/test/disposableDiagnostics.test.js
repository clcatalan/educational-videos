const test=require('node:test'),assert=require('node:assert/strict');
const {diagnostic}=require('./disposableDiagnostics');
test('disposable diagnostics expose only a fixed operation and SQLSTATE',()=>{
 const detail='SYNTHETIC_SENSITIVE_VALUE';
 const output=diagnostic('INSERT INTO sleep_session_quiz_snapshots '+detail,{code:'42703',message:detail,detail});
 assert.equal(output,'Disposable test PostgreSQL error: operation=quiz snapshot insert SQLSTATE=42703');
 assert.equal(diagnostic(detail,{code:detail,message:detail}),'Disposable test PostgreSQL error: operation=other database operation SQLSTATE=unavailable');
});
