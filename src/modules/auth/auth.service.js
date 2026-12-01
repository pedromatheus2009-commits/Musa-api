const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const prisma = require('../../config/database')
const { signSession } = require('./session')
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

async function register({ email, password, nome }) {
  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) {
    const err = new Error('Email já cadastrado')
    err.status = 409
    throw err
  }
  const hash = await bcrypt.hash(password, 10)
  const user = await prisma.user.create({
    data: { email, password: hash, nome },
    select: { id: true, email: true, nome: true, isAdmin: true, createdAt: true },
  })
  const token = signSession({ ...user, password: hash })
  return { user, token }
}

async function login({ email, password }) {
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    const err = new Error('Credenciais inválidas')
    err.status = 401
    throw err
  }
  const valid = await bcrypt.compare(password, user.password)
  if (!valid) {
    const err = new Error('Credenciais inválidas')
    err.status = 401
    throw err
  }
  const token = signSession(user)
  const { password: _pw, ...safe } = user
  return { user: { ...safe, isAdmin: user.isAdmin }, token }
}

async function me(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, nome: true, isAdmin: true, createdAt: true, profile: { select: { id: true } } },
  })
  if (!user) {
    const err = new Error('Usuária não encontrada')
    err.status = 404
    throw err
  }
  return user
}

async function forgotPassword(email) {
  // Check before looking up the user: identical result for every email, no links in logs.
  const unavailable = () => Object.assign(fail('Recuperação por e-mail indisponível.', 503), { code: 'MAIL_UNAVAILABLE' })
  if (!process.env.RESEND_API_KEY || !process.env.FRONTEND_URL) throw unavailable()
  let frontend
  try { frontend = new URL(process.env.FRONTEND_URL) } catch { throw unavailable() }
  if (frontend.username || frontend.password || frontend.search || frontend.hash ||
    !(frontend.protocol === 'https:' || (process.env.NODE_ENV === 'development' && frontend.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(frontend.hostname)))) throw unavailable()
  const user = await prisma.user.findUnique({ where: { email } })
  // Sempre retorna sucesso para não revelar se o email existe
  if (!user) return

  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000) // 1 hora

  await prisma.$transaction(async tx => {
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } })
    await tx.passwordResetToken.create({ data: { userId: user.id, token: tokenHash, expiresAt } })
  })

  const resetUrl = `${frontend.origin}/redefinir-senha?token=${rawToken}`

  const { Resend } = require('resend')
  const resend = new Resend(process.env.RESEND_API_KEY)
  try {
    const result = await resend.emails.send({
    from: 'MUSA <noreply@musacasa.com.br>',
    to: email,
    subject: 'Redefinir senha — MUSA',
    html: `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px">
        <h2 style="color:#b8436e">MUSA — Redefinir senha</h2>
        <p>Olá!</p>
        <p>Recebemos uma solicitação para redefinir sua senha. Clique no botão abaixo:</p>
        <a href="${resetUrl}" style="display:inline-block;padding:12px 28px;background:#b8436e;color:#fff;border-radius:999px;text-decoration:none;font-weight:bold;margin:16px 0">
          Redefinir senha
        </a>
        <p style="color:#888;font-size:13px">Este link expira em 1 hora. Se você não solicitou isso, ignore este email.</p>
      </div>
    `,
  })
    if (result.error) throw unavailable()
  } catch {
    await prisma.passwordResetToken.deleteMany({ where: { token: tokenHash } })
    // Do not log the provider's response, email address, or reset token.
    throw unavailable()
  }
}

async function resetPassword(token, newPassword) {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const record = await prisma.passwordResetToken.findUnique({ where: { token: tokenHash } })
  if (!record || record.expiresAt <= new Date()) throw fail('Link inválido ou expirado')
  const hash = await bcrypt.hash(newPassword, 12)
  await prisma.$transaction(async tx => {
    const consumed = await tx.passwordResetToken.deleteMany({ where: { id: record.id, expiresAt: { gt: new Date() } } })
    if (consumed.count !== 1) throw fail('Link inválido ou expirado')
    await tx.user.update({ where: { id: record.userId }, data: { password: hash } })
    await tx.passwordResetToken.deleteMany({ where: { userId: record.userId } })
  })
}

async function changePassword(userId, { currentPassword, password }) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user || !await bcrypt.compare(currentPassword, user.password)) throw fail('A senha atual está incorreta.')
  if (await bcrypt.compare(password, user.password)) throw fail('Escolha uma senha diferente da atual.')
  const hash = await bcrypt.hash(password, 12)
  await prisma.$transaction(async tx => {
    const updated = await tx.user.updateMany({ where: { id: userId, password: user.password }, data: { password: hash } })
    if (updated.count !== 1) throw fail('Sua senha foi alterada em outra sessão. Entre novamente.', 409)
    await tx.passwordResetToken.deleteMany({ where: { userId } })
  })
}

module.exports = { register, login, me, forgotPassword, resetPassword, changePassword }
