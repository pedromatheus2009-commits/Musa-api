const { z } = require('zod')
const newPassword = z.string().min(8, 'A senha deve ter no mínimo 8 caracteres')
  .refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'A senha deve ter no máximo 72 bytes (evite textos muito longos)')

const registerSchema = z.object({
  email: z.string().email('Email inválido'),
  password: newPassword,
  nome: z.string().min(2, 'Nome muito curto').max(100),
})

const loginSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
})

const forgotPasswordSchema = z.object({
  email: z.string().email('Email inválido'),
})

const resetPasswordSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, 'Link inválido ou expirado'),
  password: newPassword,
})

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe sua senha atual').max(1000),
  password: newPassword,
})

module.exports = { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, changePasswordSchema }
