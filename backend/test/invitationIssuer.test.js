const test=require('node:test'),assert=require('node:assert/strict');const {createInvitationIssuer}=require('../services/invitationIssuer');
function fixture(){const queries=[],audits=[];let auditFails=false;
 const db={getClient:async()=>({release(){},async query(sql,args){queries.push({sql,args});return {rowCount:sql.startsWith('INSERT')?1:0}}})};
 const issue=createInvitationIssuer({authenticateService:async r=>r?.service===true,verifyAdministrator:async r=>r.admin===true?{userId:2,isAdmin:true}:null,db,audit:{append:async a=>{audits.push(a);if(auditFails)throw Error('audit unavailable')}}});
 return {issue,queries,audits,failAudit(){auditFails=true}};
}
test('separate issuer requires service and admin authorization and never accepts a supplied invitation',async()=>{
 const f=fixture();assert.equal((await f.issue({body:{participantId:1}})).status,'unauthenticated_service');
 assert.equal((await f.issue({service:true,body:{participantId:1}})).status,'forbidden');
 assert.equal((await f.issue({service:true,admin:true,body:{participantId:1,invitation:'bad'}})).status,'invalid_request');assert.equal(f.queries.length,0);
 const result=await f.issue({service:true,admin:true,body:{participantId:1}});assert.equal(result.status,'issued');assert.match(result.invitation,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(f.queries.find(q=>q.sql.startsWith('INSERT')).args[0].length,32);assert.equal(JSON.stringify(f.audits).includes(result.invitation),false);assert.equal(f.audits[0].action,'invitation_issue_attempt');
});
test('issuer rolls back and returns no invitation when audit is unavailable',async()=>{const f=fixture();f.failAudit();await assert.rejects(f.issue({service:true,admin:true,body:{participantId:1}}));assert.equal(f.queries.at(-1).sql,'ROLLBACK')});
