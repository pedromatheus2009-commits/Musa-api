const cron = require('node-cron')
const prisma = require('../config/database')
const whatsapp = require('../services/whatsapp')
const { withLease } = require('./lease')

const { TIME_ZONE: TZ } = require('../config/time')

// Envia lembrete de WhatsApp para inscritos confirmados em eventos de amanhã.
// Idempotente: só envia se lembreteEnviadoEm ainda é null.
async function enviarLembretes({ deadline = Infinity } = {}) {
  if (!whatsapp.configured) return
  // Event dates are stored as UTC timestamps; the business day belongs to São Paulo.
  const [{ start_at, end_at }] = await prisma.$queryRaw`
    SELECT (((CURRENT_TIMESTAMP AT TIME ZONE ${TZ})::date + 1)::timestamp AT TIME ZONE ${TZ}) AS start_at,
           (((CURRENT_TIMESTAMP AT TIME ZONE ${TZ})::date + 2)::timestamp AT TIME ZONE ${TZ}) AS end_at`
  await prisma.reminderDispatch.updateMany({
    where: {
      status: 'sending',
      updatedAt: { lt: new Date(Date.now() - 600000) },
    },
    data: { status: 'uncertain' },
  })

  const inscricoes = await prisma.inscricao.findMany({
    where: {
      status: 'confirmada',
      lembreteEnviadoEm: null,
      evento: {
        dataHora: { gte: start_at, lt: end_at },
        status: { in: ['publicado', 'lotado'] },
      },
    },
    include: { evento: true },
  })

  for (const insc of inscricoes) {
    if (Date.now() >= deadline) break
    const claimed = await prisma.reminderDispatch.createMany({
      data: [{ inscriptionId: insc.id, status: 'sending' }],
      skipDuplicates: true,
    })
    if (!claimed.count) continue
    try {
      const sent = await whatsapp.enviarLembrete(insc, insc.evento)
      if (!sent) {
        await prisma.reminderDispatch.deleteMany({
          where: { inscriptionId: insc.id, status: 'sending' },
        })
        continue
      }
      await prisma.$transaction([
        prisma.reminderDispatch.update({
          where: { inscriptionId: insc.id },
          data: { status: 'sent' },
        }),
        prisma.inscricao.update({
          where: { id: insc.id },
          data: { lembreteEnviadoEm: new Date() },
        }),
      ])
    } catch {
      // A timeout can occur AFTER Meta accepted the message. Do not send twice.
      await prisma.reminderDispatch.update({
        where: { inscriptionId: insc.id },
        data: { status: 'uncertain' },
      })
      await prisma.platformNotification.create({
        data: {
          title: 'Confira um lembrete de evento',
          body: 'Não foi possível confirmar o envio. Confira antes de repetir.',
          target: insc.id,
        },
      })
    }
  }
}

// Libera vagas de holds vencidos (quem iniciou o pagamento e não concluiu).
async function expirarHolds() {
  const r = await prisma.inscricao.updateMany({
    where: {
      status: 'aguardando_pagamento',
      holdExpiresAt: { lt: new Date() },
    },
    data: { status: 'expirada' },
  })
  if (r.count) console.log(`[jobs] holds expirados: ${r.count}`)
}

async function run(name) {
  const tasks = {
    whatsapp: (options) =>
      require('../modules/platform/whatsapp').tick({ ...options, limit: 1 }),
    push: (options) =>
      require('../modules/platform/push').tick({ ...options, limit: 5 }),
    templates: (options) => require('./templates').tick(options),
    holds: expirarHolds,
    reminders: enviarLembretes,
    cleanup: () =>
      prisma.rateLimitBucket.deleteMany({
        where: { resetAt: { lt: new Date() } },
      }),
  }
  if (!tasks[name]) throw new Error('Unknown job')
  return withLease(`musa:${name}`, tasks[name])
}

function start() {
  const schedule = (pattern, job) =>
    cron.schedule(
      pattern,
      () => run(job).catch(() => console.error(`[jobs] Falha em ${job}.`)),
      { timezone: TZ },
    )
  schedule('*/5 * * * * *', 'whatsapp')
  schedule('*/15 * * * * *', 'push')
  schedule('*/30 * * * * *', 'templates')
  schedule('0 9 * * *', 'reminders')
  schedule('*/5 * * * *', 'holds')
  schedule('0 * * * *', 'cleanup')
  console.log(
    `⏰ Jobs agendados (lembretes 09:00 ${TZ}, expiração de holds a cada 5min)`,
  )
}

module.exports = { start, run, enviarLembretes, expirarHolds }
