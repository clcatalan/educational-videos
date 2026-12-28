const { createHash } = require('node:crypto');

// A fixed window stored in PostgreSQL is shared by every application worker.
// Callers must configure a trusted proxy before relying on req.ip behind one.
function createEnrollmentRateLimit(db, { maxRedemptions = 10, windowMs = 60000 } = {}) {
  if (!db || typeof db.getClient !== 'function' || !Number.isSafeInteger(maxRedemptions) || maxRedemptions < 1 || maxRedemptions > 100000 || !Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 86400000) throw new TypeError('Invalid rate limiter configuration');
  return async ip => {
    if (typeof ip !== 'string' || !ip || ip.length > 255) throw new Error('Invalid client address');
    const key = createHash('sha256').update(ip).digest();
    const client = await db.getClient();
    try {
      const result = await client.query(`INSERT INTO enrollment_rate_limits (address_digest, attempt_count, window_expires_at)
        VALUES ($1, 1, statement_timestamp() + $2::bigint * interval '1 millisecond')
        ON CONFLICT (address_digest) DO UPDATE SET
          attempt_count = CASE WHEN enrollment_rate_limits.window_expires_at <= statement_timestamp() THEN 1 ELSE LEAST(enrollment_rate_limits.attempt_count + 1, $3::integer + 1) END,
          window_expires_at = CASE WHEN enrollment_rate_limits.window_expires_at <= statement_timestamp() THEN statement_timestamp() + $2::bigint * interval '1 millisecond' ELSE enrollment_rate_limits.window_expires_at END
        RETURNING attempt_count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM window_expires_at - statement_timestamp())))::integer AS retry_seconds`, [key, windowMs, maxRedemptions]);
      const row = result.rows[0];
      if (!row || !Number.isInteger(row.attempt_count) || !Number.isInteger(row.retry_seconds)) throw new Error('Invalid rate limit response');
      return { allowed: row.attempt_count <= maxRedemptions, retryAfter: row.retry_seconds };
    } finally { client.release(); }
  };
}
module.exports = { createEnrollmentRateLimit };
