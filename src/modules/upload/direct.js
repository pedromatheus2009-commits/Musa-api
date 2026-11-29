const { randomUUID, createHmac } = require('node:crypto')
const jwt = require('jsonwebtoken')
const { z } = require('zod')
const { createClient } = require('@supabase/supabase-js')
const prisma = require('../../config/database')
const { verifyJWT } = require('../../middleware/auth')
const { sharedRateLimit } = require('../../middleware/sharedRateLimit')
const { fail } = require('../platform/policy')
const router = require('express').Router()
const MB = 1024 * 1024
const image = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const video = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}
const audio = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'video/webm': 'webm',
}
const rules = {
  avatar: { folder: 'avatars', types: image, max: 5 * MB },
  'post-image': { folder: 'posts', types: image, max: 5 * MB },
  'post-video': { folder: 'videos', types: video, max: 100 * MB },
  'assistant-audio': {
    folder: 'assistant-input',
    types: audio,
    max: 8 * MB,
    private: true,
  },
}
const requestSchema = z
  .object({
    kind: z.enum(Object.keys(rules)),
    mime: z.string().max(80),
    size: z.number().int().positive(),
  })
  .strict()
const client = () =>
  createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
const ticketKey = () => {
  if (!process.env.JWT_SECRET) throw fail('Upload indisponível.', 503)
  // A storage ticket must never be accepted as an application login token.
  return createHmac('sha256', process.env.JWT_SECRET)
    .update('musa:upload-ticket:v1')
    .digest('hex')
}
function uploadSpec(body) {
  const data = requestSchema.parse(body),
    rule = rules[data.kind]
  const mime = data.mime.split(';')[0].trim().toLowerCase()
  if (!Object.hasOwn(rule.types, mime) || data.size > rule.max)
    throw fail('Tipo ou tamanho de arquivo não permitido.')
  return {
    ...data,
    mime,
    rule,
    path: `${rule.folder}/${randomUUID()}.${rule.types[mime]}`,
  }
}
function signTicket(payload) {
  return jwt.sign(payload, ticketKey(), {
    algorithm: 'HS256',
    audience: 'musa-upload',
    expiresIn: '15m',
  })
}
function readTicket(token, userId) {
  let payload
  try {
    payload = jwt.verify(token, ticketKey(), {
      algorithms: ['HS256'],
      audience: 'musa-upload',
    })
  } catch {
    throw fail('Autorização de upload inválida ou expirada.', 403)
  }
  if (payload.sub !== userId || !Object.hasOwn(rules, payload.kind))
    throw fail('Arquivo de outra sessão.', 403)
  return payload
}
function matchesMetadata(data, ticket) {
  const size = Number(data?.size ?? data?.metadata?.size)
  const mime = String(data?.contentType ?? data?.metadata?.mimetype ?? '')
    .split(';')[0]
    .toLowerCase()
  return (
    size === ticket.size &&
    size <= rules[ticket.kind].max &&
    mime === ticket.mime
  )
}
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    if (e instanceof z.ZodError)
      return res.status(400).json({ error: 'Dados do upload inválidos.' })
    next(e)
  })
router.use(
  verifyJWT,
  sharedRateLimit('direct-upload', { windowMs: 15 * 60 * 1000, limit: 30 }),
)

// Database authorization is checked again at completion, including revoked admin access.
async function authorize(req, kind) {
  const u = await prisma.user.findUnique({
    where: { id: req.user.sub },
    select: { isAdmin: true },
  })
  if (!u || (kind === 'assistant-audio' && !u.isAdmin))
    throw fail('Acesso não autorizado.', 403)
}
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (
    process.env.DIRECT_UPLOADS_ENABLED !== 'true' ||
    !process.env.SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_KEY
  )
    return res
      .status(503)
      .json({ error: 'Envio direto ainda não configurado.' })
  next()
})
router.post(
  '/sign',
  wrap(async (req, res) => {
    const spec = uploadSpec(req.body)
    await authorize(req, spec.kind)
    const bucket = spec.rule.private
      ? process.env.SUPABASE_PRIVATE_BUCKET
      : process.env.SUPABASE_STORAGE_BUCKET
    if (!bucket) throw fail('Armazenamento não configurado.', 503)
    if (spec.rule.private) {
      const { data: info, error: bucketError } =
        await client().storage.getBucket(bucket)
      if (
        bucketError ||
        !info ||
        info.public ||
        Number(info.file_size_limit) > 8 * MB ||
        !info.file_size_limit
      )
        throw fail(
          'Configure um armazenamento privado com limite de 8 MB para os áudios.',
          503,
        )
    }
    const { data, error } = await client()
      .storage.from(bucket)
      .createSignedUploadUrl(spec.path)
    if (error || !data?.signedUrl)
      throw fail('Não foi possível autorizar o envio.', 502)
    const ticket = signTicket({
      sub: req.user.sub,
      bucket,
      path: spec.path,
      kind: spec.kind,
      mime: spec.mime,
      size: spec.size,
    })
    res.json({ uploadUrl: data.signedUrl, ticket })
  }),
)
router.post(
  '/complete',
  wrap(async (req, res) => {
    const { ticket: token } = z
      .object({ ticket: z.string().max(3000) })
      .strict()
      .parse(req.body)
    const ticket = readTicket(token, req.user.sub)
    await authorize(req, ticket.kind)
    const storage = client().storage.from(ticket.bucket)
    const { data, error } = await storage.info(ticket.path)
    if (error) throw fail('Arquivo ainda não recebido. Tente novamente.', 409)
    if (!matchesMetadata(data, ticket)) {
      await storage.remove([ticket.path])
      throw fail('O arquivo recebido difere do arquivo autorizado.')
    }
    if (ticket.kind === 'assistant-audio') {
      try {
        const { data: blob, error: downloadError } = await storage.download(
          ticket.path,
        )
        if (downloadError || !blob || blob.size !== ticket.size)
          throw fail('Não foi possível ler o áudio.', 502)
        const text = await require('../platform/assistant').transcribe(
          Buffer.from(await blob.arrayBuffer()),
          ticket.mime,
        )
        return res.json({ text })
      } finally {
        await storage.remove([ticket.path])
      }
    }
    res.json({ url: storage.getPublicUrl(ticket.path).data.publicUrl })
  }),
)
module.exports = { router, uploadSpec, signTicket, readTicket, matchesMetadata }
