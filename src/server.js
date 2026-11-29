require('dotenv').config()

// Validação de ambiente no boot.
// Hard-fail apenas no que impede o app de subir; o resto degrada com aviso
// (para não derrubar produção em um deploy se uma var de Stripe/CORS faltar).
const hardRequired = ['DATABASE_URL', 'JWT_SECRET']
const missingHard = hardRequired.filter((k) => !process.env[k])
if (missingHard.length) {
  console.error(
    `❌ Variáveis de ambiente obrigatórias ausentes: ${missingHard.join(', ')}`,
  )
  process.exit(1)
}
if (process.env.NODE_ENV === 'production') {
  const recommended = [
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'CORS_ORIGIN',
  ]
  const missing = recommended.filter((k) => !process.env[k])
  if (missing.length) {
    console.warn(
      `⚠️  Variáveis recomendadas ausentes (funcionalidades podem degradar): ${missing.join(', ')}`,
    )
  }
}

const app = require('./app')

const PORT = process.env.PORT || 3001
if (!process.env.VERCEL)
  app.listen(PORT, () => {
    console.log(`🚀 MUSA API rodando em http://localhost:${PORT}`)
    console.log(`   Health: http://localhost:${PORT}/api/health`)
    if (process.env.DISABLE_JOBS !== 'true') {
      require('./jobs').start()
    }
  })

module.exports = app
