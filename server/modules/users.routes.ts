import { Router } from 'express'
import type { Deps } from '../core/deps.js'
import { badRequest, forbidden } from '../core/errors.js'
import { hasPermission, requireUser } from '../core/guards.js'
import type { Role, UserRecord } from '../core/types.js'
import { PERMISSIONS } from '../core/types.js'
import { flag, image, oneOf, strings, text, validate } from '../core/validation.js'
import { toPublic } from './users.js'

const permissionList = PERMISSIONS as unknown as string[]

const createSchema = {
  username: text('Username', { min: 3, max: 24 }),
  password: text('Katasandi', { min: 6, max: 72 }),
  role: oneOf('Peran', ['user', 'admin']),
  phone: text('Nomor telepon', { max: 20, required: false }),
  permissions: strings('Hak akses', permissionList),
}

const updateSchema = {
  username: text('Username', { min: 3, max: 24 }),
  password: text('Katasandi', { min: 6, max: 72 }),
  phone: text('Nomor telepon', { max: 20, required: false }),
  avatar: image('Foto'),
  disabled: flag('Status'),
  permissions: strings('Hak akses', permissionList),
}

/** Admin hanya boleh mengelola user biasa; superadmin mengelola admin. */
function assertCanManage(actor: UserRecord, targetRole: Role): void {
  if (targetRole === 'superadmin') throw forbidden('Akun superadmin hanya dapat diubah dari profil sendiri.')
  if (targetRole === 'admin' && actor.role !== 'superadmin') throw forbidden('Hanya superadmin yang dapat mengelola admin.')
  if (targetRole === 'user' && !hasPermission(actor, 'pengguna')) throw forbidden()
}

export function userRoutes(deps: Deps): Router {
  const router = Router()
  const { users, guards } = deps

  router.get('/users', guards.authenticated(), async function (req, res) {
    const role = String(req.query.role || 'user') as Role
    if (role !== 'user' && role !== 'admin') throw badRequest('Peran tidak valid.')
    assertCanManage(requireUser(req), role)
    const list = await users.list(role)
    res.json({ data: list.map(toPublic) })
  })

  router.post('/users', guards.authenticated(), async function (req, res) {
    const input = validate(req.body, createSchema)
    assertCanManage(requireUser(req), input.role as Role)
    const created = await users.create({
      username: input.username,
      password: input.password,
      role: input.role as Role,
      phone: input.phone,
      permissions: input.permissions || (input.role === 'admin' ? permissionList : []),
    })
    res.status(201).json({ data: toPublic(created) })
  })

  router.patch('/users/:id', guards.authenticated(), async function (req, res) {
    const actor = requireUser(req)
    const target = await users.mustFind(String(req.params.id))
    assertCanManage(actor, target.role)
    const input = validate(req.body, updateSchema, true)

    if (input.username !== undefined) await users.rename(target, input.username)
    if (input.password !== undefined) {
      await users.setPassword(target, input.password)
      await users.revokeSessions(target.id)
    }
    if (input.phone !== undefined) target.phone = input.phone
    if (input.avatar !== undefined) target.avatar = input.avatar
    if (input.disabled !== undefined) {
      if (target.id === actor.id) throw badRequest('Anda tidak dapat menonaktifkan akun sendiri.')
      target.disabled = input.disabled
      if (target.disabled) await users.revokeSessions(target.id)
    }
    if (input.permissions !== undefined) {
      if (actor.role !== 'superadmin') throw forbidden('Hanya superadmin yang dapat mengatur hak akses.')
      if (target.role === 'admin') target.permissions = users.cleanPermissions(input.permissions)
    }

    await users.save(target)
    res.json({ data: toPublic(target) })
  })

  router.delete('/users/:id', guards.authenticated(), async function (req, res) {
    const actor = requireUser(req)
    const target = await users.mustFind(String(req.params.id))
    if (target.id === actor.id) throw badRequest('Anda tidak dapat menghapus akun sendiri.')
    assertCanManage(actor, target.role)
    await users.remove(target)
    res.json({ ok: true })
  })

  return router
}
