const test=require('node:test');
const assert=require('node:assert/strict');
const {assertWebProvisioningDisabled}=require('../services/identityProvisioningGate');
test('web process refuses identity provisioning even when credentials are supplied',()=>{
  assert.doesNotThrow(()=>assertWebProvisioningDisabled({}));
  assert.doesNotThrow(()=>assertWebProvisioningDisabled({ASLEEP_IDENTITY_PROVISIONING_ENABLED:'false'}));
  assert.throws(()=>assertWebProvisioningDisabled({ASLEEP_IDENTITY_PROVISIONING_ENABLED:'true',ASLEEP_SERVER_API_KEY:'synthetic'}),/isolated identity worker/);
});
