const {createVerifiedPrincipalProvider}=require('./verifiedPrincipal');
function securityMiddleware(db) {
 const verifyPrincipal=createVerifiedPrincipalProvider(db);
 async function authenticate(req,res,next){
  try{const p=await verifyPrincipal(req);if(!p)return res.status(401).json({message:'Authentication required'});res.locals.principal=p;req.headers['x-user-id']=String(p.userId);res.set('Cache-Control','no-store');next()}
  catch{return res.status(503).json({message:'Authentication unavailable'})}
 }
 function admin(req,res,next){if(res.locals.principal?.isAdmin!==true)return res.status(403).json({message:'Admin access required'});next()}
 function owner(req,res,next){const v=req.params.id;if(!/^\d+$/.test(v||'')||!Number.isSafeInteger(Number(v))||Number(v)<1)return res.status(400).json({message:'Invalid participant ID'});if(Number(v)!==res.locals.principal.userId && !res.locals.principal.isAdmin)return res.status(403).json({message:'Access denied'});next()}
 return {verifyPrincipal,authenticate,admin,owner};
}
module.exports={securityMiddleware};
