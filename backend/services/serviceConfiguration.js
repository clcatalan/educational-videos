const fs=require('node:fs');const {createMtlsServiceClient}=require('./mtlsServiceClient');
function configuredServiceClient(env,prefix) {
 const origin=env[`${prefix}_ORIGIN`];if(!origin)return null;
 const keyPath=env[`${prefix}_CLIENT_KEY_FILE`],certPath=env[`${prefix}_CLIENT_CERT_FILE`],caPath=env[`${prefix}_CA_FILE`];
 if(!keyPath||!certPath||!caPath)throw Error('Incomplete service TLS configuration');
 return createMtlsServiceClient({origin,key:fs.readFileSync(keyPath),cert:fs.readFileSync(certPath),ca:fs.readFileSync(caPath)});
}
function rejectPrivilegedWebSecrets(env) {
 if(['ASLEEP_SERVER_API_KEY','IDENTITY_DATABASE_URL','ISSUER_DATABASE_URL','AUDIT_DATABASE_URL'].some(key=>env[key]))throw Error('Privileged service credentials must not be present in the web process');
}
module.exports={configuredServiceClient,rejectPrivilegedWebSecrets};
