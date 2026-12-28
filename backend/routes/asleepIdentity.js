const express=require('express');
const {createAsleepIdentityProvisioner}=require('../services/asleepIdentityProvisioning');
function createAsleepIdentityRouter({verifyPrincipal,repository,transport}) {
 const router=express.Router(); const provision=createAsleepIdentityProvisioner({verifyPrincipal,repository,transport});
 router.use((req,res,next)=>{res.set('Cache-Control','no-store');next()});
 router.get('/',async(req,res)=>{
  try {const p=await verifyPrincipal(req);if(!p||!Number.isSafeInteger(p.userId)||p.userId<1)return res.status(401).json({message:'Authentication required'});
   const sdkUserId=await repository.lookupBound(p.userId);if(!sdkUserId)return res.status(404).json({message:'Verified identity unavailable'});
   return res.json({sdkUserId});
  }catch{return res.status(503).json({message:'Identity service unavailable'})}
 });
 // A client ID is only a candidate: the provider is queried with the server-bound user.
 router.post('/verify-session',async(req,res)=>{
  const sid=req.body?.sdkSessionId;
  if(typeof sid!=='string'||sid.length<1||sid.length>255||sid!==sid.trim()||Object.keys(req.body).length!==1)return res.status(400).json({message:'Invalid session identifier'});
  try {const p=await verifyPrincipal(req);if(!p||!Number.isSafeInteger(p.userId)||p.userId<1)return res.status(401).json({message:'Authentication required'});
   const sdkUserId=await repository.lookupBound(p.userId);if(!sdkUserId)return res.status(409).json({message:'Verified identity required'});
   const result=await transport.getSession(sdkUserId,sid);
   if(!result?.session||result.session.id!==sid||!['OPEN','CLOSED','COMPLETE'].includes(result.session.state))return res.status(409).json({message:'Session verification failed'});
   return res.json({verified:true,sdkSessionId:sid,state:result.session.state});
  }catch{return res.status(503).json({message:'Session verification unavailable'})}
 });
 router.post('/',async(req,res)=>{
  if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length!==0)return res.status(400).json({message:'No identity fields accepted'});
  try {const result=await provision(req);
   if(result.status==='unauthenticated')return res.status(401).json({message:'Authentication required'});
   if(result.status==='reconciliation_required')return res.status(409).json({message:'Provisioning requires reconciliation'});
   if(result.status==='bound')return res.json({sdkUserId:result.sdkUserId});
   return res.status(503).json({message:'Identity service unavailable'});
  }catch{return res.status(503).json({message:'Identity service unavailable'})}
 });
 return router;
}
module.exports={createAsleepIdentityRouter};