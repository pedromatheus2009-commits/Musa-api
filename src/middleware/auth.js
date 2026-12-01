const jwt = require('jsonwebtoken')
const prisma = require('../config/database')
const { sessionMatches } = require('../modules/auth/session')

async function authenticate(token) {
  let payload
  try { payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }) }
  catch { return null }
  if (typeof payload.sub !== 'string') return null
  const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, password: true, isAdmin: true } })
  if (!sessionMatches(payload, user)) return null
  return { sub: user.id, isAdmin: user.isAdmin }
}

async function verifyJWT(req, res, next) {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token não fornecido' })
  }
  const token = header.slice(7)
  try {
    req.user = await authenticate(token)
    if (!req.user) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' })
    next()
  } catch (err) {
    next(err)
  }
}

function verifyAdmin(req, res, next) {
  return verifyJWT(req, res, (err) => {
    if (err) return next(err)
    if (!req.user?.isAdmin) return res.status(403).json({ error: 'Acesso restrito a administradores' })
    next()
  })
}

async function optionalJWT(req, res, next) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next()
  try {
    req.user = await authenticate(header.slice(7))
    next()
  } catch (err) { next(err) }
}

module.exports = { verifyJWT, verifyAdmin, optionalJWT }
