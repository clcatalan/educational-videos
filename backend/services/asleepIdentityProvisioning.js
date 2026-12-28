// Inactive building block: there is deliberately no production route, transport,
// or repository implementation. Asleep create-user contract:
// https://docs-en.asleep.ai/docs/session-api-create-user
// The transport must use the server-held API key and perform exactly one POST.
// The repository must atomically persist per-participant claims and enforce
// unique participant and SDK IDs. A pending claim must never expire into an
// automatic retry: a timed-out POST could already have created a remote user.
function createAsleepIdentityProvisioner({verifyPrincipal, repository, transport}) {
  if (typeof verifyPrincipal !== 'function' || !repository || !transport ||
      ['claim','saveCreated','bind','markUncertain'].some(k => typeof repository[k] !== 'function') ||
      typeof transport.createUser !== 'function') throw new TypeError('Provisioning dependencies required');
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 255 && id.trim() === id;
  return async function provision(req) {
    const principal = await verifyPrincipal(req);
    if (!principal || !Number.isSafeInteger(principal.userId) || principal.userId < 1) return {status:'unauthenticated'};
    // Atomic claim returns one of: claimed, pending, uncertain, created or bound.
    // Created IDs originate only from a prior successful provider response.
    const id = principal.userId;
    const claim = await repository.claim(id);
    if (!claim || !['claimed','pending','uncertain','created','bound'].includes(claim.status)) throw Error('Invalid provisioning repository state');
    if (claim.status === 'pending' || claim.status === 'uncertain') return {status:'reconciliation_required'};
    if (claim.status === 'bound') {
      if (!validId(claim.sdkUserId)) throw Error('Invalid bound SDK identity');
      return {status:'bound',sdkUserId:claim.sdkUserId};
    }
    if (claim.status === 'created') {
      if (!validId(claim.sdkUserId)) throw Error('Invalid provisioned SDK identity');
      await repository.bind(id,claim.sdkUserId);
      return {status:'bound',sdkUserId:claim.sdkUserId};
    }
    let response;
    try {
      // Do not send client IDs, participant identifiers or optional metadata.
      response = await transport.createUser({});
    } catch {
      await repository.markUncertain(id);
      return {status:'reconciliation_required'};
    }
    const sdkUserId = response?.body?.result?.user_id;
    if (response?.status !== 201 || !validId(sdkUserId)) {
      await repository.markUncertain(id);
      return {status:'reconciliation_required'};
    }
    // If persistence fails here, the durable claim stays pending and is not
    // automatically retried. Reconcile manually instead of creating again.
    await repository.saveCreated(id,sdkUserId);
    await repository.bind(id,sdkUserId);
    return {status:'bound',sdkUserId};
  };
}
module.exports={createAsleepIdentityProvisioner};
