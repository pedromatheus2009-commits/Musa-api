const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcryptjs')
const { signSession, sessionMatches } = require('../src/modules/auth/session')
const { changePasswordSchema } = require('../src/modules/auth/auth.schema')

test('password-bound sessions reject previous credentials and enforce bcrypt byte limits', () => {
  process.env.JWT_SECRET = 'unit-test-only-session-secret'
  const user = { id: 'local-user', password: 'bcrypt-hash', isAdmin: true }
  const payload = jwt.verify(signSession(user), process.env.JWT_SECRET)
  assert.equal(sessionMatches(payload, user), true)
  assert.equal(sessionMatches(payload, {...user, password: 'new-hash'}), false)
  assert.equal(sessionMatches({sub: user.id}, user), false)
  assert.equal(JSON.stringify(payload).includes(user.password), false)
  assert.equal(changePasswordSchema.safeParse({currentPassword:'existing', password:'a'.repeat(73)}).success, false)
  assert.equal(changePasswordSchema.safeParse({currentPassword:'existing', password:'á'.repeat(37)}).success, false)
})

test('password changes and recovery are atomic and revoke previous sessions', {skip: !process.env.TEST_DATABASE_URL}, async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL)
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/musa_test')
  process.env.DATABASE_URL = url.toString()
  process.env.JWT_SECRET = 'local-auth-integration-only'
  delete process.env.RESEND_API_KEY
  delete process.env.FRONTEND_URL
  const db = require('../src/config/database')
  const service = require('../src/modules/auth/auth.service')
  const app = require('../src/app')
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}/api/auth`
  const email = `${crypto.randomUUID()}@example.invalid`
  const originalPassword = 'Local-original-123!'
  const changedPassword = 'Local-changed-456!'
  const user = await db.user.create({data:{email, nome:'Auth test', password:await bcrypt.hash(originalPassword, 10), isAdmin:true}})
  const token = signSession(user)
  const call = async (path, method = 'GET', body, auth = token) => {
    const res = await fetch(base+path, {method, headers:{'content-type':'application/json', ...(auth ? {authorization:`Bearer ${auth}`} : {})}, ...(body ? {body:JSON.stringify(body)} : {})})
    return {status:res.status, body:await res.json()}
  }
  try {
    await t.test('requires an authenticated session and the current password', async () => {
      assert.equal((await call('/change-password','POST',{currentPassword:originalPassword,password:changedPassword},null)).status,401)
      assert.equal((await call('/change-password','POST',{currentPassword:'wrong-password',password:changedPassword})).status,400)
      assert.equal((await call('/me')).status,200)
      assert.equal((await call('/change-password','POST',{currentPassword:originalPassword,password:originalPassword})).status,400)
      assert.equal((await call('/change-password','POST',{currentPassword:originalPassword,password:'á'.repeat(37)})).status,400)
    })
    await t.test('missing mail configuration is explicit for known and unknown addresses without creating reset tokens', async () => {
      const known = await call('/forgot-password','POST',{email})
      const unknown = await call('/forgot-password','POST',{email:'unknown@example.invalid'})
      assert.equal(known.status,503)
      assert.deepEqual(known,unknown)
      assert.equal(await db.passwordResetToken.count({where:{userId:user.id}}),0)
    })
    await t.test('a successful change clears reset links and rejects old password and sessions', async () => {
      await db.passwordResetToken.create({data:{userId:user.id,token:crypto.randomBytes(32).toString('hex'),expiresAt:new Date(Date.now()+60000)}})
      assert.equal((await call('/change-password','POST',{currentPassword:originalPassword,password:changedPassword})).status,200)
      assert.equal((await call('/me')).status,401)
      assert.equal(await db.passwordResetToken.count({where:{userId:user.id}}),0)
      await assert.rejects(service.login({email,password:originalPassword}),{status:401})
      const signed = await service.login({email,password:changedPassword})
      assert.equal((await call('/me','GET',undefined,signed.token)).status,200)
      assert.equal(signed.user.password,undefined)
    })
    await t.test('emailed tokens are hashed at rest and only one concurrent reset succeeds', async () => {
      let message
      const resendPath = require.resolve('resend')
      const saved = require.cache[resendPath]
      require.cache[resendPath] = {id:resendPath,filename:resendPath,loaded:true,exports:{Resend:class { emails = {send:async value => {message=value; return {data:{id:'local-mail'}}}} }}}
      process.env.RESEND_API_KEY = 'test-only-no-network'
      process.env.FRONTEND_URL = 'https://musa.example.invalid'
      try {
        const previous = await service.login({email,password:changedPassword})
        await service.forgotPassword(email)
        const raw = message.html.match(/token=([a-f0-9]{64})/)[1]
        const stored = await db.passwordResetToken.findFirst({where:{userId:user.id}})
        assert.notEqual(stored.token,raw)
        assert.equal(stored.token,crypto.createHash('sha256').update(raw).digest('hex'))
        const outcomes = await Promise.allSettled([service.resetPassword(raw,'Reset-one-123!'), service.resetPassword(raw,'Reset-two-123!')])
        assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1)
        assert.equal(outcomes.filter(x=>x.status==='rejected').length,1)
        assert.equal((await call('/me','GET',undefined,previous.token)).status,401)
        assert.equal(await db.passwordResetToken.count({where:{userId:user.id}}),0)
        require.cache[resendPath].exports.Resend = class { emails = {send:async () => ({error:{message:'do not log token or provider data'}})} }
        await assert.rejects(service.forgotPassword(email),{code:'MAIL_UNAVAILABLE'})
        assert.equal(await db.passwordResetToken.count({where:{userId:user.id}}),0)
      } finally {
        if(saved) require.cache[resendPath]=saved; else delete require.cache[resendPath]
        delete process.env.RESEND_API_KEY; delete process.env.FRONTEND_URL
      }
    })
  } finally {
    await db.user.delete({where:{id:user.id}})
    await new Promise(resolve=>server.close(resolve))
    await db.$disconnect()
  }
})
