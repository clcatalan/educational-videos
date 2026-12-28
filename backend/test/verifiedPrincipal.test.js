const test=require('node:test');const assert=require('node:assert/strict');const {createHash,randomBytes}=require('node:crypto');
const {createVerifiedPrincipalProvider}=require('../services/verifiedPrincipal');
test('verified token provider hashes token and obtains admin role from database',async()=>{
 const bytes=randomBytes(32), token=bytes.toString('base64url');let queries=0;
 const verify=createVerifiedPrincipalProvider({query:async(sql,args)=>{queries++;assert.match(sql,/expires_at>now/);assert.match(sql,/revoked_at IS NULL/);assert.deepEqual(args[0],createHash('sha256').update(bytes).digest());return {rows:[{id:17,is_admin:true,credential_scope:'admin'}]}}});
 assert.deepEqual(await verify({headers:{authorization:`Bearer ${token}`}}),{userId:17,isAdmin:true});
 for(const header of [undefined,'Bearer 7','Basic '+token,'Bearer '+token+'=','Bearer '+token+'x']) assert.equal(await verify({headers:{authorization:header}}),null);
 assert.equal(queries,1);
});
test('missing and revoked or expired credentials do not authenticate',async()=>{
 const verify=createVerifiedPrincipalProvider({query:async()=>({rows:[]})});
 assert.equal(await verify({headers:{authorization:`Bearer ${randomBytes(32).toString('base64url')}`}}),null);
 assert.throws(()=>createVerifiedPrincipalProvider({}),TypeError);
});

test('participant or legacy credentials never gain admin rights after a user promotion',async()=>{
 const token=randomBytes(32).toString('base64url');
 for(const scope of [undefined,null,'participant']) {
  const verify=createVerifiedPrincipalProvider({query:async()=>({rows:[{id:17,is_admin:true,credential_scope:scope}]})});
  assert.deepEqual(await verify({headers:{authorization:`Bearer ${token}`}}),{userId:17,isAdmin:false});
 }
 const verify=createVerifiedPrincipalProvider({query:async()=>({rows:[{id:17,is_admin:false,credential_scope:'admin'}]})});
 assert.deepEqual(await verify({headers:{authorization:`Bearer ${token}`}}),{userId:17,isAdmin:false});
});
