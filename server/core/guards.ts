import type { Request, RequestHandler } from 'express'
import type { UserRecord } from './types.js'
import { forbidden, unauthorized } from './errors.js'
import type { UserService } from '../modules/users.js'

export function hasPermission(user: UserRecord, permission: string): boolean {
  if (user.role === 'superadmin') return true
  return user.role === 'admin' && user.permissions.indexOf(permission) >= 0
}

export function isStaff(user: UserRecord): boolean {
  return user.role === 'admin' || user.role === 'superadmin'
}

export function extractSessionToken(req: Request): string {
  const sessionHeader = req.header('X-Session')?.trim()
  if (sessionHeader) return sessionHeader

  const authHeader = req.header('Authorization')?.trim()
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim()
  }
  return ''
}

export function requireUser(req: Request): UserRecord {
  if (!req.user) throw unauthorized()
  return req.user
}

export class Guards {
  constructor(private users: UserService) {}

  authenticated(): RequestHandler {
    const users = this.users
    return async function (req, _res, next) {
      const token = extractSessionToken(req)
      if (!token) throw unauthorized()
      req.user = await users.resolveSession(token)
      req.sessionToken = token
      next()
    }
  }

  permission(permission: string): RequestHandler {
    return function (req, _res, next) {
      const user = requireUser(req)
      if (!hasPermission(user, permission)) throw forbidden()
      next()
    }
  }

  superadmin(): RequestHandler {
    return function (req, _res, next) {
      const user = requireUser(req)
      if (user.role !== 'superadmin') {
        throw forbidden('Hanya superadmin yang dapat melakukan aksi ini.')
      }
      next()
    }
  }
}
