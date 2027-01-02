// Separate database, owned by an independent operator; this credential must have
// INSERT-only rights on the audit table. It cannot guarantee a compromised writer
// reports every event or prevent a database owner from altering history.
const {randomUUID}=require('node:crypto');
function createPgAuditSink(db,{producer}) {
 if(typeof db?.query!=='function'||!['identity_worker','invitation_issuer'].includes(producer))throw TypeError('Restricted audit database required');
 return {async append(event){
  const allowed={identity_worker:['identity_provision_attempt','identity_session_read'],invitation_issuer:['invitation_issue_attempt']};
  if(!event||!allowed[producer].includes(event.action)||!Number.isSafeInteger(event.participantId)||event.participantId<1||(producer==='invitation_issuer'&&(!Number.isSafeInteger(event.actorId)||event.actorId<1)))throw TypeError('Invalid audit event');
  const target=producer==='identity_worker'?'controlled_audit.identity_events':'controlled_audit.issuer_events';
  await db.query(`INSERT INTO ${target}(event_id,producer,action,actor_id,participant_id) VALUES($1,$2,$3,$4,$5)`,[randomUUID(),producer,event.action,event.actorId||null,event.participantId]);
 }};
}
module.exports={createPgAuditSink};
