// Transport-neutral worker core. Deployment, mTLS and independent credentials are
// intentionally not provided here; the web process must not instantiate this core.
const {createAsleepIdentityProvisioner}=require('./asleepIdentityProvisioning');
function createIdentityWorker({authenticateService,verifyPrincipal,repository,transport}) {
 if(typeof authenticateService!=='function'||typeof verifyPrincipal!=='function')throw TypeError('Independent verifiers required');
 const provision=createAsleepIdentityProvisioner({verifyPrincipal,repository,transport});
 return async request=>{
  if(!await authenticateService(request))return {status:'unauthenticated_service'};
  if(!request||!request.body||typeof request.body!=='object'||Array.isArray(request.body)||Object.keys(request.body).length!==0)return {status:'invalid_request'};
  return provision(request);
 };
}
module.exports={createIdentityWorker};
