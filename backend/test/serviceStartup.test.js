const test=require('node:test'),assert=require('node:assert/strict');const {serviceSettings}=require('../services/serviceStartup');
test('separate services reject missing and non-separated credentials',()=>{
 assert.throws(()=>serviceSettings({},'identity'));
 const env={IDENTITY_DATABASE_URL:'postgresql://worker@localhost/study',AUTH_READ_DATABASE_URL:'postgresql://auth@localhost/study',AUDIT_DATABASE_URL:'postgresql://audit@localhost/audit',SERVICE_TLS_KEY_FILE:'key',SERVICE_TLS_CERT_FILE:'cert',SERVICE_TLS_CA_FILE:'ca',SERVICE_CLIENT_FINGERPRINT:'synthetic',SERVICE_PORT:'4443',ASLEEP_SERVER_API_KEY:'synthetic'};
 assert.equal(serviceSettings(env,'identity').port,4443);assert.throws(()=>serviceSettings({...env,AUDIT_DATABASE_URL:'postgresql://audit@localhost/study'},'identity'));assert.throws(()=>serviceSettings({...env,AUTH_READ_DATABASE_URL:'postgresql://worker@localhost/study'},'identity'));assert.throws(()=>serviceSettings({...env,AUDIT_DATABASE_URL:'postgresql://audit@127.0.0.1/study'},'identity'));assert.throws(()=>serviceSettings({...env,AUDIT_DATABASE_URL:'postgresql://audit@example.test/audit'},'identity'));
});
