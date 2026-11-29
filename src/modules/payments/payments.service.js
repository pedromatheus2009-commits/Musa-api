const prisma = require('../../config/database')
const eventosService = require('../eventos/eventos.service')
const stripe = require('../../config/stripe')

const PRICE_ID = process.env.STRIPE_PRICE_ID
const CLIENT_URL = process.env.FRONTEND_URL || process.env.CORS_ORIGIN || 'http://localhost:5173'

async function createCheckoutSession(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw Object.assign(new Error('Usuário não encontrado'), { status: 404 })

  let customerId = user.stripeCustomerId

  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: user.nome,
      metadata: { userId },
    })
    customerId = customer.id
    await prisma.user.update({
      where: { id: userId },
      data: { stripeCustomerId: customerId },
    })
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'subscription',
    payment_method_types: ['card'],
    line_items: [{ price: PRICE_ID, quantity: 1 }],
    success_url: `${CLIENT_URL}/sucesso?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${CLIENT_URL}/planos`,
    subscription_data: {
      trial_period_days: 7,
    },
    allow_promotion_codes: true,
  })

  return { url: session.url }
}

async function createPortalSession(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user?.stripeCustomerId) {
    throw Object.assign(new Error('Sem assinatura ativa'), { status: 400 })
  }

  const session = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${CLIENT_URL}/planos`,
  })

  return { url: session.url }
}

async function getSubscriptionStatus(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      subscriptionStatus: true,
      subscriptionPeriodEnd: true,
      subscriptionId: true,
      stripeCustomerId: true,
    },
  })

  const dbActive = user?.subscriptionStatus === 'active' || user?.subscriptionStatus === 'trialing'

  // Se o banco não mostra ativo mas há um customer Stripe, sincroniza direto da API
  if (!dbActive && user?.stripeCustomerId) {
    try {
      const subscriptions = await stripe.subscriptions.list({
        customer: user.stripeCustomerId,
        status: 'all',
        limit: 1,
      })
      const sub = subscriptions.data[0]
      if (sub) {
        await _updateUserSubscription(user.stripeCustomerId, sub)
        const isActive = sub.status === 'active' || sub.status === 'trialing'
        return {
          status: sub.status,
          periodEnd: new Date(sub.current_period_end * 1000),
          active: isActive,
        }
      }
    } catch {
      // Falha silenciosa — retorna o que tem no banco
    }
  }

  return {
    status: user?.subscriptionStatus || null,
    periodEnd: user?.subscriptionPeriodEnd || null,
    active: dbActive,
  }
}

async function handleWebhook(rawBody, signature) {
  let event
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET)
  } catch {
    throw Object.assign(new Error('Assinatura do webhook inválida'), { status: 400 })
  }

  const sub = event.data.object

  switch (event.type) {
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.completed': {
      if (sub.mode === 'subscription') {
        const subscription = await stripe.subscriptions.retrieve(sub.subscription)
        await _updateUserSubscription(sub.customer, subscription)
      } else if (sub.mode === 'payment' && sub.metadata?.inscricaoId) {
        await eventosService.confirmarInscricaoPorSessao(sub)
      }
      break
    }

    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      if (sub.metadata?.inscricaoId) await eventosService.expirarSessao(sub)
      break
    }

    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      await _updateUserSubscription(sub.customer, sub)
      break
    }
  }

  return { received: true }
}

async function _updateUserSubscription(customerId, subscription) {
  const user = await prisma.user.findUnique({ where: { stripeCustomerId: customerId } })
  if (!user) return

  const status = subscription.status
  const rawEnd = subscription.current_period_end ?? subscription.trial_end
  const periodEnd = rawEnd ? new Date(rawEnd * 1000) : null

  await prisma.user.update({
    where: { id: user.id },
    data: {
      subscriptionId: subscription.id,
      subscriptionStatus: status,
      ...(periodEnd && { subscriptionPeriodEnd: periodEnd }),
    },
  })
}

module.exports = { createCheckoutSession, createPortalSession, getSubscriptionStatus, handleWebhook }
