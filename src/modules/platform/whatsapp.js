const { sqlTable } = require('../../config/sqlTable')
const express = require('express')
const prisma = require('../../config/database')
const ai = require('./assistant')
const { signatureValid, withinWindow, fail } = require('./policy')
const router = express.Router()
const graph = () =>
  `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION}`
const headers = () => ({
  Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
})
async function graphRequest(path, options = {}) {
  if (!ai.readiness().whatsapp)
    throw fail('WhatsApp ainda não configurado.', 503)
  const res = await fetch(`${graph()}/${path}`, {
    ...options,
    headers: { ...headers(), ...options.headers },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok)
    throw fail(`WhatsApp recusou a solicitação (${res.status}).`, 502)
  return res.json()
}
async function send(phone, text, audio, id) {
  let payload = {
    messaging_product: 'whatsapp',
    to: phone,
    type: 'text',
    text: { body: text },
  }
  if (audio) {
    const form = new FormData()
    form.set('messaging_product', 'whatsapp')
    form.set('file', new Blob([audio], { type: 'audio/mpeg' }), 'resposta.mp3')
    form.set('type', 'audio/mpeg')
    const media = await graphRequest(
      `${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`,
      { method: 'POST', body: form },
    )
    payload = {
      messaging_product: 'whatsapp',
      to: phone,
      type: 'audio',
      audio: { id: media.id },
    }
  }
  payload.biz_opaque_callback_data = id
  const data = await graphRequest(
    `${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  )
  if (!data.messages?.[0]?.id)
    throw fail('O WhatsApp não confirmou o identificador da mensagem.', 502)
  return data.messages[0].id
}
async function readAudio(id) {
  const meta = await graphRequest(id)
  const url = new URL(meta.url)
  if (
    url.protocol !== 'https:' ||
    !(
      url.hostname === 'lookaside.fbsbx.com' ||
      url.hostname.endsWith('.facebook.com') ||
      url.hostname.endsWith('.fbcdn.net')
    )
  )
    throw fail('Origem do áudio não reconhecida.')
  if (meta.file_size > 8 * 1024 * 1024)
    throw fail('Áudio acima de 8 MB. Encaminhado para atendimento humano.')
  const res = await fetch(url, {
    headers: headers(),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw fail('Não foi possível obter o áudio.', 502)
  const chunks = []
  let total = 0
  for await (const chunk of res.body) {
    total += chunk.length
    if (total > 8 * 1024 * 1024) {
      throw fail('Áudio acima de 8 MB.')
    }
    chunks.push(chunk)
  }
  return ai.transcribe(Buffer.concat(chunks), meta.mime_type || 'audio/ogg')
}
router.get('/', (req, res) => {
  const token = process.env.WHATSAPP_VERIFY_TOKEN
  if (
    token &&
    req.query['hub.mode'] === 'subscribe' &&
    req.query['hub.verify_token'] === token
  )
    return res.type('text').send(String(req.query['hub.challenge'] || ''))
  res.sendStatus(403)
})
async function ingest(payload) {
  if (payload.object !== 'whatsapp_business_account') return
  const settings = await ai.getSettings()
  for (const entry of payload.entry || [])
    for (const change of entry.changes || []) {
      const value = change.value
      // This application may share a Meta provider app with another business.
      if (
        !process.env.WHATSAPP_PHONE_NUMBER_ID ||
        value?.metadata?.phone_number_id !==
          process.env.WHATSAPP_PHONE_NUMBER_ID
      )
        continue
      for (const status of value.statuses || []) {
        const allowed = {
          sent: ['sending', 'uncertain'],
          delivered: ['sending', 'uncertain', 'sent'],
          read: ['sending', 'uncertain', 'sent', 'delivered'],
          failed: ['sending', 'uncertain', 'sent'],
        }
        if (allowed[status.status])
          await prisma.conversationMessage.updateMany({
            where: {
              OR: [
                { externalId: status.id },
                ...(typeof status.biz_opaque_callback_data === 'string'
                  ? [{ id: status.biz_opaque_callback_data }]
                  : []),
              ],
              direction: 'out',
              status: { in: allowed[status.status] },
            },
            data: { status: status.status, externalId: status.id },
          })
      }
      for (const message of value.messages || []) {
        if (!message.id || !/^\d{8,15}$/.test(message.from || '')) continue
        const time = new Date(Number(message.timestamp) * 1000)
        if (
          !Number.isFinite(time.getTime()) ||
          time.getTime() > Date.now() + 60000
        )
          continue
        try {
          await prisma.$transaction(async (tx) => {
            const convo = await tx.conversation.upsert({
              where: { phone: message.from },
              create: {
                phone: message.from,
                name: String(
                  value.contacts?.find((x) => x.wa_id === message.from)?.profile
                    ?.name || message.from,
                ).slice(0, 150),
                lastInboundAt: time,
                mode: settings.enabled ? 'bot' : 'human',
              },
              update: {},
            })
            const msg = await tx.conversationMessage.create({
              data: {
                conversationId: convo.id,
                externalId: message.id,
                direction: 'in',
                kind: message.type,
                text: String(
                  message.text?.body ||
                    message.interactive?.button_reply?.title ||
                    '[Mensagem de mídia]',
                ).slice(0, 6000),
                mediaId: message.audio?.id || null,
                status: 'pending',
                createdAt: time,
              },
            })
            await tx.conversation.update({
              where: { id: convo.id },
              data: {
                unread: { increment: 1 },
                revision: { increment: 1 },
                ...(time > convo.lastInboundAt ? { lastInboundAt: time } : {}),
              },
            })
            await tx.platformNotification.create({
              data: {
                title: 'Nova mensagem no WhatsApp',
                body: convo.name,
                target: convo.id,
              },
            })
            return msg
          })
        } catch (e) {
          if (e.code !== 'P2002') throw e
        }
      }
    }
}
router.post(
  '/',
  express.raw({ type: 'application/json', limit: '1mb' }),
  async (req, res, next) => {
    if (
      !signatureValid(
        req.body,
        req.get('x-hub-signature-256'),
        process.env.META_APP_SECRET,
      )
    )
      return res.sendStatus(401)
    try {
      let payload
      try {
        payload = JSON.parse(req.body.toString())
      } catch {
        throw fail('JSON inválido.')
      }
      await ingest(payload)
      res.json({ received: true })
    } catch (e) {
      next(e)
    }
  },
)
async function manualReply(id, text) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('conversations')} WHERE id = ${id} FOR UPDATE`
    const conversation = await tx.conversation.findUnique({ where: { id } })
    if (!conversation) throw fail('Conversa não encontrada.', 404)
    if (!withinWindow(conversation.lastInboundAt))
      throw fail(
        'A janela de atendimento terminou. Aguarde uma nova mensagem ou use um modelo aprovado.',
        409,
      )
    await tx.conversation.update({
      where: { id },
      data: { mode: 'human', revision: { increment: 1 } },
    })
    await tx.conversationMessage.updateMany({
      where: {
        conversationId: id,
        direction: 'out',
        status: 'queued',
        replyToId: { not: null },
      },
      data: { status: 'cancelled' },
    })
    return tx.conversationMessage.create({
      data: { conversationId: id, direction: 'out', text, status: 'queued' },
    })
  })
}
let busy = false
async function tick({ limit = 5, deadline = Infinity } = {}) {
  if (busy) return
  busy = true
  try {
    // Never automatically retry an ambiguous external send after a process interruption.
    await prisma.conversationMessage.updateMany({
      where: {
        status: 'sending',
        updatedAt: { lt: new Date(Date.now() - 120000) },
      },
      data: {
        status: 'uncertain',
        error: 'Confirme no canal antes de tentar novamente.',
      },
    })
    await prisma.conversationMessage.updateMany({
      where: {
        status: 'processing',
        updatedAt: { lt: new Date(Date.now() - 300000) },
      },
      data: { status: 'pending' },
    })
    const pending = await prisma.conversationMessage.findMany({
      where: { direction: 'in', status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    })
    for (const message of pending) {
      if (Date.now() >= deadline) break
      const claim = await prisma.conversationMessage.updateMany({
        where: { id: message.id, status: 'pending' },
        data: { status: 'processing' },
      })
      if (!claim.count) continue
      try {
        const settings = await ai.getSettings()
        const convo = await prisma.conversation.findUnique({
          where: { id: message.conversationId },
        })
        if (
          !settings.enabled ||
          !settings.active ||
          convo.mode !== 'bot' ||
          !withinWindow(convo.lastInboundAt)
        ) {
          await prisma.conversationMessage.update({
            where: { id: message.id },
            data: { status: 'received' },
          })
          continue
        }
        const count = await prisma.conversationMessage.count({
          where: {
            direction: 'out',
            replyToId: { not: null },
            createdAt: { gte: new Date(new Date().toISOString().slice(0, 10)) },
          },
        })
        if (count >= settings.active.dailyReplyLimit)
          throw fail('Limite diário de respostas automáticas atingido.')
        if (message.kind === 'audio' && message.mediaId) {
          message.text = await readAudio(message.mediaId)
          await prisma.conversationMessage.update({
            where: { id: message.id },
            data: { text: message.text },
          })
        } else if (!['text', 'interactive', 'button'].includes(message.kind))
          throw fail('Mensagem encaminhada para análise humana.')
        const history = await prisma.conversationMessage.findMany({
          where: {
            conversationId: convo.id,
            OR: [
              { direction: 'in' },
              {
                direction: 'out',
                status: { in: ['sent', 'delivered', 'read'] },
              },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 16,
        })
        const result = await ai.answer(settings.active, history.reverse())
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM ${sqlTable('assistant_settings')} WHERE id = 'musa' FOR UPDATE`
          await tx.$queryRaw`SELECT id FROM ${sqlTable('conversations')} WHERE id = ${convo.id} FOR UPDATE`
          const current = await tx.conversation.findUnique({
            where: { id: convo.id },
          })
          const config = await tx.assistantSettings.findUnique({
            where: { id: 'musa' },
          })
          const used = await tx.conversationMessage.count({
            where: {
              direction: 'out',
              replyToId: { not: null },
              createdAt: {
                gte: new Date(new Date().toISOString().slice(0, 10)),
              },
            },
          })
          if (
            current.revision === convo.revision &&
            current.mode === 'bot' &&
            config.enabled &&
            config.version === settings.version &&
            used < config.active.dailyReplyLimit
          ) {
            await tx.conversationMessage.create({
              data: {
                conversationId: convo.id,
                direction: 'out',
                text: result.reply,
                status: 'queued',
                replyToId: message.id,
                kind:
                  message.kind === 'audio' &&
                  config.active.responseMode === 'match_audio'
                    ? 'audio'
                    : 'text',
              },
            })
            if (result.handoff) {
              await tx.conversation.update({
                where: { id: convo.id },
                data: { mode: 'human' },
              })
              await tx.platformNotification.create({
                data: {
                  title: 'Atendimento precisa da Laís',
                  body: result.reason || convo.name,
                  target: convo.id,
                },
              })
            }
          }
          await tx.conversationMessage.update({
            where: { id: message.id },
            data: { status: 'received' },
          })
        })
      } catch (e) {
        await prisma.$transaction([
          prisma.conversationMessage.update({
            where: { id: message.id },
            data: {
              status: 'review',
              error: e.status ? e.message : 'Falha no atendimento automático.',
            },
          }),
          prisma.conversation.update({
            where: { id: message.conversationId },
            data: { mode: 'human', revision: { increment: 1 } },
          }),
          prisma.platformNotification.create({
            data: {
              title: 'Atendimento requer revisão',
              body: 'Abra a conversa para continuar.',
              target: message.conversationId,
            },
          }),
        ])
      }
    }
    const queued = await prisma.conversationMessage.findMany({
      where: { direction: 'out', status: 'queued' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    })
    for (const m of queued) {
      if (Date.now() >= deadline) break
      let audio
      try {
        if (m.kind === 'audio') {
          const s = await ai.getSettings()
          audio = await ai.synthesize(m.text, s.active?.voice || 'coral')
        }
        const didClaim = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM ${sqlTable('conversations')} WHERE id = ${m.conversationId} FOR UPDATE`
          const c = await tx.conversation.findUnique({
            where: { id: m.conversationId },
          })
          const latest = await tx.conversationMessage.findUnique({
            where: { id: m.id },
          })
          if (latest.status !== 'queued') return false
          if (!withinWindow(c.lastInboundAt))
            throw fail('Janela de atendimento encerrada.')
          if (m.replyToId) {
            const incoming = await tx.conversationMessage.findUnique({
              where: { id: m.replyToId },
            })
            const settings = await tx.assistantSettings.findUnique({
              where: { id: 'musa' },
            })
            // A human takeover cancels all queued automatic messages in the admin route.
            if (!settings.enabled || c.lastInboundAt > incoming.createdAt) {
              await tx.conversationMessage.update({
                where: { id: m.id },
                data: { status: 'cancelled' },
              })
              return false
            }
          }
          await tx.conversationMessage.update({
            where: { id: m.id },
            data: { status: 'sending' },
          })
          return true
        })
        if (!didClaim) continue
        const c = await prisma.conversation.findUnique({
          where: { id: m.conversationId },
        })
        const externalId = await send(c.phone, m.text, audio, m.id)
        await prisma.conversationMessage.updateMany({
          where: { id: m.id, status: { in: ['sending', 'uncertain'] } },
          data: { status: 'sent', externalId },
        })
      } catch (e) {
        await prisma.conversationMessage.updateMany({
          where: { id: m.id, status: { in: ['queued', 'sending'] } },
          data: {
            status: 'uncertain',
            error: e.status
              ? e.message
              : 'Não foi possível confirmar o envio. Confira antes de repetir.',
          },
        })
      }
    }
  } finally {
    busy = false
  }
}
module.exports = { router, ingest, tick, manualReply }
