const test=require('node:test'),assert=require('node:assert/strict');const {createPgAuditSink}=require('../services/pgAuditSink');
test('audit sink writes only allowed fields and fails closed on storage errors',async()=>{
 let query;const db={query:async(...args)=>{query=args}};const sink=createPgAuditSink(db,{producer:'invitation_issuer'});
 await sink.append({action:'invitation_issue_attempt',participantId:1,actorId:2,token:'synthetic-secret'});assert.match(query[0],/^INSERT INTO controlled_audit.issuer_events/);assert.equal(query[1].includes('synthetic-secret'),false);assert.equal(query[1][1],'invitation_issuer');
 await assert.rejects(sink.append({action:'other',participantId:1,actorId:2}));await assert.rejects(createPgAuditSink({query:async()=>{throw Error('storage')}},{producer:'identity_worker'}).append({action:'identity_provision_attempt',participantId:1}));
});
