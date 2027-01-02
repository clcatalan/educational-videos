const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');const{randomBytes,createHash}=require('node:crypto');
const {securityMiddleware}=require('../services/securityMiddleware');const {createEnrollmentRouter}=require('../routes/enrollment');
async function serve(app,run){const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});try{await run(`http://127.0.0.1:${server.address().port}`)}finally{await new Promise(resolve=>server.close(resolve))}}
const request=async(base,path,token,body,headers={})=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:r.status===204?null:await r.json()}};
test('verified principal enforces ownership and cannot spoof admin header',async()=>{
 const token=randomBytes(32).toString('base64url'),hash=createHash('sha256').update(Buffer.from(token,'base64url')).digest();const db={query:async(sql,args)=>({rows:args[0].equals(hash)?[{id:7,is_admin:false}]:[]})};const s=securityMiddleware(db);const app=express();app.use('/users/:id',s.authenticate,s.owner,(req,res)=>res.json({user:req.header('x-user-id')}));app.use('/admin',s.authenticate,s.admin,(req,res)=>res.json({ok:true}));
 await serve(app,async base=>{assert.equal((await request(base,'/users/7')).status,401);assert.equal((await request(base,'/users/8',token)).status,403);assert.equal((await request(base,'/admin',token,undefined,{'x-user-id':'1'})).status,403);assert.equal((await request(base,'/users/7',token,undefined,{'x-user-id':'1'})).body.user,'7')});
});
test('one-time invitations issue tokens once and logout revokes the active token',async()=>{
 const invites=new Map(),tokens=new Map();const key=b=>b.toString('hex');const db={getClient:async()=>({release(){},async query(sql,args=[]){if(sql.startsWith('INSERT INTO participant_enrollment_invites')){assert.match(sql,/is_admin IS NOT TRUE/);if(args[2]===7)invites.set(key(args[0]),{id:7,used:false});return {rows:[]}}if(sql.startsWith('SELECT participant_id FROM participant_enrollment_invites')||sql.startsWith('SELECT i.participant_id FROM participant_enrollment_invites')){if(sql.startsWith('SELECT i.')){assert.match(sql,/u.is_admin IS NOT TRUE/);assert.match(sql,/FOR UPDATE OF i,u/)}const v=invites.get(key(args[0]));return {rows:v&&!v.used?[{participant_id:v.id}]:[]}}if(sql.startsWith('INSERT INTO participant_access_tokens')){tokens.set(key(args[0]),{id:args[1],revoked:false});return {rows:[]}}if(sql.startsWith('UPDATE participant_enrollment_invites')){invites.get(key(args[0])).used=true;return {rows:[]}}if(sql.startsWith('UPDATE participant_access_tokens')){const v=tokens.get(key(args[0]));if(v)v.revoked=true;return {rows:[]}}return {rows:[]}}})};
 const verify=async req=>{if(req.headers.authorization==='Bearer admin')return {userId:1,isAdmin:true};const v=tokens.get(key(createHash('sha256').update(Buffer.from(req.headers.authorization?.slice(7)||'','base64url')).digest()));return v&&!v.revoked?{userId:v.id,isAdmin:false}:null};
 const invitationIssuer={post:async(path,body,authorization)=>{assert.equal(path,'/invitations');assert.equal(authorization,'Bearer admin');const code=randomBytes(32).toString('base64url');invites.set(key(createHash('sha256').update(Buffer.from(code,'base64url')).digest()),{id:body.participantId,used:false});return {status:201,body:{status:'issued',invitation:code,expiresInSeconds:86400}}}};
 const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:verify,invitationIssuer,limiter:async()=>({allowed:true,retryAfter:1})}));await serve(app,async base=>{
 assert.equal((await request(base,'/invitations',null,{participantId:7})).status,401);const invite=await request(base,'/invitations','admin',{participantId:7});assert.equal(invite.status,201);
 const result=await request(base,'/redeem',null,{invitation:invite.body.invitation});assert.equal(result.status,201);assert.equal((await request(base,'/redeem',null,{invitation:invite.body.invitation})).status,401);
 assert.equal((await request(base,'/logout',result.body.token,{})).status,204);assert.equal((await request(base,'/logout',result.body.token,{})).status,401);
 });
});
test('invitation redemption is rate limited and resets after the configured window',async()=>{
 let now=1000,count=0,until=2000;const db={getClient:async()=>({release(){},async query(){return {rows:[]}}})};const limiter=async()=>{if(now>=until){count=0;until=now+1000}return {allowed:++count<=2,retryAfter:1}};const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:async()=>null,limiter}));
 await serve(app,async base=>{const invitation=randomBytes(32).toString('base64url');assert.equal((await request(base,'/redeem',null,{invitation})).status,401);assert.equal((await request(base,'/redeem',null,{invitation})).status,401);assert.equal((await request(base,'/redeem',null,{invitation})).status,429);now=2001;assert.equal((await request(base,'/redeem',null,{invitation})).status,401)});
});

test('enrollment fails closed when shared limiter is unavailable',async()=>{
 const db={getClient:async()=>{throw Error('unavailable')}};const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:async()=>null}));
 await serve(app,async base=>assert.equal((await request(base,'/redeem',null,{invitation:randomBytes(32).toString('base64url')})).status,503));
});

test('identity response reflects credential scope rather than user admin flag',async()=>{
 const db={getClient:async()=>({release(){},async query(){return {rows:[{id:7,username:'synthetic',is_admin:true,preferred_lecture_ids:[],preferences_set:true}]}}})};
 const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:async()=>({userId:7,isAdmin:false}),limiter:async()=>({allowed:true,retryAfter:1})}));
 await serve(app,async base=>{const result=await request(base,'/me','test');assert.equal(result.status,200);assert.equal(result.body.user.isAdmin,false)});
});

test('only the issuing scoped administrator may revoke an unused invitation',async()=>{
 const code=randomBytes(32).toString('base64url'),queries=[];let issuer=1;
 const db={getClient:async()=>({release(){},async query(sql,args){queries.push({sql,args});return {rowCount:issuer===args[1]?1:0}}})};
 const verify=async req=>req.headers.authorization==='Bearer admin'?{userId:1,isAdmin:true}:req.headers.authorization==='Bearer other'?{userId:2,isAdmin:true}:req.headers.authorization==='Bearer user'?{userId:3,isAdmin:false}:null;
 const app=express();app.use(express.json());app.use(createEnrollmentRouter({db,verifyPrincipal:verify,limiter:async()=>({allowed:true,retryAfter:1})}));
 await serve(app,async base=>{assert.equal((await request(base,'/invitations/revoke',null,{invitation:code})).status,401);assert.equal((await request(base,'/invitations/revoke','user',{invitation:code})).status,403);assert.equal((await request(base,'/invitations/revoke','admin',{invitation:'bad'})).status,400);assert.equal((await request(base,'/invitations/revoke','other',{invitation:code})).status,204);assert.equal((await request(base,'/invitations/revoke','admin',{invitation:code})).status,204)});
 assert.equal(queries.length,2);assert.match(queries[0].sql,/created_by=\$2/);assert.match(queries[0].sql,/redeemed_at IS NULL/);assert.equal(queries[0].args[1],2);assert.equal(queries[1].args[1],1);assert.equal(queries[1].args[0].length,32);
});
