// Fixed vendor endpoint; caller must treat all failures as an ambiguous outcome.
function createAsleepApiTransport({apiKey,fetchImpl=globalThis.fetch,timeoutMs=10000}) {
  if(typeof apiKey!=='string' || !apiKey.trim() || /[\r\n]/.test(apiKey) || typeof fetchImpl!=='function') throw new TypeError('Asleep server credential required');
  if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>60000) throw new TypeError('Invalid timeout');
  return { async getSession(sdkUserId,sessionId) {
    if(typeof sdkUserId!=='string' || !sdkUserId.trim() || sdkUserId.length>255 || /[\r\n]/.test(sdkUserId) || typeof sessionId!=='string' || !sessionId.trim() || sessionId.length>255) throw new TypeError('Invalid SDK session context');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const response=await fetchImpl(`https://api.asleep.ai/data/v4/sessions/${encodeURIComponent(sessionId)}`,{method:'GET',headers:{'x-api-key':apiKey,'x-user-id':sdkUserId},redirect:'error',signal:controller.signal});
      if(response.status!==200) throw Error('Provider session lookup failed');
      const text=await response.text();if(Buffer.byteLength(text,'utf8')>2097152) throw Error('Provider response too large');
      let parsed;try{parsed=JSON.parse(text)}catch{throw Error('Invalid provider response')}
      const session=parsed?.result?.session;
      if(!session || session.id!==sessionId || !['OPEN','CLOSED','COMPLETE'].includes(session.state)) throw Error('Provider session mismatch');
      return parsed.result;
    } finally {clearTimeout(timer)}
  }, async createUser(body) {
    if(!body || Object.keys(body).length!==0) throw new TypeError('Unexpected metadata');
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const response=await fetchImpl('https://api.asleep.ai/ai/v1/users',{method:'POST',headers:{'x-api-key':apiKey,'content-type':'application/json'},body:'{}',redirect:'error',signal:controller.signal});
      const text=await response.text();
      if(Buffer.byteLength(text,'utf8')>16384) throw Error('Provider response too large');
      let parsed; try {parsed=JSON.parse(text)} catch {throw Error('Invalid provider response')}
      return {status:response.status,body:parsed};
    } finally {clearTimeout(timer)}
  }};
}
module.exports={createAsleepApiTransport};