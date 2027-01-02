// Separate-process HTTPS adapter. Caller must provide isolated worker storage and
// an independently configured verifier. Never instantiate from the web process.
const https=require('node:https');
const express=require('express');
const {createIdentityWorker}=require('./identityWorker');
function createIdentityWorkerHttpServer({tls,allowedFingerprints,verifyPrincipal,repository,transport,audit,healthCheck}) {
 if(typeof audit?.append!=='function')throw TypeError('Independent audit sink required');
 if(typeof verifyPrincipal!=='function')throw TypeError('Independent participant verifier required');
 if(!tls || !tls.key || !tls.cert || !tls.ca || !Array.isArray(allowedFingerprints) || !allowedFingerprints.length || allowedFingerprints.some(x=>typeof x!=='string'||!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x))) throw TypeError('Mutual TLS identity configuration required');
 const allowed=new Set(allowedFingerprints);
 const worker=createIdentityWorker({authenticateService:async req=>req.socket?.authorized===true && allowed.has(req.socket.getPeerCertificate()?.fingerprint256),verifyPrincipal:async req=>{const principal=await verifyPrincipal(req);if(principal&&Number.isSafeInteger(principal.userId)&&principal.userId>0)await audit.append({action:'identity_provision_attempt',participantId:principal.userId});return principal},repository,transport});
 const app=express();app.disable('x-powered-by');app.use(express.json({limit:'1kb',strict:true}));
 app.get('/health',async(req,res)=>{res.set('Cache-Control','no-store');if(req.socket?.authorized!==true||!allowed.has(req.socket.getPeerCertificate()?.fingerprint256))return res.status(401).json({status:'unavailable'});try{if(typeof healthCheck!=='function'||!await healthCheck())throw Error('unavailable');return res.json({status:'ready'})}catch{return res.status(503).json({status:'unavailable'})}});
 app.post('/session',async(req,res)=>{
  res.set('Cache-Control','no-store');try{
   if(req.socket?.authorized!==true||!allowed.has(req.socket.getPeerCertificate()?.fingerprint256))return res.status(401).json({status:'unauthenticated_service'});
   const principal=await verifyPrincipal(req);if(!principal||!Number.isSafeInteger(principal.userId)||principal.userId<1)return res.status(401).json({status:'unauthenticated'});
   const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||typeof b.sdkSessionId!=='string'||!b.sdkSessionId||b.sdkSessionId.length>255||b.sdkSessionId!==b.sdkSessionId.trim())return res.status(400).json({status:'invalid_request'});
   if(typeof repository.lookupBound!=='function'||typeof transport.getSession!=='function')throw Error('unavailable');
   const sdkUserId=await repository.lookupBound(principal.userId);if(!sdkUserId)return res.status(409).json({status:'identity_unavailable'});
   await audit.append({action:'identity_session_read',participantId:principal.userId});
   const report=await transport.getSession(sdkUserId,b.sdkSessionId);
   if(!report?.session||report.session.id!==b.sdkSessionId)throw Error('unavailable');
   return res.json({sdkUserId,report});
  }catch{return res.status(503).json({status:'unavailable'})}
 });
 app.post('/provision',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {const result=await worker(req);const status={unauthenticated_service:401,unauthenticated:401,invalid_request:400,reconciliation_required:409,bound:200}[result.status]||503;
   return res.status(status).json(result.status==='bound'?{status:'bound',sdkUserId:result.sdkUserId}:{status:result.status});
  }catch{return res.status(503).json({status:'unavailable'})}
 });
 return https.createServer({key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.2'},app);
}
module.exports={createIdentityWorkerHttpServer};
