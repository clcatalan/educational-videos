const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { configureProxyTrust } = require('../services/proxyTrust');
test('proxy trust defaults off and rejects broad or malformed configuration', () => {
  const app = express(); configureProxyTrust(app); assert.equal(app.get('trust proxy'), false);
  for (const address of ['true', '1', '*', '127.0.0.0/8', '127.0.0.1,10.0.0.1', ' 127.0.0.1']) {
    assert.throws(() => configureProxyTrust(app, address));
  }
  configureProxyTrust(app, '127.0.0.1'); assert.equal(app.get('trust proxy'), '127.0.0.1');
});

test('forwarded client addresses are ignored unless the actual proxy is explicitly trusted', async () => {
  const app = express(); configureProxyTrust(app); app.get('/', (req,res) => res.json({ip:req.ip}));
  const server = await new Promise(resolve => { const s=app.listen(0,'127.0.0.1',()=>resolve(s)); });
  try {
    const url=`http://127.0.0.1:${server.address().port}/`;
    let response=await fetch(url,{headers:{'x-forwarded-for':'198.51.100.12'}});
    assert.notEqual((await response.json()).ip,'198.51.100.12');
    configureProxyTrust(app,'127.0.0.1');
    response=await fetch(url,{headers:{'x-forwarded-for':'198.51.100.12'}});
    assert.equal((await response.json()).ip,'198.51.100.12');
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
