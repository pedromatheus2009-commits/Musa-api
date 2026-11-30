const { sqlTable } = require('../../config/sqlTable')
const prisma = require('../../config/database')
const { formatDateTime } = require('../../config/time')

const stripe = require('../../config/stripe')
const CLIENT_URL = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(
  ',',
)[0]
const PAYMENT_METHODS = (process.env.STRIPE_PAYMENT_METHODS || 'card,pix')
  .split(',')
  .map((m) => m.trim())
const HOLD_MINUTES = 30

const err = (message, status) => Object.assign(new Error(message), { status })

const publicSelect = {
  id: true,
  tipo: true,
  titulo: true,
  descricao: true,
  dataHora: true,
  duracaoMin: true,
  local: true,
  online: true,
  linkOnline: true,
  preco: true,
  vagas: true,
  imagemUrl: true,
  status: true,
  createdAt: true,
}

// Vagas ocupadas = confirmadas + holds (aguardando pagamento) ainda válidos.
function contarOcupadas(client, eventoId) {
  return client.inscricao.count({
    where: {
      eventoId,
      OR: [
        { status: 'confirmada' },
        { status: 'aguardando_pagamento', holdExpiresAt: { gt: new Date() } },
      ],
    },
  })
}

async function comVagas(evento) {
  const ocupadas = await contarOcupadas(prisma, evento.id)
  return {
    ...evento,
    vagasRestantes: Math.max(0, evento.vagas - ocupadas),
    esgotado: ocupadas >= evento.vagas,
  }
}

// ----------------------------- público -----------------------------
async function listarAgenda({ mes, ano } = {}) {
  const where = { status: { in: ['publicado', 'lotado'] } }
  if (mes && ano) {
    where.dataHora = {
      gte: new Date(Date.UTC(ano, mes - 1, 1)),
      lt: new Date(Date.UTC(ano, mes, 1)),
    }
  } else {
    where.dataHora = { gte: new Date(Date.now() - 86400000) }
  }
  const eventos = await prisma.evento.findMany({
    where,
    select: publicSelect,
    orderBy: { dataHora: 'asc' },
    take: 200,
  })
  return Promise.all(eventos.map(comVagas))
}

async function detalhe(id) {
  const evento = await prisma.evento.findUnique({
    where: { id },
    select: publicSelect,
  })
  if (!evento || !['publicado', 'lotado'].includes(evento.status))
    throw err('Evento não encontrado', 404)
  return comVagas(evento)
}

// ----------------------------- checkout -----------------------------
async function iniciarCheckout(eventoId, dados) {
  let evento
  if (!process.env.STRIPE_SECRET_KEY)
    throw err('Pagamentos ainda não configurados.', 503)

  // Reserva a vaga de forma atômica: lock da linha do evento serializa concorrentes.
  const inscricao = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('eventos')} WHERE id = ${eventoId} FOR UPDATE`
    evento = await tx.evento.findUnique({ where: { id: eventoId } })
    if (
      !evento ||
      evento.status !== 'publicado' ||
      evento.dataHora <= new Date()
    )
      throw err('Evento não disponível para inscrição', 400)
    const ocupadas = await contarOcupadas(tx, eventoId)
    if (ocupadas >= evento.vagas) throw err('Evento esgotado', 409)
    return tx.inscricao.create({
      data: {
        eventoId,
        nome: dados.nome,
        email: dados.email,
        whatsapp: dados.whatsapp,
        status: 'aguardando_pagamento',
        origem: 'online',
        valorEsperado: evento.preco,
        holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60000),
      },
    })
  })

  let session
  try {
    session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        payment_method_types: PAYMENT_METHODS,
        customer_email: dados.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'brl',
              unit_amount: evento.preco,
              product_data: {
                name: evento.titulo,
                description: `${evento.tipo} • ${formatDateTime(evento.dataHora)}`,
              },
            },
          },
        ],
        expires_at: Math.floor(Date.now() / 1000) + HOLD_MINUTES * 60,
        success_url: `${CLIENT_URL}/agenda?compra=sucesso`,
        cancel_url: `${CLIENT_URL}/agenda`,
        metadata: { inscricaoId: inscricao.id, eventoId },
      },
      { idempotencyKey: `musa-inscricao-${inscricao.id}` },
    )
  } catch (error) {
    await prisma.inscricao.updateMany({
      where: { id: inscricao.id, status: 'aguardando_pagamento' },
      data: { status: 'expirada', holdExpiresAt: null },
    })
    throw error
  }

  await prisma.inscricao.update({
    where: { id: inscricao.id },
    data: { stripeSessionId: session.id },
  })
  return { url: session.url }
}

// ----------------------------- webhook -----------------------------
async function confirmarInscricaoPorSessao(session) {
  const inscricaoId = session.metadata?.inscricaoId
  if (
    !inscricaoId ||
    !['paid', 'no_payment_required'].includes(session.payment_status)
  )
    return
  const existing = await prisma.inscricao.findUnique({
    where: { id: inscricaoId },
  })
  if (!existing) return

  let soldOut = false
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('eventos')} WHERE id = ${existing.eventoId} FOR UPDATE`
    const current = await tx.inscricao.findUnique({
      where: { id: inscricaoId },
      include: { evento: true },
    })
    if (['confirmada', 'pagamento_revisao'].includes(current.status))
      return null
    // A webhook can arrive before the checkout response was persisted: ask Stripe to retry.
    if (!current.stripeSessionId) throw err('Sessão em sincronização.', 503)
    if (
      current.stripeSessionId !== session.id ||
      session.metadata?.eventoId !== current.eventoId
    )
      throw err('Sessão de pagamento não corresponde à inscrição.', 400)
    const expected = current.valorEsperado ?? current.evento.preco
    const occupied = await tx.inscricao.count({
      where: {
        eventoId: current.eventoId,
        id: { not: current.id },
        OR: [
          { status: 'confirmada' },
          { status: 'aguardando_pagamento', holdExpiresAt: { gt: new Date() } },
        ],
      },
    })
    const needsReview =
      session.currency !== 'brl' ||
      session.amount_total !== expected ||
      occupied >= current.evento.vagas ||
      !['publicado', 'lotado'].includes(current.evento.status) ||
      current.evento.dataHora <= new Date() ||
      current.status === 'cancelada'
    const inscricao = await tx.inscricao.update({
      where: { id: inscricaoId },
      data: {
        status: needsReview ? 'pagamento_revisao' : 'confirmada',
        valorPago: session.amount_total ?? null,
        holdExpiresAt: null,
      },
      include: { evento: true },
    })
    if (
      Number.isInteger(session.amount_total) &&
      session.amount_total > 0 &&
      session.currency === 'brl'
    )
      await tx.financeEntry.upsert({
        where: { sourceId: `stripe:${session.id}` },
        create: {
          sourceId: `stripe:${session.id}`,
          type: 'income',
          center: current.evento.tipo === 'oficina' ? 'Oficinas' : 'Eventos',
          description: `${needsReview ? 'REVISAR: ' : ''}${current.evento.titulo}`,
          counterparty: current.nome,
          eventId: current.eventoId,
          amount: session.amount_total,
          dueAt: new Date(),
          createdBy: 'stripe',
          note: 'Pagamento aprovado no provedor. Conferir taxas, data do repasse e valor recebido no banco antes de liquidar.',
        },
        update: {},
      })
    await tx.platformNotification.create({
      data: {
        title: needsReview
          ? 'Pagamento exige revisão'
          : 'Nova inscrição confirmada',
        body: `${current.nome} · ${current.evento.titulo}`,
      },
    })
    if (needsReview) return null
    const confirmadas = await tx.inscricao.count({
      where: { eventoId: inscricao.eventoId, status: 'confirmada' },
    })
    if (
      confirmadas >= inscricao.evento.vagas &&
      inscricao.evento.status === 'publicado'
    ) {
      await tx.evento.update({
        where: { id: inscricao.eventoId },
        data: { status: 'lotado' },
      })
      soldOut = true
    }
    await tx.templateDispatch.createMany({
      data: [
        {
          dedupKey: `confirmation:${inscricao.id}`,
          kind: 'confirmation',
          inscriptionId: inscricao.id,
        },
        {
          dedupKey: `admin-registration:${inscricao.id}`,
          kind: 'admin-registration',
          inscriptionId: inscricao.id,
        },
        ...(soldOut
          ? [
              {
                dedupKey: `sold-out:${inscricao.eventoId}`,
                kind: 'sold-out',
                inscriptionId: inscricao.id,
              },
            ]
          : []),
      ],
      skipDuplicates: true,
    })
  })
}

async function expirarSessao(session) {
  const inscricaoId = session.metadata?.inscricaoId
  if (!inscricaoId) return
  await prisma.inscricao.updateMany({
    where: {
      id: inscricaoId,
      stripeSessionId: session.id,
      status: 'aguardando_pagamento',
    },
    data: { status: 'expirada' },
  })
}

// ----------------------------- admin -----------------------------
async function assertEvento(id) {
  const evento = await prisma.evento.findUnique({ where: { id } })
  if (!evento) throw err('Evento não encontrado', 404)
  return evento
}

function criar(adminId, dados) {
  if (dados.status === 'publicado' && dados.dataHora <= new Date())
    throw err(
      'O evento precisa ter uma data futura para abrir inscrições.',
      400,
    )
  return prisma.evento.create({ data: { ...dados, createdById: adminId } })
}

async function atualizar(id, dados) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('eventos')} WHERE id=${id} FOR UPDATE`
    const current = await tx.evento.findUnique({ where: { id } })
    if (!current) throw err('Evento não encontrado', 404)
    if (
      (dados.status || current.status) === 'publicado' &&
      (dados.dataHora || current.dataHora) <= new Date()
    )
      throw err(
        'O evento precisa ter uma data futura para abrir inscrições.',
        400,
      )
    if (
      dados.vagas !== undefined &&
      dados.vagas < (await contarOcupadas(tx, id))
    )
      throw err(
        'A capacidade não pode ser menor que as vagas confirmadas e reservadas.',
        409,
      )
    return tx.evento.update({ where: { id }, data: dados })
  })
}

async function remover(id) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('eventos')} WHERE id=${id} FOR UPDATE`
    if (!(await tx.evento.findUnique({ where: { id } })))
      throw err('Evento não encontrado', 404)
    if (await tx.inscricao.count({ where: { eventoId: id } }))
      throw err(
        'Este evento possui inscrições. Cancele o evento para preservar seu histórico.',
        409,
      )
    return tx.evento.delete({ where: { id } })
  })
}

async function listarAdmin() {
  const eventos = await prisma.evento.findMany({
    orderBy: { dataHora: 'desc' },
  })
  return Promise.all(
    eventos.map(async (e) => {
      const confirmadas = await prisma.inscricao.count({
        where: { eventoId: e.id, status: 'confirmada' },
      })
      return {
        ...e,
        confirmadas,
        lotacaoPct: e.vagas ? Math.round((confirmadas / e.vagas) * 100) : 0,
      }
    }),
  )
}

async function listarInscricoes(eventoId) {
  const evento = await assertEvento(eventoId)
  const inscricoes = await prisma.inscricao.findMany({
    where: { eventoId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      nome: true,
      email: true,
      whatsapp: true,
      status: true,
      origem: true,
      valorPago: true,
      createdAt: true,
    },
  })
  const confirmadas = inscricoes.filter((i) => i.status === 'confirmada').length
  return {
    evento,
    inscricoes,
    confirmadas,
    lotacaoPct: evento.vagas
      ? Math.round((confirmadas / evento.vagas) * 100)
      : 0,
  }
}

async function inscricaoManual(eventoId, dados) {
  const evento = await assertEvento(eventoId)
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ${sqlTable('eventos')} WHERE id = ${eventoId} FOR UPDATE`
    const current = await tx.evento.findUnique({ where: { id: eventoId } })
    if (
      !['publicado', 'lotado'].includes(current.status) ||
      current.dataHora <= new Date()
    )
      throw err('Evento indisponível.', 409)
    const confirmadas = await tx.inscricao.count({
      where: { eventoId, status: 'confirmada' },
    })
    if ((await contarOcupadas(tx, eventoId)) >= current.vagas)
      throw err('Evento esgotado', 409)
    const inscricao = await tx.inscricao.create({
      data: {
        eventoId,
        nome: dados.nome,
        email: dados.email || `manual+${Date.now()}@musacasa.com.br`,
        whatsapp: dados.whatsapp || '5500000000000',
        status: 'confirmada',
        origem: 'manual',
      },
    })
    if (confirmadas + 1 >= evento.vagas && evento.status === 'publicado') {
      await tx.evento.update({
        where: { id: eventoId },
        data: { status: 'lotado' },
      })
    }
    return inscricao
  })
}

module.exports = {
  listarAgenda,
  detalhe,
  iniciarCheckout,
  confirmarInscricaoPorSessao,
  expirarSessao,
  criar,
  atualizar,
  remover,
  listarAdmin,
  listarInscricoes,
  inscricaoManual,
}
