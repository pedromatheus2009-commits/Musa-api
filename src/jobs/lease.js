const { randomUUID } = require('node:crypto')
const prisma = require('../config/database')
const { sqlTable } = require('../config/sqlTable')

// Stored in Postgres: process-local flags do not serialize different Vercel instances.
// 10 minutes exceeds the configured 300-second maximum invocation duration.
async function withLease(name, task, db = prisma) {
  const owner = randomUUID()
  const rows = await db.$queryRaw`
    INSERT INTO ${sqlTable('job_leases')} AS leases (name, owner, expires_at)
    VALUES (${name}, ${owner}, CURRENT_TIMESTAMP + INTERVAL '10 minutes')
    ON CONFLICT (name) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at
    WHERE leases.expires_at < CURRENT_TIMESTAMP
    RETURNING owner`
  if (!rows.length) return { status: 'busy' }
  try {
    await task({ deadline: Date.now() + 210000 })
    return { status: 'completed' }
  } finally {
    await db.jobLease.deleteMany({ where: { name, owner } })
  }
}

module.exports = { withLease }
