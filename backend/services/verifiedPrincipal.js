const { createHash } = require('node:crypto');
// Tokens are 32 uniformly random bytes encoded as base64url. Issuance and
// delivery require a separate, verified enrollment process, not username login.
function createVerifiedPrincipalProvider(db) {
  if (!db || typeof db.query !== 'function') throw new TypeError('Database query required');
  return async req => {
    const header = req.headers.authorization;
    if (typeof header !== 'string') return null;
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
    if (!match) return null;
    const token = Buffer.from(match[1], 'base64url');
    if (token.length !== 32 || token.toString('base64url') !== match[1]) return null;
    const digest = createHash('sha256').update(token).digest();
    const result = await db.query(`SELECT u.id, u.is_admin, COALESCE(to_json(t)->>'credential_scope','participant') AS credential_scope FROM participant_access_tokens t
      JOIN users u ON u.id=t.participant_id WHERE t.token_digest=$1
      AND t.revoked_at IS NULL AND t.expires_at>now()`, [digest]);
    if (result.rows.length !== 1 || !Number.isSafeInteger(result.rows[0].id) || result.rows[0].id < 1) return null;
    return {userId:result.rows[0].id,isAdmin:result.rows[0].is_admin === true && result.rows[0].credential_scope === 'admin'};
  };
}
module.exports = {createVerifiedPrincipalProvider};
