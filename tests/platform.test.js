const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const {
  configSchema,
  signatureValid,
  withinWindow,
  financeTotals,
  financeSchema,
  csvCell,
} = require('../src/modules/platform/policy')
const { pushSchema } = require('../src/modules/platform/push')
test('HMAC rejects altered body, missing key and malformed signature', () => {
  const body = Buffer.from('{"ok":true}'),
    key = 'test-only'
  const signature =
    'sha256=' + crypto.createHmac('sha256', key).update(body).digest('hex')
  assert.equal(signatureValid(body, signature, key), true)
  assert.equal(signatureValid(Buffer.from('{}'), signature, key), false)
  assert.equal(signatureValid(body, signature, ''), false)
  assert.equal(signatureValid(body, 'sha256=bad', key), false)
})
test('24h boundary and future timestamps are rejected', () => {
  const now = Date.now()
  assert.equal(withinWindow(now - 86400000, now), false)
  assert.equal(withinWindow(now - 86399000, now), true)
  assert.equal(withinWindow(now + 1, now), false)
})
test('financial balance supports fees and partial settlements without double counting', () => {
  const rows = [
    {
      type: 'income',
      amount: 10000,
      fee: 300,
      settledAmount: 2000,
      dueAt: '2020-01-01',
      status: 'open',
    },
    {
      type: 'expense',
      amount: 1000,
      fee: 0,
      settledAmount: 1000,
      dueAt: '2020-01-01',
      status: 'settled',
    },
    {
      type: 'income',
      amount: 99999,
      fee: 0,
      settledAmount: 0,
      dueAt: '2020-01-01',
      status: 'cancelled',
    },
  ]
  assert.deepEqual(financeTotals(rows), {
    receivable: 7700,
    payable: 0,
    received: 2000,
    paid: 1000,
    overdueReceivable: 7700,
    overduePayable: 0,
  })
  assert.equal(
    financeSchema.safeParse({
      type: 'income',
      center: 'Bar',
      description: 'Teste',
      amount: 100,
      fee: 101,
      dueAt: new Date(),
    }).success,
    false,
  )
  assert.equal(csvCell('=1+1'), '"\'=1+1"')
})
test('push endpoint cannot reach private servers', () => {
  assert.deepEqual(
    pushSchema.parse({
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      expirationTime: null,
      keys: { p256dh: 'test', auth: 'test' },
    }),
    {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      keys: { p256dh: 'test', auth: 'test' },
    },
  )
  assert.equal(
    pushSchema.safeParse({
      endpoint: 'http://127.0.0.1/admin',
      keys: { p256dh: 'x', auth: 'y' },
    }).success,
    false,
  )
  assert.equal(
    configSchema.safeParse({ name: 'Musa', dailyReplyLimit: 501 }).success,
    false,
  )
})

const enabled = Boolean(process.env.TEST_DATABASE_URL)
test(
  'platform integration with isolated PostgreSQL',
  { skip: !enabled },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL)
    assert.ok(
      ['127.0.0.1', 'localhost'].includes(url.hostname) &&
        url.pathname === '/musa_test',
      'Only local musa_test database is allowed',
    )
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
    process.env.JWT_SECRET = 'musa-test-secret-not-for-production'
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'test-musa'
    process.env.META_APP_SECRET = 'test-meta-secret'
    delete process.env.WHATSAPP_TOKEN
    delete process.env.OPENAI_API_KEY
    const db = require('../src/config/database')
    const app = require('../src/app'),
      wa = require('../src/modules/platform/whatsapp'),
      events = require('../src/modules/eventos/eventos.service')
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    const base = `http://127.0.0.1:${server.address().port}/api`
    const user = await db.user.create({
      data: {
        email: `test-${crypto.randomUUID()}@example.invalid`,
        password: 'not-a-login',
        nome: 'Gestora teste',
        isAdmin: true,
      },
    })
    const ordinary = await db.user.create({
      data: {
        email: `test-${crypto.randomUUID()}@example.invalid`,
        password: 'not-a-login',
        nome: 'Cliente teste',
        isAdmin: false,
      },
    })
    const token = jwt.sign(
      { sub: user.id, isAdmin: true },
      process.env.JWT_SECRET,
    )
    const call = async (path, method = 'GET', body, auth = token) => {
      const res = await fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      })
      return { status: res.status, data: await res.json() }
    }
    try {
      await t.test(
        'server enforces database admin role, including stale admin JWT',
        async () => {
          assert.equal(
            (await call('/platform/overview', 'GET', undefined, null)).status,
            401,
          )
          const fake = jwt.sign(
            { sub: ordinary.id, isAdmin: true },
            process.env.JWT_SECRET,
          )
          assert.equal(
            (await call('/platform/overview', 'GET', undefined, fake)).status,
            403,
          )
        },
      )
      await t.test(
        'draft publication is versioned and stale writes fail',
        async () => {
          const r = await call('/platform/assistant')
          assert.equal(r.status, 200)
          const rev = r.data.settings.revision,
            config = {
              ...r.data.settings.draft,
              about: 'Casa de encontros',
              handoff: 'Chame Laís em dúvidas.',
            }
          const writes = await Promise.all([
            call('/platform/assistant/draft', 'PUT', { config, revision: rev }),
            call('/platform/assistant/draft', 'PUT', { config, revision: rev }),
          ])
          assert.deepEqual(writes.map((x) => x.status).sort(), [200, 409])
          const saved = writes.find((x) => x.status === 200).data
          const published = await call('/platform/assistant/publish', 'POST', {
            revision: saved.revision,
          })
          assert.equal(published.status, 200)
          assert.equal(published.data.enabled, false)
          assert.equal(
            (
              await call('/platform/assistant/enabled', 'POST', {
                enabled: true,
                revision: published.data.revision,
              })
            ).status,
            409,
          )
          const restored = await call('/platform/assistant/restore', 'POST', {
            version: published.data.version,
            revision: published.data.revision,
          })
          assert.equal(restored.data.version, published.data.version)
        },
      )
      await t.test(
        'overlapping reservations race: only one succeeds, adjacent slot allowed',
        async () => {
          const r = {
            space: `sala-${crypto.randomUUID()}`,
            customer: 'Cliente teste',
            contact: '5511999999999',
            startsAt: '2030-01-01T12:00:00Z',
            endsAt: '2030-01-01T13:00:00Z',
          }
          const results = await Promise.all([
            call('/platform/reservations', 'POST', r),
            call('/platform/reservations', 'POST', r),
          ])
          assert.deepEqual(results.map((x) => x.status).sort(), [201, 409])
          assert.equal(
            (
              await call('/platform/reservations', 'POST', {
                ...r,
                startsAt: r.endsAt,
                endsAt: '2030-01-01T14:00:00Z',
              })
            ).status,
            201,
          )
        },
      )
      await t.test(
        'stock movements are idempotent and cannot make inventory negative',
        async () => {
          const item = await call('/platform/stock', 'POST', {
            name: crypto.randomUUID(),
            unit: 'un',
            minimum: 2,
            unitCost: 100,
          })
          assert.equal(item.status, 201)
          const route = `/platform/stock/${item.data.id}/movements`,
            entry = {
              id: crypto.randomUUID(),
              quantity: 3,
              reason: 'Compra teste',
            }
          assert.equal((await call(route, 'POST', entry)).status, 200)
          assert.equal((await call(route, 'POST', entry)).status, 200)
          assert.equal(
            Number(
              (await db.stockItem.findUnique({ where: { id: item.data.id } }))
                .quantity,
            ),
            3,
          )
          assert.equal(
            (
              await call(route, 'POST', {
                ...entry,
                id: crypto.randomUUID(),
                quantity: -4,
              })
            ).status,
            409,
          )
        },
      )
      await t.test(
        'Instagram links deduplicate and only create a future draft once',
        async () => {
          const permalink = `https://instagram.com/p/${crypto.randomUUID().replaceAll('-', '')}/?utm_source=test`
          const post = await call('/platform/social', 'POST', {
            permalink,
            caption: 'Oficina de demonstração',
          })
          assert.equal(post.status, 201)
          assert.equal(
            (
              await call('/platform/social', 'POST', {
                permalink: post.data.permalink,
                caption: 'Repeated',
              })
            ).status,
            409,
          )
          const payload = {
            tipo: 'oficina',
            titulo: 'Oficina futura',
            descricao: 'Texto revisado',
            dataHora: '2030-01-02T15:00:00-03:00',
            preco: 10000,
            vagas: 10,
            status: 'publicado',
          }
          assert.equal(
            (
              await call(`/platform/social/${post.data.id}/event`, 'POST', {
                ...payload,
                dataHora: '2020-01-01T12:00:00Z',
              })
            ).status,
            400,
          )
          const created = await call(
            `/platform/social/${post.data.id}/event`,
            'POST',
            payload,
          )
          assert.equal(created.status, 201)
          assert.equal(created.data.status, 'rascunho')
          assert.equal(
            (
              await call(
                `/platform/social/${post.data.id}/event`,
                'POST',
                payload,
              )
            ).status,
            409,
          )
        },
      )
      await t.test(
        'webhook rejects forgery, deduplicates messages and excludes other businesses',
        async () => {
          const from = '5511' + String(Date.now()).slice(-9),
            external = crypto.randomUUID()
          const payload = {
            object: 'whatsapp_business_account',
            entry: [
              {
                changes: [
                  {
                    value: {
                      metadata: { phone_number_id: 'test-musa' },
                      messages: [
                        {
                          id: external,
                          from,
                          timestamp: String(Math.floor(Date.now() / 1000)),
                          type: 'text',
                          text: { body: 'Oi, Musa' },
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          }
          const raw = JSON.stringify(payload),
            sig =
              'sha256=' +
              crypto
                .createHmac('sha256', process.env.META_APP_SECRET)
                .update(raw)
                .digest('hex')
          const send = (signature) =>
            fetch(base + '/whatsapp/webhook', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-hub-signature-256': signature,
              },
              body: raw,
            })
          assert.equal((await send('sha256=bad')).status, 401)
          assert.equal((await send(sig)).status, 200)
          assert.equal((await send(sig)).status, 200)
          const convo = await db.conversation.findUnique({
            where: { phone: from },
          })
          assert.equal(convo.unread, 1)
          assert.equal(
            await db.conversationMessage.count({
              where: { externalId: external },
            }),
            1,
          )
          assert.equal(
            await db.platformNotification.count({
              where: { target: convo.id },
            }),
            1,
          )
          payload.entry[0].changes[0].value.metadata.phone_number_id =
            'other-company'
          payload.entry[0].changes[0].value.messages[0].id = crypto.randomUUID()
          await wa.ingest(payload)
          assert.equal(
            await db.conversationMessage.count({
              where: { conversationId: convo.id },
            }),
            1,
          )
          await db.conversationMessage.create({
            data: {
              conversationId: convo.id,
              direction: 'out',
              text: 'Automatic queued',
              replyToId: external,
              status: 'queued',
            },
          })
          await wa.manualReply(convo.id, 'Resposta humana')
          assert.equal(
            await db.conversationMessage.count({
              where: {
                conversationId: convo.id,
                replyToId: external,
                status: 'cancelled',
              },
            }),
            1,
          )
        },
      )
      await t.test(
        'payment confirmation validates paid status and creates one receivable under concurrency',
        async () => {
          const event = await db.evento.create({
            data: {
              tipo: 'oficina',
              titulo: 'Evento teste',
              dataHora: new Date(Date.now() + 86400000),
              preco: 10000,
              vagas: 1,
              status: 'publicado',
              createdById: user.id,
            },
          })
          const ins = await db.inscricao.create({
            data: {
              eventoId: event.id,
              nome: 'Cliente',
              email: 'cliente@example.invalid',
              whatsapp: '5511999999999',
              valorEsperado: 10000,
              stripeSessionId: crypto.randomUUID(),
              holdExpiresAt: new Date(Date.now() + 60000),
            },
          })
          const session = {
            id: ins.stripeSessionId,
            metadata: { inscricaoId: ins.id, eventoId: event.id },
            amount_total: 10000,
            currency: 'brl',
            payment_status: 'unpaid',
          }
          await events.confirmarInscricaoPorSessao(session)
          assert.equal(
            (await db.inscricao.findUnique({ where: { id: ins.id } })).status,
            'aguardando_pagamento',
          )
          session.payment_status = 'paid'
          await Promise.all([
            events.confirmarInscricaoPorSessao(session),
            events.confirmarInscricaoPorSessao(session),
          ])
          assert.equal(
            (await db.inscricao.findUnique({ where: { id: ins.id } })).status,
            'confirmada',
          )
          const entries = await db.financeEntry.findMany({
            where: { sourceId: `stripe:${session.id}` },
          })
          assert.equal(entries.length, 1)
          assert.equal(entries[0].settledAmount, 0)
          assert.deepEqual(
            (
              await db.templateDispatch.findMany({
                where: { inscriptionId: ins.id },
              })
            )
              .map((x) => x.kind)
              .sort(),
            ['admin-registration', 'confirmation', 'sold-out'],
          )
          await assert.rejects(
            () => events.atualizar(event.id, { vagas: 0 }),
            (e) => e.status === 409,
          )
          await assert.rejects(
            () => events.remover(event.id),
            (e) => e.status === 409,
          )
          const late = await db.inscricao.create({
            data: {
              eventoId: event.id,
              nome: 'Atrasado',
              email: 'late@example.invalid',
              whatsapp: '5511999999998',
              valorEsperado: 10000,
              stripeSessionId: crypto.randomUUID(),
              status: 'expirada',
            },
          })
          await events.confirmarInscricaoPorSessao({
            ...session,
            id: late.stripeSessionId,
            metadata: { inscricaoId: late.id, eventoId: event.id },
          })
          assert.equal(
            (await db.inscricao.findUnique({ where: { id: late.id } })).status,
            'pagamento_revisao',
          )
          assert.equal(
            await db.inscricao.count({
              where: { eventoId: event.id, status: 'confirmada' },
            }),
            1,
          )
        },
      )
      await t.test(
        'assistant handles audio and sends once; delivery receipts never regress',
        async () => {
          const ai = require('../src/modules/platform/assistant')
          const setting = await ai.getSettings()
          await db.assistantSettings.update({
            where: { id: 'musa' },
            data: {
              active: {
                ...setting.draft,
                dailyReplyLimit: 500,
                responseMode: 'match_audio',
              },
              enabled: true,
            },
          })
          await db.conversationMessage.updateMany({
            where: { status: { in: ['pending', 'queued'] } },
            data: { status: 'cancelled' },
          })
          Object.assign(process.env, {
            OPENAI_API_KEY: 'test-only',
            OPENAI_MODEL: 'test-model',
            OPENAI_TRANSCRIBE_MODEL: 'test-transcribe',
            OPENAI_TTS_MODEL: 'test-voice',
            WHATSAPP_TOKEN: 'test-only',
            WHATSAPP_VERIFY_TOKEN: 'test-only',
            WHATSAPP_API_VERSION: 'v-test',
          })
          const c = await db.conversation.create({
            data: {
              phone: '5512' + String(Date.now()).slice(-9),
              name: 'Audio test',
              mode: 'bot',
              lastInboundAt: new Date(),
            },
          })
          const incoming = await db.conversationMessage.create({
            data: {
              conversationId: c.id,
              direction: 'in',
              kind: 'audio',
              mediaId: 'test-media',
              text: '[Mensagem de mídia]',
              status: 'pending',
            },
          })
          const originalFetch = global.fetch
          let sends = 0,
            transcribed = 0,
            spoken = 0
          global.fetch = async (url, options) => {
            const target = String(url)
            if (target.endsWith('/test-media'))
              return Response.json({
                url: 'https://lookaside.fbsbx.com/test-audio',
                mime_type: 'audio/ogg',
                file_size: 3,
              })
            if (target === 'https://lookaside.fbsbx.com/test-audio')
              return new Response(Buffer.from('ogg'))
            if (target.endsWith('/audio/transcriptions')) {
              transcribed++
              return Response.json({ text: 'Quero conhecer as oficinas.' })
            }
            if (target.endsWith('/responses')) {
              assert.match(
                JSON.parse(options.body).instructions,
                /Casa de encontros|Demonstração|Casa/,
              )
              return Response.json({
                output: [
                  {
                    content: [
                      {
                        type: 'output_text',
                        text: JSON.stringify({
                          reply:
                            'Olá! Sou a assistente virtual da Musa. Posso te apresentar nossa agenda.',
                          handoff: false,
                          reason: '',
                        }),
                      },
                    ],
                  },
                ],
              })
            }
            if (target.endsWith('/audio/speech')) {
              spoken++
              return new Response(Buffer.from('mp3'))
            }
            if (target.endsWith('/media'))
              return Response.json({ id: 'out-media' })
            if (target.endsWith('/messages')) {
              sends++
              const body = JSON.parse(options.body)
              assert.equal(body.type, 'audio')
              await wa.ingest({
                object: 'whatsapp_business_account',
                entry: [
                  {
                    changes: [
                      {
                        value: {
                          metadata: { phone_number_id: 'test-musa' },
                          statuses: [
                            {
                              id: 'out-' + incoming.id,
                              status: 'read',
                              biz_opaque_callback_data:
                                body.biz_opaque_callback_data,
                            },
                          ],
                        },
                      },
                    ],
                  },
                ],
              })
              return Response.json({ messages: [{ id: 'out-' + incoming.id }] })
            }
            throw Error('Unexpected network request in test')
          }
          try {
            await wa.tick()
            await wa.tick()
            assert.equal(transcribed, 1)
            assert.equal(spoken, 1)
            assert.equal(sends, 1)
            assert.equal(
              (
                await db.conversationMessage.findUnique({
                  where: { replyToId: incoming.id },
                })
              ).status,
              'read',
            )
          } finally {
            global.fetch = originalFetch
            await db.assistantSettings.update({
              where: { id: 'musa' },
              data: { enabled: false },
            })
            for (const key of [
              'OPENAI_API_KEY',
              'OPENAI_MODEL',
              'OPENAI_TRANSCRIBE_MODEL',
              'OPENAI_TTS_MODEL',
              'WHATSAPP_TOKEN',
            ])
              delete process.env[key]
          }
        },
      )
    } finally {
      await new Promise((resolve) => server.close(resolve))
      await db.$disconnect()
    }
  },
)
