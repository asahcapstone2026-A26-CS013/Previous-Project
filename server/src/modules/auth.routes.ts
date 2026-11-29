import { Router } from 'express'
import type { Deps } from '../core/deps.js'
import { badRequest, unauthorized } from '../core/errors.js'
import { requireUser } from '../core/guards.js'
import { verifyPassword } from '../core/security.js'
import { image, text, validate } from '../core/validation.js'
import { toPublic } from './users.js'

const registerSchema = {
  username: text('Username', { min: 3, max: 24 }),
  password: text('Katasandi', { min: 6, max: 72 }),
  phone: text('Nomor telepon', { max: 20, required: false }),
}

const loginSchema = {
  username: text('Username', { max: 24 }),
  password: text('Katasandi', { max: 72 }),
}

const profileSchema = {
  username: text('Username', { min: 3, max: 24 }),
  phone: text('Nomor telepon', { max: 20, required: false }),
  avatar: image('Foto'),
}

const passwordSchema = {
  currentPassword: text('Katasandi saat ini', { max: 72 }),
  newPassword: text('Katasandi baru', { min: 6, max: 72 }),
}

export function authRoutes(deps: Deps): Router {
  const router = Router()
  const { users, guards } = deps

  router.post('/auth/register', async function (req, res) {
    const input = validate(req.body, registerSchema)
    await users.create({
      username: input.username,
      password: input.password,
      role: 'user',
      phone: input.phone,
    })
    const session = await users.login(input.username, input.password)
    res.status(201).json({ token: session.token, user: toPublic(session.user) })
  })

  router.post('/auth/login', async function (req, res) {
    const input = validate(req.body, loginSchema)
    const session = await users.login(input.username, input.password)
    res.json({ token: session.token, user: toPublic(session.user) })
  })

  router.post('/auth/logout', guards.authenticated(), async function (req, res) {
    await users.logout(req.sessionToken || '')
    res.json({ ok: true })
  })

  router.get('/auth/me', guards.authenticated(), function (req, res) {
    res.json({ user: toPublic(requireUser(req)) })
  })

  router.patch('/auth/me', guards.authenticated(), async function (req, res) {
    const user = requireUser(req)
    const input = validate(req.body, profileSchema, true)

    if (input.username !== undefined) await users.rename(user, input.username)
    if (input.phone !== undefined) user.phone = input.phone
    if (input.avatar !== undefined) user.avatar = input.avatar

    await users.save(user)
    res.json({ user: toPublic(user) })
  })

  router.put('/auth/me/password', guards.authenticated(), async function (req, res) {
    const user = requireUser(req)
    const input = validate(req.body, passwordSchema)

    const valid = await verifyPassword(input.currentPassword, user.salt, user.hash)
    if (!valid) throw unauthorized('Katasandi saat ini salah.')
    if (input.currentPassword === input.newPassword) {
      throw badRequest('Katasandi baru harus berbeda dari yang lama.')
    }

    await users.setPassword(user, input.newPassword)
    await users.save(user)
    await users.revokeSessions(user.id, req.sessionToken)
    res.json({ ok: true })
  })

  return router
}
