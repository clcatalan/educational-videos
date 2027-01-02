const net = require('node:net');
// Trust only one explicitly configured proxy address, never a broad hop count or subnet.
function configureProxyTrust(app, address) {
  if (address === undefined || address === '') { app.set('trust proxy', false); return; }
  if (typeof address !== 'string' || address !== address.trim() || !net.isIP(address)) {
    throw new Error('TRUST_PROXY_IP must be a single proxy IP address');
  }
  app.set('trust proxy', address);
}
module.exports = { configureProxyTrust };
