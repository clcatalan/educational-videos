// Test-only diagnostic: never include SQL text, parameters or error messages.
function diagnostic(sql,error) {
 const operation=sql.startsWith('SELECT i.asleep_user_id')?'identity lookup':sql.includes('FOR UPDATE OF u')?'participant row lock':sql.startsWith('SELECT sequence_position')?'study assignments':sql.startsWith('INSERT INTO sleep_sessions')?'session insert':sql.startsWith('SELECT participant_id,asleep_user_id,asleep_session_id')?'existing session lookup':sql.startsWith('INSERT INTO sleep_session_quiz_snapshots')?'quiz snapshot insert':sql.startsWith('BEGIN')?'transaction begin':sql==='COMMIT'?'transaction commit':sql==='ROLLBACK'?'transaction rollback':'other database operation';
 const state=typeof error?.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)?error.code:'unavailable';
 return `Disposable test PostgreSQL error: operation=${operation} SQLSTATE=${state}`;
}
module.exports={diagnostic};
