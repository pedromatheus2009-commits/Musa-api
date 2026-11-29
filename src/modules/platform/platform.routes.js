const { sqlTable } = require('../../config/sqlTable')
const express = require('express')
const { z } = require('zod')
const { sharedRateLimit } = require('../../middleware/sharedRateLimit')
const prisma = require('../../config/database')
const { verifyJWT } = require('../../middleware/auth')
const ai = require('./assistant')
const wa = require('./whatsapp')
const {
  configSchema,
  fail,
  financeSchema,
  operationSchema,
  reservationSchema,
  financeTotals,
  csvCell,
} = require('./policy')
const { pushSchema } = require('./push')
const social = require('./social')
const { createEventoSchema } = require('../eventos/eventos.schema')
const router = express.Router()
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    if (e instanceof z.ZodError)
      return res
        .status(400)
        .json({ error: e.issues.map((x) => x.message).join(' ') })
    next(e)
  })
router.use(verifyJWT, async (req, res, next) => {
  try {
    const u = await prisma.user.findUnique({
      where: { id: req.user.sub },
      select: { isAdmin: true },
    })
    if (!u?.isAdmin)
      return res
        .status(403)
        .json({ error: 'Acesso restrito à gestão da Musa.' })
    next()
  } catch (e) {
    next(e)
  }
})
const audit = (tx, req, action, target) =>
  tx.platformAudit.create({ data: { authorId: req.user.sub, action, target } })
const revision = z.number().int().nonnegative()
const id = z.string().uuid()
async function optimistic(model, key, rev, data, tx = prisma) {
  const result = await tx[model].updateMany({
    where: { id: key, revision: rev },
    data: { ...data, revision: { increment: 1 } },
  })
  if (!result.count)
    throw fail(
      'Este registro mudou em outra sessão. Atualize a página antes de salvar.',
      409,
    )
  return tx[model].findUnique({ where: { id: key } })
}
const aiLimit = sharedRateLimit('assistant-tests', {
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'Limite de testes atingido. Tente novamente em alguns minutos.',
  },
})
router.get(
  '/overview',
  wrap(async (req, res) => {
    const [
      settings,
      events,
      entries,
      notifications,
      conversations,
      stock,
      tasks,
    ] = await Promise.all([
      ai.getSettings(),
      prisma.evento.findMany({
        where: { dataHora: { gte: new Date() }, status: { not: 'cancelado' } },
        orderBy: { dataHora: 'asc' },
        take: 6,
      }),
      prisma.financeEntry.findMany(),
      prisma.platformNotification.findMany({
        where: { readAt: null },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.conversation.count({ where: { unread: { gt: 0 } } }),
      prisma.stockItem.findMany(),
      prisma.operationItem.count({
        where: { status: { in: ['draft', 'approved'] } },
      }),
    ])
    res.json({
      assistant: { enabled: settings.enabled, version: settings.version },
      events,
      finance: financeTotals(entries),
      notifications,
      unreadConversations: conversations,
      lowStock: stock.filter((s) => Number(s.quantity) <= Number(s.minimum)),
      pendingTasks: tasks,
      integrations: ai.readiness(),
    })
  }),
)
router.get(
  '/assistant',
  wrap(async (req, res) =>
    res.json({
      settings: await ai.getSettings(),
      versions: await prisma.assistantVersion.findMany({
        orderBy: { version: 'desc' },
        take: 30,
      }),
      integrations: ai.readiness(),
    }),
  ),
)
router.put(
  '/assistant/draft',
  wrap(async (req, res) => {
    const { config, revision: rev } = z
      .object({ config: configSchema, revision })
      .strict()
      .parse(req.body)
    const result = await prisma.$transaction(async (tx) => {
      const result = await optimistic(
        'assistantSettings',
        'musa',
        rev,
        { draft: config },
        tx,
      )
      await audit(tx, req, 'assistant.draft', 'musa')
      return result
    })
    res.json(result)
  }),
)
router.post(
  '/assistant/publish',
  wrap(async (req, res) => {
    const { revision: rev } = z.object({ revision }).strict().parse(req.body)
    res.json(
      await prisma.$transaction(async (tx) => {
        const s = await tx.assistantSettings.findUnique({
          where: { id: 'musa' },
        })
        if (!s) throw fail('Salve suas orientações primeiro.')
        const config = configSchema.parse(s.draft)
        if (!config.about.trim() || !config.handoff.trim())
          throw fail(
            'Preencha sobre a casa e quando chamar a Laís antes de publicar.',
          )
        const updated = await optimistic(
          'assistantSettings',
          'musa',
          rev,
          { active: config, version: { increment: 1 } },
          tx,
        )
        await tx.assistantVersion.create({
          data: { version: updated.version, config, authorId: req.user.sub },
        })
        await audit(tx, req, 'assistant.publish', String(updated.version))
        return updated
      }),
    )
  }),
)
router.post(
  '/assistant/restore',
  wrap(async (req, res) => {
    const data = z
      .object({ version: z.number().int().positive(), revision })
      .strict()
      .parse(req.body)
    const version = await prisma.assistantVersion.findUnique({
      where: { version: data.version },
    })
    if (!version) throw fail('Versão não encontrada.', 404)
    res.json(
      await prisma.$transaction(async (tx) => {
        const result = await optimistic(
          'assistantSettings',
          'musa',
          data.revision,
          { draft: configSchema.parse(version.config) },
          tx,
        )
        await audit(tx, req, 'assistant.restore-draft', String(data.version))
        return result
      }),
    )
  }),
)
router.post(
  '/assistant/enabled',
  wrap(async (req, res) => {
    const data = z
      .object({ enabled: z.boolean(), revision })
      .strict()
      .parse(req.body)
    const s = await ai.getSettings()
    const ready = ai.readiness()
    if (data.enabled && (!s.active || !ready.ai || !ready.whatsapp))
      throw fail(
        'Publique as orientações e configure IA e WhatsApp antes de ativar.',
        409,
      )
    res.json(
      await prisma.$transaction(async (tx) => {
        const result = await optimistic(
          'assistantSettings',
          'musa',
          data.revision,
          { enabled: data.enabled },
          tx,
        )
        await audit(
          tx,
          req,
          data.enabled ? 'assistant.enable' : 'assistant.pause',
          'musa',
        )
        return result
      }),
    )
  }),
)
router.post(
  '/assistant/test',
  aiLimit,
  wrap(async (req, res) => {
    const data = z
      .object({
        config: configSchema,
        messages: z
          .array(
            z.object({
              direction: z.enum(['in', 'out']),
              text: z.string().min(1).max(6000),
            }),
          )
          .min(1)
          .max(16),
      })
      .strict()
      .parse(req.body)
    res.json(await ai.answer(data.config, data.messages))
  }),
)
router.post(
  '/assistant/transcribe',
  aiLimit,
  express.raw({ type: ['audio/*', 'video/webm'], limit: '8mb' }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw fail('Envie um arquivo de áudio.')
    res.json({ text: await ai.transcribe(req.body, req.get('content-type')) })
  }),
)
router.get(
  '/conversations',
  wrap(async (req, res) =>
    res.json(
      await prisma.conversation.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 100,
        include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      }),
    ),
  ),
)
router.get(
  '/conversations/:id',
  wrap(async (req, res) => {
    const convo = await prisma.conversation.findUnique({
      where: { id: id.parse(req.params.id) },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 150 } },
    })
    if (!convo) throw fail('Conversa não encontrada.', 404)
    res.json({ ...convo, messages: convo.messages.reverse() })
  }),
)
router.post(
  '/conversations/:id/mode',
  wrap(async (req, res) => {
    const data = z
      .object({ mode: z.enum(['bot', 'human']), revision })
      .strict()
      .parse(req.body)
    res.json(
      await prisma.$transaction(async (tx) => {
        const result = await optimistic(
          'conversation',
          id.parse(req.params.id),
          data.revision,
          { mode: data.mode },
          tx,
        )
        if (data.mode === 'human')
          await tx.conversationMessage.updateMany({
            where: {
              conversationId: result.id,
              direction: 'out',
              status: 'queued',
              replyToId: { not: null },
            },
            data: { status: 'cancelled' },
          })
        await audit(tx, req, 'conversation.mode', result.id)
        return result
      }),
    )
  }),
)
router.post(
  '/conversations/:id/read',
  wrap(async (req, res) => {
    const data = z.object({ revision }).strict().parse(req.body)
    res.json(
      await prisma.conversation.updateMany({
        where: { id: id.parse(req.params.id), revision: data.revision },
        data: { unread: 0 },
      }),
    )
  }),
)
router.post(
  '/conversations/:id/reply',
  wrap(async (req, res) => {
    const data = z
      .object({ text: z.string().trim().min(1).max(4000) })
      .strict()
      .parse(req.body)
    if (!ai.readiness().whatsapp)
      throw fail('WhatsApp ainda não configurado.', 503)
    res
      .status(202)
      .json(await wa.manualReply(id.parse(req.params.id), data.text))
  }),
)
router.get(
  '/notifications',
  wrap(async (req, res) =>
    res.json(
      await prisma.platformNotification.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ),
  ),
)
router.post(
  '/notifications/:id/read',
  wrap(async (req, res) =>
    res.json(
      await prisma.platformNotification.update({
        where: { id: id.parse(req.params.id) },
        data: { readAt: new Date() },
      }),
    ),
  ),
)
router.get(
  '/push/key',
  wrap(async (req, res) =>
    res.json({
      publicKey: ai.readiness().push ? process.env.VAPID_PUBLIC_KEY : null,
    }),
  ),
)
router.post(
  '/push',
  wrap(async (req, res) => {
    const data = pushSchema.parse(req.body)
    await prisma.pushDevice.upsert({
      where: { endpoint: data.endpoint },
      create: { ...data.keys, endpoint: data.endpoint, userId: req.user.sub },
      update: { ...data.keys, userId: req.user.sub },
    })
    res.json({ subscribed: true })
  }),
)
router.delete(
  '/push',
  wrap(async (req, res) => {
    await prisma.pushDevice.deleteMany({
      where: {
        userId: req.user.sub,
        endpoint: z.string().url().parse(req.body.endpoint),
      },
    })
    res.json({ removed: true })
  }),
)
router.get(
  '/finance',
  wrap(async (req, res) => {
    const entries = await prisma.financeEntry.findMany({
      orderBy: { dueAt: 'desc' },
      take: 1000,
    })
    res.json({
      entries,
      totals: financeTotals(entries),
      limited: entries.length === 1000,
    })
  }),
)
router.post(
  '/finance',
  wrap(async (req, res) => {
    const data = financeSchema.parse(req.body)
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        const row = await tx.financeEntry.create({
          data: { ...data, createdBy: req.user.sub },
        })
        await audit(tx, req, 'finance.create', row.id)
        return row
      }),
    )
  }),
)
router.put(
  '/finance/:id',
  wrap(async (req, res) => {
    const { revision: rev, ...raw } = req.body
    revision.parse(rev)
    const data = financeSchema.parse(raw)
    const key = id.parse(req.params.id)
    res.json(
      await prisma.$transaction(async (tx) => {
        const old = await tx.financeEntry.findUnique({ where: { id: key } })
        if (!old) throw fail('Lançamento não encontrado.', 404)
        if (
          old.sourceId &&
          (data.amount !== old.amount || data.type !== old.type)
        )
          throw fail(
            'O valor e a natureza da venda integrada não podem ser alterados.',
          )
        const row = await optimistic('financeEntry', key, rev, data, tx)
        await audit(tx, req, 'finance.update', key)
        return row
      }),
    )
  }),
)
router.get(
  '/finance/export',
  wrap(async (req, res) => {
    const entries = await prisma.financeEntry.findMany({
      orderBy: { dueAt: 'asc' },
    })
    const rows = [
      [
        'ID',
        'Tipo',
        'Centro',
        'Descrição',
        'Bruto BRL',
        'Taxas BRL',
        'Liquidado BRL',
        'Vencimento',
        'Data efetiva',
        'Situação',
      ],
      ...entries.map((e) => [
        e.id,
        e.type,
        e.center,
        e.description,
        (e.amount / 100).toFixed(2),
        (e.fee / 100).toFixed(2),
        (e.settledAmount / 100).toFixed(2),
        e.dueAt.toISOString().slice(0, 10),
        e.settledAt?.toISOString().slice(0, 10),
        e.status,
      ]),
    ]
    res
      .type('text/csv')
      .attachment('musa-financeiro.csv')
      .send(
        '\ufeff' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n'),
      )
  }),
)
router.get(
  '/operations',
  wrap(async (req, res) =>
    res.json(
      await prisma.operationItem.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ),
  ),
)
router.post(
  '/operations',
  wrap(async (req, res) =>
    res.status(201).json(
      await prisma.operationItem.create({
        data: { ...operationSchema.parse(req.body), createdBy: req.user.sub },
      }),
    ),
  ),
)
router.put(
  '/operations/:id',
  wrap(async (req, res) => {
    const { revision: rev, ...raw } = req.body
    res.json(
      await optimistic(
        'operationItem',
        id.parse(req.params.id),
        revision.parse(rev),
        operationSchema.parse(raw),
      ),
    )
  }),
)
router.get(
  '/reservations',
  wrap(async (req, res) =>
    res.json(
      await prisma.spaceReservation.findMany({
        orderBy: { startsAt: 'desc' },
        take: 200,
      }),
    ),
  ),
)
router.post(
  '/reservations',
  wrap(async (req, res) => {
    const data = reservationSchema.parse(req.body)
    data.space = data.space.toLocaleLowerCase('pt-BR')
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${data.space}))::text`
        const clash = await tx.spaceReservation.findFirst({
          where: {
            space: data.space,
            status: { in: ['pending', 'confirmed'] },
            startsAt: { lt: data.endsAt },
            endsAt: { gt: data.startsAt },
          },
        })
        if (data.status !== 'cancelled' && clash)
          throw fail('Este espaço já está reservado nesse intervalo.', 409)
        const row = await tx.spaceReservation.create({
          data: { ...data, createdBy: req.user.sub },
        })
        await audit(tx, req, 'reservation.create', row.id)
        return row
      }),
    )
  }),
)
router.post(
  '/reservations/:id/status',
  wrap(async (req, res) => {
    const data = z
      .object({ status: z.enum(['confirmed', 'cancelled']), revision })
      .strict()
      .parse(req.body)
    res.json(
      await prisma.$transaction(async (tx) => {
        const old = await tx.spaceReservation.findUnique({
          where: { id: id.parse(req.params.id) },
        })
        if (!old || old.status === 'cancelled')
          throw fail('Reserva indisponível. Crie uma nova solicitação.', 409)
        const row = await optimistic(
          'spaceReservation',
          old.id,
          data.revision,
          { status: data.status },
          tx,
        )
        await audit(tx, req, 'reservation.status', row.id)
        return row
      }),
    )
  }),
)
router.get(
  '/stock',
  wrap(async (req, res) =>
    res.json(
      await prisma.stockItem.findMany({
        orderBy: { name: 'asc' },
        include: { movements: { orderBy: { createdAt: 'desc' }, take: 5 } },
      }),
    ),
  ),
)
router.post(
  '/stock',
  wrap(async (req, res) => {
    const data = z
      .object({
        name: z.string().trim().min(2).max(100),
        unit: z.enum(['un', 'ml', 'g', 'l', 'kg']),
        minimum: z.number().min(0).max(100000),
        unitCost: z.number().int().min(0).max(10000000),
      })
      .strict()
      .parse(req.body)
    res.status(201).json(await prisma.stockItem.create({ data }))
  }),
)
router.post(
  '/stock/:id/movements',
  wrap(async (req, res) => {
    const data = z
      .object({
        id: z.string().uuid(),
        quantity: z
          .number()
          .min(-100000)
          .max(100000)
          .refine(
            (x) =>
              x !== 0 && Math.abs(x * 1000 - Math.round(x * 1000)) < 0.000001,
            'Use até três casas decimais.',
          ),
        reason: z.string().trim().min(3).max(200),
      })
      .strict()
      .parse(req.body)
    const itemId = id.parse(req.params.id)
    res.json(
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM ${sqlTable('stock_items')} WHERE id = ${itemId} FOR UPDATE`
        const existing = await tx.stockMovement.findUnique({
          where: { id: data.id },
        })
        if (existing) {
          if (
            existing.itemId !== itemId ||
            Number(existing.quantity) !== data.quantity ||
            existing.reason !== data.reason
          )
            throw fail('Identificador de movimento já utilizado.', 409)
          return existing
        }
        const item = await tx.stockItem.findUnique({ where: { id: itemId } })
        if (!item) throw fail('Item não encontrado.', 404)
        if (Number(item.quantity) + data.quantity < 0)
          throw fail('A saída excede o estoque disponível.', 409)
        await tx.stockItem.update({
          where: { id: itemId },
          data: { quantity: { increment: data.quantity } },
        })
        const row = await tx.stockMovement.create({
          data: { ...data, itemId, authorId: req.user.sub },
        })
        await audit(tx, req, 'stock.movement', row.id)
        return row
      }),
    )
  }),
)
router.get(
  '/audit',
  wrap(async (req, res) =>
    res.json(
      await prisma.platformAudit.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ),
  ),
)
router.get(
  '/social',
  wrap(async (req, res) =>
    res.json({
      posts: await prisma.socialPost.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      accounts: social.accounts(),
      configured: social.ready(),
      ai: ai.readiness().ai,
    }),
  ),
)
router.post(
  '/social',
  wrap(async (req, res) => {
    const data = z
      .object({
        permalink: z.string().url(),
        caption: z.string().trim().min(1).max(16000),
      })
      .strict()
      .parse(req.body)
    try {
      res.status(201).json(
        await prisma.socialPost.create({
          data: { ...data, permalink: social.canonical(data.permalink) },
        }),
      )
    } catch (e) {
      if (e.code === 'P2002')
        throw fail('Esta publicação já está na plataforma.', 409)
      throw e
    }
  }),
)
router.post(
  '/social/import',
  aiLimit,
  wrap(async (req, res) =>
    res.json(
      await social.importAccount(
        z.string().regex(/^\d+$/).parse(req.body.accountId),
      ),
    ),
  ),
)
router.post(
  '/social/:id/analyze',
  aiLimit,
  wrap(async (req, res) => {
    if (!ai.readiness().ai)
      throw fail('Configure a IA para interpretar a legenda.', 503)
    const post = await prisma.socialPost.findUnique({
      where: { id: id.parse(req.params.id) },
    })
    if (!post) throw fail('Publicação não encontrada.', 404)
    res.json(await social.analyze(post))
  }),
)
router.post(
  '/social/:id/event',
  wrap(async (req, res) => {
    const data = createEventoSchema.parse(req.body)
    if (data.dataHora <= new Date())
      throw fail(
        'Revise a data: um evento passado não pode abrir novas inscrições.',
      )
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        const key = id.parse(req.params.id)
        await tx.$queryRaw`SELECT id FROM ${sqlTable('social_posts')} WHERE id=${key} FOR UPDATE`
        const post = await tx.socialPost.findUnique({ where: { id: key } })
        if (!post) throw fail('Publicação não encontrada.', 404)
        if (post.eventId)
          throw fail(
            'Esta publicação já gerou um evento. Edite-o em Oficinas & Eventos.',
            409,
          )
        const event = await tx.evento.create({
          data: { ...data, status: 'rascunho', createdById: req.user.sub },
        })
        await tx.socialPost.update({
          where: { id: key },
          data: { eventId: event.id },
        })
        await audit(tx, req, 'social.event-draft', event.id)
        return event
      }),
    )
  }),
)
module.exports = router
