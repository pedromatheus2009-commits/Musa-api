const router = require('express').Router()
const { createHash, timingSafeEqual } = require('node:crypto')
const { run } = require('./index')

router.post('/:job', async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  const secret = process.env.JOBS_SECRET
  if (!secret || secret.length < 32) return res.sendStatus(503)
  const hash = (value) => createHash('sha256').update(value).digest()
  if (
    !timingSafeEqual(
      hash(req.get('authorization') || ''),
      hash(`Bearer ${secret}`),
    )
  )
    return res.sendStatus(401)
  if (process.env.JOBS_ENABLED !== 'true')
    return res.status(503).json({ error: 'Automações pausadas.' })
  if (
    ![
      'whatsapp',
      'push',
      'templates',
      'holds',
      'reminders',
      'cleanup',
    ].includes(req.params.job)
  )
    return res.sendStatus(404)
  try {
    // Await all work. Never depend on execution continuing after the HTTP response.
    res.json(await run(req.params.job))
  } catch (error) {
    next(error)
  }
})

module.exports = router
