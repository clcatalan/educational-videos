// This adapter must run as a separate service with separate credentials.
const https=require('node:https'),express=require('express');
const {createInvitationIssuer}=require('./invitationIssuer');
function createInvitationIssuerHttpServer({tls,allowedFingerprints,verifyAdministrator,db,audit,healthCheck}) {
 if(!tls?.key||!tls?.cert||!tls?.ca||!Array.isArray(allowedFingerprints)||!allowedFingerprints.length||allowedFingerprints.some(x=>typeof x!=='string'||!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x)))throw TypeError('Mutual TLS identity configuration required');
 const allowed=new Set(allowedFingerprints);
 const issue=createInvitationIssuer({authenticateService:async req=>req.socket?.authorized===true&&allowed.has(req.socket.getPeerCertificate()?.fingerprint256),verifyAdministrator,db,audit,healthCheck});
 const app=express();app.disable('x-powered-by');app.use(express.json({limit:'1kb',strict:true}));
 app.get('/health',async(req,res)=>{res.set('Cache-Control','no-store');if(req.socket?.authorized!==true||!allowed.has(req.socket.getPeerCertificate()?.fingerprint256))return res.status(401).json({status:'unavailable'});try{if(typeof healthCheck!=='function'||!await healthCheck())throw Error('unavailable');return res.json({status:'ready'})}catch{return res.status(503).json({status:'unavailable'})}});
 app.post('/invitations',async(req,res)=>{res.set('Cache-Control','no-store');try{const result=await issue(req);const status={unauthenticated_service:401,forbidden:403,invalid_request:400,not_found:404,issued:201}[result.status]||503;return res.status(status).json(result)}catch{return res.status(503).json({status:'unavailable'})}});
 return https.createServer({key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.2'},app);
}
module.exports={createInvitationIssuerHttpServer};
