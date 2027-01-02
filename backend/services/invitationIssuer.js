// Separate service core. Service and administrator identity must be verified
// independently; the ordinary application role must not hold this DB handle.
const {randomBytes,createHash}=require('node:crypto');
function createInvitationIssuer({authenticateService,verifyAdministrator,db,audit}) {
 if(typeof authenticateService!=='function'||typeof verifyAdministrator!=='function'||typeof db?.getClient!=='function'||typeof audit?.append!=='function')throw TypeError('Independent issuer dependencies required');
 return async req=>{
  if(!await authenticateService(req))return {status:'unauthenticated_service'};
  const admin=await verifyAdministrator(req);if(!admin||admin.isAdmin!==true||!Number.isSafeInteger(admin.userId)||admin.userId<1)return {status:'forbidden'};
  const body=req?.body;if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Number.isSafeInteger(body.participantId)||body.participantId<1)return {status:'invalid_request'};
  const c=await db.getClient();try{
   await c.query('BEGIN');const raw=randomBytes(32).toString('base64url');const digest=createHash('sha256').update(Buffer.from(raw,'base64url')).digest();
   const r=await c.query("INSERT INTO participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) SELECT $1,id,$2,now()+interval '24 hours' FROM users WHERE id=$3 AND is_admin IS NOT TRUE RETURNING participant_id",[digest,admin.userId,body.participantId]);
   if(r.rowCount!==1){await c.query('ROLLBACK');return {status:'not_found'}}
   // Independently controlled sink records only the attempt, before commit. It
   // may contain an attempted issuance whose DB commit later failed.
   await audit.append({action:'invitation_issue_attempt',actorId:admin.userId,participantId:body.participantId});
   await c.query('COMMIT');return {status:'issued',invitation:raw,expiresInSeconds:86400};
  }catch(error){await c.query('ROLLBACK').catch(()=>{});throw error}finally{c.release()}
 };
}
module.exports={createInvitationIssuer};
