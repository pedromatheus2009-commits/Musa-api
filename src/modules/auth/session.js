const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')

// Bind sessions to the current password without exposing the stored bcrypt hash.
function passwordVersion(user) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(`musa-session-v1:${user.id}:${user.password}`).digest('hex')
}

function signSession(user) {
  return jwt.sign({ sub: user.id, isAdmin: user.isAdmin, pv: passwordVersion(user) }, process.env.JWT_SECRET, {
    algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  })
}

function sessionMatches(payload, user) {
  if (!user || typeof payload.pv !== 'string' || !/^[a-f0-9]{64}$/.test(payload.pv)) return false
  return crypto.timingSafeEqual(Buffer.from(payload.pv, 'hex'), Buffer.from(passwordVersion(user), 'hex'))
}

module.exports = { signSession, sessionMatches }
