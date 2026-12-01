const { z } = require('zod')
const crypto = require('node:crypto')
const longText = z.string().trim().max(12000).default('')
const configSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    about: longText,
    tone: longText,
    customerCare: longText,
    reservations: longText,
    events: longText,
    scheduling: longText,
    payments: longText,
    handoff: longText,
    instructions: longText,
    responseMode: z.enum(['text', 'match_audio']).default('text'),
    voice: z.enum(['alloy', 'coral', 'nova', 'sage']).default('coral'),
    dailyReplyLimit: z.number().int().min(1).max(500).default(50),
    examples: z
      .array(
        z.object({
          question: z.string().trim().min(1).max(1000),
          answer: z.string().trim().min(1).max(4000),
        }),
      )
      .max(40)
      .default([]),
  })
  .strict()
const defaults = configSchema.parse({
  name: 'Assistente da Musa',
  tone: 'Acolhedora, clara e respeitosa. Apresente-se como assistente virtual da Casa Musa.',
})
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status })
function signatureValid(raw, signature, secret) {
  if (
    !Buffer.isBuffer(raw) ||
    !secret ||
    !/^sha256=[a-f0-9]{64}$/.test(signature || '')
  )
    return false
  const expected = crypto.createHmac('sha256', secret).update(raw).digest()
  return crypto.timingSafeEqual(
    expected,
    Buffer.from(signature.slice(7), 'hex'),
  )
}
function withinWindow(date, now = Date.now()) {
  const time = new Date(date).getTime()
  return Number.isFinite(time) && time <= now && now - time < 24 * 3600000
}
function financeTotals(entries, now = new Date()) {
  const result = {
    receivable: 0,
    payable: 0,
    received: 0,
    paid: 0,
    overdueReceivable: 0,
    overduePayable: 0,
  }
  for (const e of entries) {
    if (e.status === 'cancelled') continue
    const remainder = e.amount - e.fee - e.settledAmount
    const income = e.type === 'income'
    result[income ? 'receivable' : 'payable'] += remainder
    result[income ? 'received' : 'paid'] += e.settledAmount
    if (new Date(e.dueAt) < now)
      result[income ? 'overdueReceivable' : 'overduePayable'] += remainder
  }
  return result
}
const money = z.number().int().min(0).max(100000000)
const financeSchema = z
  .object({
    type: z.enum(['income', 'expense']),
    center: z.enum([
      'Bar',
      'Oficinas',
      'Eventos',
      'Locações',
      'Loja e Baú',
      'Administrativo',
    ]),
    description: z.string().trim().min(2).max(200),
    counterparty: z.string().max(200).optional(),
    eventId: z.string().uuid().optional().nullable(),
    amount: money.positive(),
    fee: money.default(0),
    settledAmount: money.default(0),
    dueAt: z.coerce.date(),
    settledAt: z.coerce.date().optional().nullable(),
    status: z.enum(['open', 'settled', 'cancelled']).default('open'),
    note: z.string().max(4000).optional(),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.fee > d.amount || d.settledAmount > d.amount - d.fee)
      ctx.addIssue({
        code: 'custom',
        message: 'O valor liquidado e as taxas não podem exceder o total.',
      })
    if (d.settledAmount > 0 && !d.settledAt)
      ctx.addIssue({
        code: 'custom',
        message: 'Informe a data efetiva do recebimento ou pagamento.',
      })
    if (d.status === 'cancelled' && d.settledAmount > 0)
      ctx.addIssue({
        code: 'custom',
        message:
          'Preserve o lançamento recebido e registre a devolução separadamente.',
      })
    if (d.status === 'settled' && d.settledAmount !== d.amount - d.fee)
      ctx.addIssue({
        code: 'custom',
        message:
          'O valor liquidado deve corresponder ao líquido para concluir.',
      })
  })
const operationSchema = z
  .object({
    kind: z.enum(['task', 'publication']),
    title: z.string().trim().min(2).max(200),
    description: z.string().max(16000).default(''),
    dueAt: z.coerce.date().nullable().optional(),
    status: z.enum(['draft', 'approved', 'done', 'cancelled']).default('draft'),
    sourceUrl: z.string().url().max(2000).optional().nullable(),
    assignee: z.string().max(100).optional(),
  })
  .strict()
const reservationSchema = z
  .object({
    space: z.string().trim().min(2).max(100),
    customer: z.string().trim().min(2).max(150),
    contact: z.string().trim().min(5).max(100),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    status: z.enum(['pending', 'confirmed', 'cancelled']).default('pending'),
    note: z.string().max(4000).optional(),
  })
  .strict()
  .refine((d) => d.endsAt > d.startsAt, 'O fim deve ser posterior ao início.')
function csvCell(value) {
  let text = String(value ?? '')
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}
module.exports = {
  configSchema,
  defaults,
  fail,
  signatureValid,
  withinWindow,
  financeTotals,
  financeSchema,
  operationSchema,
  reservationSchema,
  csvCell,
}
