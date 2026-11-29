const { z } = require('zod')
const prisma = require('../../config/database')
const webpush = require('web-push')
const allowed = (host) =>
  [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'web.push.apple.com',
  ].includes(host) ||
  host.endsWith('.notify.windows.com') ||
  host.endsWith('.push.services.mozilla.com')
const pushSchema = z
  .object({
    endpoint: z
      .string()
      .url()
      .max(2000)
      .refine((v) => {
        const u = new URL(v)
        return (
          u.protocol === 'https:' &&
          !u.username &&
          !u.password &&
          (!u.port || u.port === '443') &&
          allowed(u.hostname)
        )
      }, 'Serviço de notificações não reconhecido.'),
    expirationTime: z.number().nullable().optional(),
    keys: z
      .object({
        p256dh: z.string().min(1).max(200),
        auth: z.string().min(1).max(100),
      })
      .strict(),
  })
  .strict()
  .transform(({ endpoint, keys }) => ({ endpoint, keys }))
let busy = false
async function tick({ limit = 20, deadline = Infinity } = {}) {
  if (
    busy ||
    !process.env.VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY ||
    !process.env.VAPID_SUBJECT
  )
    return
  busy = true
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY,
    )
    const admins = await prisma.user.findMany({
      where: { isAdmin: true },
      select: { id: true },
    })
    const devices = await prisma.pushDevice.findMany({
      where: { userId: { in: admins.map((u) => u.id) } },
    })
    if (!devices.length) return
    const notices = await prisma.platformNotification.findMany({
      where: { pushedAt: null, attempts: { lt: 3 } },
      orderBy: { createdAt: 'asc' },
      take: limit,
    })
    for (const n of notices) {
      if (Date.now() >= deadline) break
      let failed = false
      for (const d of devices) {
        // Leave the notice pending if the invocation is almost over.
        if (Date.now() >= deadline) return
        try {
          await webpush.sendNotification(
            { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
            JSON.stringify({
              tag: n.id,
              title: 'Musa',
              body: 'Há uma atualização no atendimento da casa.',
              url: '/?painel=conversas',
            }),
            { TTL: 3600, timeout: 10000 },
          )
        } catch (e) {
          if ([404, 410].includes(e.statusCode))
            await prisma.pushDevice.deleteMany({
              where: { endpoint: d.endpoint },
            })
          else failed = true
        }
      }
      await prisma.platformNotification.update({
        where: { id: n.id },
        data: {
          attempts: { increment: 1 },
          ...(!failed && { pushedAt: new Date() }),
        },
      })
    }
  } finally {
    busy = false
  }
}
module.exports = { pushSchema, tick }
