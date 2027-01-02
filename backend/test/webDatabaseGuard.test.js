const test=require('node:test'),assert=require('node:assert/strict');const {assertWebDatabaseAccess}=require('../services/webDatabaseGuard');
test('web database startup rejects elevated roles and identity or invitation writes',async()=>{
 const safe={elevated:false,database_owner:false,role_membership:false,definer_access:false,identity_write:false,claim_write:false,audit_write:false,invite_write:false,admin_scope_write:false};
 await assertWebDatabaseAccess({query:async()=>({rows:[safe]})});
 for(const key of Object.keys(safe))await assert.rejects(assertWebDatabaseAccess({query:async()=>({rows:[{...safe,[key]:true}]})}));
 await assert.rejects(assertWebDatabaseAccess({query:async()=>({rows:[]})}));await assert.rejects(assertWebDatabaseAccess({query:async()=>{throw Error('offline')}}));
});
