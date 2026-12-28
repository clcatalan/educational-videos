const express=require('express');const {randomBytes,createHash}=require('node:crypto');
const {createEnrollmentRateLimit}=require('../services/enrollmentRateLimit');
const digest=s=>createHash('sha256').update(Buffer.from(s,'base64url')).digest();
const valid=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&Buffer.from(s,'base64url').length===32&&Buffer.from(s,'base64url').toString('base64url')===s;
// Invitation delivery and administrator bootstrap require a separate verified process.
function createEnrollmentRouter({db,verifyPrincipal,maxRedemptions=10,windowMs=60000,limiter=null}) {
 if(!db||typeof db.getClient!=='function'||typeof verifyPrincipal!=='function')throw TypeError('Verified principal and database required');
 const r=express.Router();r.use((req,res,next)=>{res.set('Cache-Control','no-store');next()});
 const consume=limiter || createEnrollmentRateLimit(db,{maxRedemptions,windowMs});
 async function limitRedemption(req,res,next){
  try{const result=await consume(req.ip || 'unknown');
   if(!result.allowed){res.set('Retry-After',String(result.retryAfter));return res.status(429).json({message:'Too many attempts'})}
   return next();
  }catch{return res.status(503).json({message:'Enrollment temporarily unavailable'})}
 }
 r.post('/invitations',async(req,res)=>{
  let p;try{p=await verifyPrincipal(req)}catch{return res.status(503).json({message:'Authentication unavailable'})}
  if(!p)return res.status(401).json({message:'Authentication required'});if(p.isAdmin!==true)return res.status(403).json({message:'Admin access required'});
  const id=req.body?.participantId;if(!Number.isSafeInteger(id)||id<1||Object.keys(req.body).length!==1)return res.status(400).json({message:'Invalid participant'});
  const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Enrollment unavailable'});
  try{const raw=randomBytes(32).toString('base64url');await c.query("INSERT INTO participant_enrollment_invites(token_digest,participant_id,created_by,expires_at) SELECT $1,id,$2,now()+interval '24 hours' FROM users WHERE id=$3 AND is_admin IS NOT TRUE",[digest(raw),p.userId,id]);
   const x=await c.query('SELECT participant_id FROM participant_enrollment_invites WHERE token_digest=$1',[digest(raw)]);if(!x.rows.length)return res.status(404).json({message:'Participant not found'});return res.status(201).json({invitation:raw,expiresInSeconds:86400});
  }catch{return res.status(503).json({message:'Enrollment unavailable'})}finally{c.release()}
 });
 // The issuing scoped administrator can invalidate an unredeemed invitation.
 // A uniform response avoids revealing whether an invitation exists.
 r.post('/invitations/revoke',async(req,res)=>{
  let p;try{p=await verifyPrincipal(req)}catch{return res.status(503).json({message:'Authentication unavailable'})}
  if(!p)return res.status(401).json({message:'Authentication required'});if(p.isAdmin!==true)return res.status(403).json({message:'Admin access required'});
  const code=req.body?.invitation;if(!valid(code)||Object.keys(req.body||{}).length!==1)return res.status(400).json({message:'Invalid invitation'});
  const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Enrollment unavailable'});
  try{await c.query('UPDATE participant_enrollment_invites SET revoked_at=now() WHERE token_digest=$1 AND created_by=$2 AND redeemed_at IS NULL AND revoked_at IS NULL',[digest(code),p.userId]);return res.status(204).end()}
  catch{return res.status(503).json({message:'Enrollment unavailable'})}finally{c.release()}
 });
 r.post('/redeem',limitRedemption,async(req,res)=>{
  const code=req.body?.invitation;if(!valid(code)||Object.keys(req.body||{}).length!==1)return res.status(400).json({message:'Invalid invitation'});
  const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Enrollment unavailable'});
  try{await c.query('BEGIN');const q=await c.query('SELECT i.participant_id FROM participant_enrollment_invites i JOIN users u ON u.id=i.participant_id WHERE i.token_digest=$1 AND i.redeemed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND u.is_admin IS NOT TRUE FOR UPDATE OF i,u',[digest(code)]);
   if(!q.rows.length){await c.query('ROLLBACK');return res.status(401).json({message:'Invalid or expired invitation'})}
   const token=randomBytes(32).toString('base64url');await c.query("INSERT INTO participant_access_tokens(token_digest,participant_id,expires_at) VALUES($1,$2,now()+interval '30 days')",[digest(token),q.rows[0].participant_id]);
   await c.query('UPDATE participant_enrollment_invites SET redeemed_at=now() WHERE token_digest=$1',[digest(code)]);await c.query('COMMIT');return res.status(201).json({token,expiresInSeconds:2592000});
  }catch{await c.query('ROLLBACK').catch(()=>{});return res.status(503).json({message:'Enrollment unavailable'})}finally{c.release()}
 });
 r.get('/me',async(req,res)=>{
  let p;try{p=await verifyPrincipal(req)}catch{return res.status(503).json({message:'Authentication unavailable'})}if(!p)return res.status(401).json({message:'Authentication required'});
  const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Authentication unavailable'});
  try{const q=await c.query('SELECT id,username,is_admin,preferred_lecture_ids,preferences_set FROM users WHERE id=$1',[p.userId]);if(!q.rows.length)return res.status(401).json({message:'Authentication required'});const u=q.rows[0];return res.json({user:{id:u.id,username:u.username,isAdmin:p.isAdmin===true,preferredLectureIds:u.preferred_lecture_ids,preferencesSet:u.preferences_set}})}catch{return res.status(503).json({message:'Authentication unavailable'})}finally{c.release()}
 });
 r.post('/logout',async(req,res)=>{
  let p;try{p=await verifyPrincipal(req)}catch{return res.status(503).json({message:'Authentication unavailable'})}if(!p)return res.status(401).json({message:'Authentication required'});
  const token=req.headers.authorization?.slice(7);if(!valid(token))return res.status(401).json({message:'Authentication required'});
  const c=await db.getClient().catch(()=>null);if(!c)return res.status(503).json({message:'Authentication unavailable'});
  try{await c.query('UPDATE participant_access_tokens SET revoked_at=now() WHERE token_digest=$1 AND participant_id=$2 AND revoked_at IS NULL',[digest(token),p.userId]);return res.status(204).end()}catch{return res.status(503).json({message:'Authentication unavailable'})}finally{c.release()}
 });
 return r;
}
module.exports={createEnrollmentRouter};


