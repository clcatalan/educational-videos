// Separate-process bootstrap: never import or instantiate from the web server.
const fs=require('node:fs'),{Pool}=require('pg');
const {createVerifiedPrincipalProvider}=require('./verifiedPrincipal');
const {createPgAuditSink}=require('./pgAuditSink');
const {createAsleepIdentityRepository}=require('./asleepIdentityRepository');
const {createAsleepApiTransport}=require('./asleepApiTransport');
const {createIdentityWorkerHttpServer}=require('./identityWorkerHttp');
const {createInvitationIssuerHttpServer}=require('./invitationIssuerHttp');
function serviceSettings(env,kind){
 if(!['identity','issuer'].includes(kind))throw Error('Invalid service kind');
 const own=kind==='identity'?env.IDENTITY_DATABASE_URL:env.ISSUER_DATABASE_URL;
 const required=[own,env.AUTH_READ_DATABASE_URL,env.AUDIT_DATABASE_URL,env.SERVICE_TLS_KEY_FILE,env.SERVICE_TLS_CERT_FILE,env.SERVICE_TLS_CA_FILE,env.SERVICE_CLIENT_FINGERPRINT,env.SERVICE_PORT];
 if(required.some(x=>typeof x!=='string'||!x))throw Error('Incomplete service configuration');
 if(kind==='identity'&&!env.ASLEEP_SERVER_API_KEY)throw Error('Provider credential required');
 let urls;try{urls=[own,env.AUTH_READ_DATABASE_URL,env.AUDIT_DATABASE_URL].map(x=>new URL(x))}catch{throw Error('Invalid service database configuration')}
 if(urls.some(x=>!['postgres:','postgresql:'].includes(x.protocol)||!x.username||!x.pathname||x.pathname==='/'))throw Error('Invalid service database configuration');
 const normalizeHost=h=>['localhost','127.0.0.1','::1','[::1]'].includes(h.toLowerCase())?'loopback':h.toLowerCase();
 if(urls.some(x=>normalizeHost(x.hostname)!=='loopback'&&x.searchParams.get('sslmode')!=='verify-full'))throw Error('Remote service databases require verified TLS');
 if(new Set(urls.map(x=>x.username)).size!==3)throw Error('Service, authentication and audit database roles must differ');
 if(normalizeHost(urls[0].hostname)===normalizeHost(urls[2].hostname)&&(urls[0].port||'5432')===(urls[2].port||'5432')&&urls[0].pathname===urls[2].pathname)throw Error('Audit database must be separate');
 const port=Number(env.SERVICE_PORT);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid service port');
 return {own,auth:env.AUTH_READ_DATABASE_URL,audit:env.AUDIT_DATABASE_URL,port,host:env.SERVICE_HOST||'127.0.0.1',pin:env.SERVICE_CLIENT_FINGERPRINT,files:[env.SERVICE_TLS_KEY_FILE,env.SERVICE_TLS_CERT_FILE,env.SERVICE_TLS_CA_FILE]};
}
async function startService(env,kind){
 const cfg=serviceSettings(env,kind),tls={key:fs.readFileSync(cfg.files[0]),cert:fs.readFileSync(cfg.files[1]),ca:fs.readFileSync(cfg.files[2])};
 const ownPool=new Pool({connectionString:cfg.own}),authPool=new Pool({connectionString:cfg.auth}),auditPool=new Pool({connectionString:cfg.audit});
 const pools=[ownPool,authPool,auditPool];
 const db={query:(...x)=>ownPool.query(...x),getClient:()=>ownPool.connect()};
 const audit=createPgAuditSink({query:(...x)=>auditPool.query(...x)},{producer:kind==='identity'?'identity_worker':'invitation_issuer'});
 const verify=createVerifiedPrincipalProvider({query:(...x)=>authPool.query(...x)});
 const healthCheck=async()=>{await Promise.all(pools.map(p=>p.query('SELECT 1')));return true};
 try{await healthCheck();const common={tls,allowedFingerprints:[cfg.pin],audit,healthCheck};
  const server=kind==='identity'?createIdentityWorkerHttpServer({...common,verifyPrincipal:verify,repository:createAsleepIdentityRepository(db),transport:createAsleepApiTransport({apiKey:env.ASLEEP_SERVER_API_KEY})}):createInvitationIssuerHttpServer({...common,verifyAdministrator:verify,db});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(cfg.port,cfg.host,resolve)});return {server,close:async()=>{await new Promise(resolve=>server.close(resolve));await Promise.all(pools.map(p=>p.end()))}};
 }catch(error){await Promise.all(pools.map(p=>p.end().catch(()=>{})));throw error}
}
module.exports={serviceSettings,startService};
