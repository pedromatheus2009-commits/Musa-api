const { test } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { randomUUID } = require('node:crypto')

test('upload tickets cannot authenticate as users or access another user file', () => {
  process.env.JWT_SECRET = 'local-unit-test-only'
  const {
    uploadSpec,
    signTicket,
    readTicket,
    matchesMetadata,
  } = require('../src/modules/upload/direct')
  assert.throws(() =>
    uploadSpec({ kind: 'post-image', size: 100, mime: 'image/svg+xml' }),
  )
  assert.throws(() =>
    uploadSpec({
      kind: 'assistant-audio',
      size: 9 * 1024 * 1024,
      mime: 'audio/ogg',
    }),
  )
  const spec = uploadSpec({ kind: 'post-image', size: 1234, mime: 'image/png' })
  assert.match(spec.path, /^posts\/[a-f\d-]+\.png$/)
  const payload = {
    sub: 'owner',
    kind: spec.kind,
    size: spec.size,
    mime: spec.mime,
    path: spec.path,
    bucket: 'test',
  }
  const token = signTicket(payload)
  assert.equal(readTicket(token, 'owner').path, spec.path)
  assert.throws(() => readTicket(token, 'someone-else'))
  assert.throws(() => jwt.verify(token, process.env.JWT_SECRET))
  assert.throws(() =>
    readTicket(jwt.sign(payload, process.env.JWT_SECRET), 'owner'),
  )
  assert.equal(
    matchesMetadata({ size: 1234, contentType: 'image/png' }, payload),
    true,
  )
  assert.equal(
    matchesMetadata({ size: 1235, contentType: 'image/png' }, payload),
    false,
  )
  assert.equal(
    matchesMetadata({ size: 1234, contentType: 'text/html' }, payload),
    false,
  )
})

test(
  'serverless coordination and migration checks with local PostgreSQL',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL)
    assert.ok(
      ['127.0.0.1', 'localhost'].includes(url.hostname) &&
        url.pathname === '/musa_test',
    )
    process.env.DATABASE_URL = url.toString()
    process.env.DIRECT_URL = url.toString()
    process.env.JWT_SECRET = 'local-integration-only'
    const db = require('../src/config/database')
    const { withLease } = require('../src/jobs/lease')
    const { PostgresStore } = require('../src/middleware/sharedRateLimit')
    try {
      await t.test(
        'a second instance cannot run the same job, and crashed work can recover',
        async () => {
          const name = `test:${randomUUID()}`
          let release, entered
          const started = new Promise((r) => {
            entered = r
          })
          const hold = new Promise((r) => {
            release = r
          })
          const first = withLease(name, async () => {
            entered()
            await hold
          })
          await started
          try {
            assert.deepEqual(
              await withLease(name, () => assert.fail('ran twice')),
              { status: 'busy' },
            )
          } finally {
            release()
          }
          assert.deepEqual(await first, { status: 'completed' })
          await db.jobLease.create({
            data: { name, owner: 'crashed', expiresAt: new Date(0) },
          })
          assert.deepEqual(await withLease(name, async () => {}), {
            status: 'completed',
          })
          await assert.rejects(
            withLease(name, async () => {
              throw new Error('failed')
            }),
          )
          assert.equal(await db.jobLease.count({ where: { name } }), 0)
        },
      )
      await t.test(
        'rate limits persist between instances and count concurrent requests atomically',
        async () => {
          const prefix = `test:${randomUUID()}`,
            a = new PostgresStore(prefix),
            b = new PostgresStore(prefix)
          a.init({ windowMs: 60000 })
          b.init({ windowMs: 60000 })
          const results = await Promise.all(
            Array.from({ length: 12 }, (_, i) =>
              (i % 2 ? a : b).increment('client'),
            ),
          )
          assert.deepEqual(
            results.map((r) => r.totalHits).sort((a, b) => a - b),
            Array.from({ length: 12 }, (_, i) => i + 1),
          )
          assert.equal((await b.increment('client')).totalHits, 13)
          await db.rateLimitBucket.updateMany({
            where: { key: a.key('client') },
            data: { resetAt: new Date(0) },
          })
          assert.equal((await a.increment('client')).totalHits, 1)
          await a.resetKey('client')
        },
      )
      await t.test(
        'scheduler rejects missing credentials, disabled jobs and unknown tasks',
        async () => {
          const app = require('../src/app')
          const server = await new Promise((resolve) => {
            const s = app.listen(0, '127.0.0.1', () => resolve(s))
          })
          const base = `http://127.0.0.1:${server.address().port}/api/internal/jobs/`
          process.env.JOBS_SECRET =
            'test-only-secret-with-at-least-32-characters'
          const call = (job, auth) =>
            fetch(base + job, {
              method: 'POST',
              headers: auth ? { Authorization: `Bearer ${auth}` } : {},
            })
          try {
            assert.equal((await call('holds')).status, 401)
            assert.equal(
              (await call('holds', process.env.JOBS_SECRET)).status,
              503,
            )
            process.env.JOBS_ENABLED = 'true'
            assert.equal(
              (await call('not-a-job', process.env.JOBS_SECRET)).status,
              404,
            )
            assert.equal(
              (await call('cleanup', process.env.JOBS_SECRET)).status,
              200,
            )
          } finally {
            delete process.env.JOBS_ENABLED
            await new Promise((r) => server.close(r))
          }
        },
      )
      await t.test(
        'migration comparison catches changed values, missing rows and sequence drift',
        async () => {
          const {
            manifest,
            differences,
          } = require('../scripts/compare-databases')
          const a = `test_a_${randomUUID().replaceAll('-', '')}`,
            b = `test_b_${randomUUID().replaceAll('-', '')}`
          try {
            for (const schema of [a, b]) {
              await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
              await db.$executeRawUnsafe(
                `CREATE TABLE "${schema}".records (id serial PRIMARY KEY, value text NOT NULL)`,
              )
              await db.$executeRawUnsafe(
                `INSERT INTO "${schema}".records(value) VALUES ('original')`,
              )
            }
            const first = await manifest(db, a),
              copy = await manifest(db, b)
            assert.deepEqual(differences(first, copy), [])
            await db.$executeRawUnsafe(
              `UPDATE "${b}".records SET value='changed'`,
            )
            assert.deepEqual(differences(first, await manifest(db, b)), [
              'tables:records',
            ])
            await db.$executeRawUnsafe(
              `INSERT INTO "${b}".records(value) VALUES ('extra')`,
            )
            assert.deepEqual(differences(first, await manifest(db, b)).sort(), [
              'sequences:records_id_seq',
              'tables:records',
            ])
          } finally {
            // Generated test-only schemas, after enforcing a local test database above.
            await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${a}" CASCADE`)
            await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${b}" CASCADE`)
          }
        },
      )
      await t.test(
        'direct uploads keep credentials on the server and reject public storage for private audio',
        async () => {
          const original = global.fetch
          const app = require('../src/app')
          const server = await new Promise((resolve) => {
            const s = app.listen(0, '127.0.0.1', () => resolve(s))
          })
          const base = `http://127.0.0.1:${server.address().port}/api/upload/direct/`
          const user = await db.user.create({
            data: {
              email: `${randomUUID()}@example.invalid`,
              nome: 'Upload test',
              password: 'not-a-login',
              isAdmin: true,
            },
          })
          const token = require('../src/modules/auth/session').signSession(user)
          const env = {
            DIRECT_UPLOADS_ENABLED: 'true',
            SUPABASE_URL: 'https://storage.example.invalid',
            SUPABASE_SERVICE_KEY: 'storage-service-test',
            SUPABASE_STORAGE_BUCKET: 'media',
            SUPABASE_PRIVATE_BUCKET: 'audio',
          }
          const saved = Object.fromEntries(
            Object.keys(env).map((k) => [k, process.env[k]]),
          )
          Object.assign(process.env, env)
          global.fetch = async (input, options = {}) => {
            const url = String(input)
            if (!url.startsWith(env.SUPABASE_URL))
              return original(input, options)
            assert.notEqual(
              new Headers(options.headers).get('authorization'),
              `Bearer ${token}`,
            )
            let body
            if (url.includes('/bucket/'))
              body = { public: true, file_size_limit: 8 * 1024 * 1024 }
            else if (url.includes('/object/upload/sign/'))
              body = {
                url: '/object/upload/sign/media/test.png?token=fake-storage-only-token',
              }
            else if (url.includes('/object/info/'))
              body = { size: 1234, content_type: 'image/png' }
            else throw Error('Unexpected storage request')
            return new Response(JSON.stringify(body), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          }
          const post = (path, body) =>
            fetch(base + path, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify(body),
            })
          try {
            const signedResponse = await post('sign', {
              kind: 'post-image',
              mime: 'image/png',
              size: 1234,
            })
            assert.equal(signedResponse.status, 200)
            const signed = await signedResponse.json()
            assert.ok(signed.uploadUrl.startsWith(env.SUPABASE_URL))
            assert.equal(
              JSON.stringify(signed).includes(env.SUPABASE_SERVICE_KEY),
              false,
            )
            const done = await post('complete', { ticket: signed.ticket })
            assert.equal(done.status, 200)
            assert.match(
              (await done.json()).url,
              /\/storage\/v1\/object\/public\/media\/posts\//,
            )
            assert.equal(
              (
                await post('sign', {
                  kind: 'assistant-audio',
                  mime: 'audio/ogg',
                  size: 1234,
                })
              ).status,
              503,
            )
            await db.user.update({
              where: { id: user.id },
              data: { isAdmin: false },
            })
            assert.equal(
              (
                await post('sign', {
                  kind: 'assistant-audio',
                  mime: 'audio/ogg',
                  size: 1234,
                })
              ).status,
              403,
            )
          } finally {
            global.fetch = original
            for (const key of Object.keys(env))
              saved[key] === undefined
                ? delete process.env[key]
                : (process.env[key] = saved[key])
            await db.user.delete({ where: { id: user.id } })
            await new Promise((r) => server.close(r))
          }
        },
      )
    } finally {
      await db.$disconnect()
    }
  },
)
