const rateLimit = require('express-rate-limit')
const { createHash } = require('node:crypto')
const prisma = require('../config/database')
const { sqlTable } = require('../config/sqlTable')

class PostgresStore {
  constructor(prefix, db = prisma) {
    this.prefix = prefix
    this.db = db
    this.localKeys = false
  }
  init(options) {
    this.windowMs = options.windowMs
  }
  key(value) {
    return `${this.prefix}:${createHash('sha256').update(value).digest('hex')}`
  }
  async increment(value) {
    const key = this.key(value)
    const rows = await this.db.$queryRaw`
      INSERT INTO ${sqlTable('rate_limit_buckets')} AS buckets (key, hits, reset_at)
      VALUES (${key}, 1, CURRENT_TIMESTAMP + ${this.windowMs} * INTERVAL '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN buckets.reset_at <= CURRENT_TIMESTAMP THEN 1 ELSE buckets.hits + 1 END,
        reset_at = CASE WHEN buckets.reset_at <= CURRENT_TIMESTAMP
          THEN CURRENT_TIMESTAMP + ${this.windowMs} * INTERVAL '1 millisecond' ELSE buckets.reset_at END
      RETURNING hits, reset_at`
    return { totalHits: rows[0].hits, resetTime: rows[0].reset_at }
  }
  async decrement(value) {
    await this.db
      .$executeRaw`UPDATE ${sqlTable('rate_limit_buckets')} SET hits = GREATEST(hits - 1, 0) WHERE key = ${this.key(value)}`
  }
  async resetKey(value) {
    await this.db.rateLimitBucket.deleteMany({
      where: { key: this.key(value) },
    })
  }
}

function sharedRateLimit(prefix, options) {
  return rateLimit({
    ...options,
    store: new PostgresStore(prefix),
    passOnStoreError: false,
  })
}
module.exports = { PostgresStore, sharedRateLimit }
