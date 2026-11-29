const Stripe = require('stripe')
let client
module.exports = new Proxy(
  {},
  {
    get(_target, prop) {
      if (!process.env.STRIPE_SECRET_KEY)
        throw Object.assign(new Error('Pagamentos ainda não configurados.'), {
          status: 503,
        })
      client ||= new Stripe(process.env.STRIPE_SECRET_KEY)
      return client[prop]
    },
  },
)
