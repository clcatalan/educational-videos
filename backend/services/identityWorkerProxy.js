const express=require('express');
function createIdentityWorkerProxy({verifyPrincipal,worker,lookupBound}) {
 if(typeof verifyPrincipal!=='function')throw TypeError('Principal verifier required');
 const r=express.Router();r.use((req,res,next)=>{res.set('Cache-Control','no-store');next()});
 r.get('/',async(req,res)=>{
  try{const principal=await verifyPrincipal(req);if(!principal||!Number.isSafeInteger(principal.userId)||principal.userId<1)return res.status(401).json({message:'Authentication required'});
   if(typeof lookupBound!=='function')return res.status(503).json({message:'Identity service unavailable'});
   const sdkUserId=await lookupBound(principal.userId);if(!sdkUserId)return res.status(404).json({message:'Verified identity unavailable'});return res.json({sdkUserId});
  }catch{return res.status(503).json({message:'Identity service unavailable'})}
 });
 r.post('/',async(req,res)=>{
  try{const principal=await verifyPrincipal(req);if(!principal)return res.status(401).json({message:'Authentication required'});
   if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length)return res.status(400).json({message:'No identity fields accepted'});
   if(!worker)return res.status(503).json({message:'Identity service unavailable'});
   const result=await worker.post('/provision',{},req.headers.authorization);
   if(result.status===200&&result.body?.status==='bound'&&typeof result.body.sdkUserId==='string'&&result.body.sdkUserId.length>0&&result.body.sdkUserId.length<=255)return res.json({sdkUserId:result.body.sdkUserId});
   if(result.status===409)return res.status(409).json({message:'Provisioning requires reconciliation'});
   return res.status(503).json({message:'Identity service unavailable'});
  }catch{return res.status(503).json({message:'Identity service unavailable'})}
 });return r;
}
module.exports={createIdentityWorkerProxy};
