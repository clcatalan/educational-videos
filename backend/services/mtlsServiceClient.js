// The web process holds only its own mTLS client certificate, never service DB or provider credentials.
const https=require('node:https');
function createMtlsServiceClient({origin,key,cert,ca,timeoutMs=5000,socketPath}) {
 let url;try{url=new URL(origin)}catch{throw TypeError('HTTPS service origin required')}
 if((socketPath!==undefined&&(typeof socketPath!=='string'||!socketPath))||url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!key||!cert||!ca||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw TypeError('Invalid service configuration');
 return {post(path,body,authorization){
  if(!['/provision','/invitations','/session'].includes(path)||typeof authorization!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))throw TypeError('Invalid service request');
  const payload=JSON.stringify(body);if(Buffer.byteLength(payload)>1024)throw TypeError('Invalid service request');
  return new Promise((resolve,reject)=>{let done=false;const fail=()=>{if(!done){done=true;reject(Error('Service unavailable'))}};
   const req=https.request({protocol:'https:',hostname:url.hostname,port:url.port||443,...(socketPath?{socketPath,servername:url.hostname}:{}),path,method:'POST',key,cert,ca,rejectUnauthorized:true,agent:false,headers:{authorization,'content-type':'application/json','content-length':Buffer.byteLength(payload)}},res=>{
    let text='';res.setEncoding('utf8');res.on('data',chunk=>{text+=chunk;if(text.length>2097152){res.destroy();fail()}});res.on('error',fail);res.on('end',()=>{if(done)return;try{const data=JSON.parse(text);done=true;resolve({status:res.statusCode,body:data})}catch{fail()}});
   });req.setTimeout(timeoutMs,()=>req.destroy());req.on('error',fail);req.end(payload);
  });
 }};
}
module.exports={createMtlsServiceClient};
