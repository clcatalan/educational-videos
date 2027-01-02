// The web server cannot protect provider provenance while holding worker credentials.
function assertWebProvisioningDisabled(env) {
  if (env.ASLEEP_IDENTITY_PROVISIONING_ENABLED === 'true') {
    throw new Error('Asleep identity provisioning requires an independently isolated identity worker');
  }
}
module.exports = { assertWebProvisioningDisabled };
