// Claim ownership is persisted before the external request. Unknown outcomes never retry automatically.
function createAsleepIdentityRepository(db) {
  if (!db || typeof db.getClient !== 'function') throw new TypeError('Database client required');
  async function tx(fn) {
    const c=await db.getClient();
    try { await c.query('BEGIN'); const result=await fn(c); await c.query('COMMIT'); return result; }
    catch(e) { await c.query('ROLLBACK').catch(()=>{}); throw e; } finally { c.release(); }
  }
  return {
    async claim(id) { return tx(async c=>{
      const inserted=await c.query(`INSERT INTO asleep_identity_claims(participant_id,state) SELECT $1,'pending' WHERE NOT EXISTS (SELECT 1 FROM participant_asleep_identities WHERE participant_id=$1) ON CONFLICT DO NOTHING RETURNING participant_id`,[id]);
      if(inserted.rowCount) return {status:'claimed'};
      const r=await c.query('SELECT state,sdk_user_id FROM asleep_identity_claims WHERE participant_id=$1 FOR UPDATE',[id]);
      if (!r.rows.length) return {status:'uncertain'}; // A pre-existing mapping has no provisioning provenance.
      const claim=r.rows[0];
      // A claim alone is not proof of a participant binding. Refuse corrupt or
      // partial state instead of returning an SDK identity to the client.
      if(claim.state==='bound') {
        const identity=await c.query('SELECT asleep_user_id FROM participant_asleep_identities WHERE participant_id=$1',[id]);
        if(identity.rows.length!==1 || identity.rows[0].asleep_user_id!==claim.sdk_user_id) return {status:'uncertain'};
      }
      return {status:claim.state,sdkUserId:claim.sdk_user_id};
    }); },
    async saveCreated(id,sdkId) { return tx(async c=>{
      const r=await c.query("UPDATE asleep_identity_claims SET state='created',sdk_user_id=$2,updated_at=now() WHERE participant_id=$1 AND state='pending' RETURNING participant_id",[id,sdkId]);
      if(r.rowCount!==1) throw Error('Claim is not pending');
    }); },
    async markUncertain(id) { return tx(async c=>{
      const r=await c.query("UPDATE asleep_identity_claims SET state='uncertain',updated_at=now() WHERE participant_id=$1 AND state='pending' RETURNING participant_id",[id]);
      if(r.rowCount!==1) throw Error('Claim is not pending');
    }); },
    async bind(id,sdkId) { return tx(async c=>{
      const r=await c.query("SELECT sdk_user_id FROM asleep_identity_claims WHERE participant_id=$1 AND state='created' FOR UPDATE",[id]);
      if(r.rows.length!==1 || r.rows[0].sdk_user_id!==sdkId) throw Error('Unverified SDK identity');
      await c.query('INSERT INTO participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES($1,$2,now()) ON CONFLICT DO NOTHING',[id,sdkId]);
      const existing=await c.query('SELECT asleep_user_id FROM participant_asleep_identities WHERE participant_id=$1',[id]);
      if(existing.rows.length!==1 || existing.rows[0].asleep_user_id!==sdkId) throw Error('Identity binding conflict');
      await c.query("UPDATE asleep_identity_claims SET state='bound',updated_at=now() WHERE participant_id=$1 AND state='created'",[id]);
    }); },
    // Never accept an SDK ID from an operator. Only a previously persisted
    // provider response may be resumed, with an audit row in the same transaction.
    async reconcileCreated(id,actorId) { return tx(async c=>{
      if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(actorId)||actorId<1)throw Error('Invalid reconciliation request');
      const r=await c.query('SELECT state,sdk_user_id FROM asleep_identity_claims WHERE participant_id=$1 FOR UPDATE',[id]);
      if(r.rows.length!==1 || !['created','bound'].includes(r.rows[0].state)) return {status:'manual_evidence_required'};
      const claim=r.rows[0],sdkId=claim.sdk_user_id;
      if(typeof sdkId!=='string'||!sdkId.trim()||sdkId!==sdkId.trim()||sdkId.length>255)throw Error('Invalid persisted SDK identity');
      if(claim.state==='created') await c.query('INSERT INTO participant_asleep_identities(participant_id,asleep_user_id,verified_at) VALUES($1,$2,now()) ON CONFLICT DO NOTHING',[id,sdkId]);
      const mapping=await c.query('SELECT asleep_user_id FROM participant_asleep_identities WHERE participant_id=$1',[id]);
      if(mapping.rows.length!==1||mapping.rows[0].asleep_user_id!==sdkId)throw Error('Identity binding conflict');
      if(claim.state==='created') {
        const changed=await c.query("UPDATE asleep_identity_claims SET state='bound',updated_at=now() WHERE participant_id=$1 AND state='created' RETURNING participant_id",[id]);
        if(changed.rowCount!==1)throw Error('Claim changed');
      }
      await c.query("INSERT INTO asleep_identity_reconciliation_audit(actor_id,participant_id,action) VALUES($1,$2,$3)",[actorId,id,claim.state==='created'?'resumed_created':'already_bound']);
      return {status:'bound',changed:claim.state==='created'};
    }); },
    async lookupBound(id) { return tx(async c=>{
      const r=await c.query("SELECT i.asleep_user_id FROM participant_asleep_identities i JOIN asleep_identity_claims c ON c.participant_id=i.participant_id AND c.sdk_user_id=i.asleep_user_id AND c.state='bound' WHERE i.participant_id=$1",[id]);
      return r.rows.length===1?r.rows[0].asleep_user_id:null;
    }); }
  };
}
module.exports={createAsleepIdentityRepository};