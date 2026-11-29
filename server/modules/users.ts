import type { Pool } from 'pg'
import { toIsoString } from '../db/pool.js'
import type { PublicUser, Role, UserRecord } from '../core/types.js'
import { PERMISSIONS } from '../core/types.js'
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../core/errors.js'
import { hashPassword, newId, newToken, verifyPassword } from '../core/security.js'

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface UserRow {
  id: string
  username: string
  username_normalized: string
  role: Role
  permissions: string[] | null
  avatar: string
  phone: string
  password_salt: string
  password_hash: string
  disabled: boolean
  notifications_seen_at: Date | string | null
  created_at: Date | string
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    permissions: Array.isArray(row.permissions) ? row.permissions : [],
    avatar: row.avatar || '',
    phone: row.phone || '',
    salt: row.password_salt,
    hash: row.password_hash,
    disabled: Boolean(row.disabled),
    notificationsSeenAt: toIsoString(row.notifications_seen_at),
    createdAt: toIsoString(row.created_at),
  }
}

export function toPublic(user: UserRecord): PublicUser {
  const { salt: _salt, hash: _hash, notificationsSeenAt: _seen, ...rest } = user
  return rest
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase()
}

export function checkUsername(username: string): void {
  if (!/^[a-zA-Z0-9_.]{3,24}$/.test(username.trim())) {
    throw badRequest('Username 3-24 karakter, hanya huruf, angka, titik, dan garis bawah.')
  }
}

export function checkPassword(password: string): void {
  if (password.length < 6) throw badRequest('Katasandi minimal 6 karakter.')
  if (password.length > 72) throw badRequest('Katasandi maksimal 72 karakter.')
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === '23505')
}

export class UserService {
  constructor(private pool: Pool) {}

  async findById(id: string): Promise<UserRecord | undefined> {
    const result = await this.pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [id])
    return result.rows[0] ? mapUser(result.rows[0]) : undefined
  }

  async findByUsername(username: string): Promise<UserRecord | undefined> {
    const result = await this.pool.query<UserRow>(
      'SELECT * FROM users WHERE username_normalized = $1',
      [normalizeUsername(username)],
    )
    return result.rows[0] ? mapUser(result.rows[0]) : undefined
  }

  cleanPermissions(values?: string[]): string[] {
    const list = values || []
    return PERMISSIONS.filter(function (permission) {
      return list.indexOf(permission) >= 0
    })
  }

  async create(input: {
    username: string
    password: string
    role: Role
    permissions?: string[]
    phone?: string
    avatar?: string
  }): Promise<UserRecord> {
    const cleanUsername = input.username.trim()
    checkUsername(cleanUsername)
    checkPassword(input.password)

    const id = newId()
    const secret = await hashPassword(input.password)
    const permissions = input.role === 'admin' ? this.cleanPermissions(input.permissions) : []

    try {
      const result = await this.pool.query<UserRow>(
        `INSERT INTO users (id, username, username_normalized, role, permissions, avatar, phone, password_salt, password_hash, disabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE)
         RETURNING *`,
        [
          id,
          cleanUsername,
          normalizeUsername(cleanUsername),
          input.role,
          permissions,
          input.avatar || '',
          input.phone || '',
          secret.salt,
          secret.hash,
        ],
      )
      return mapUser(result.rows[0])
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('Username sudah dipakai.')
      throw error
    }
  }

  async rename(user: UserRecord, username: string): Promise<void> {
    const cleanUsername = username.trim()
    checkUsername(cleanUsername)

    if (normalizeUsername(user.username) === normalizeUsername(cleanUsername)) {
      user.username = cleanUsername
      return
    }

    try {
      await this.pool.query(
        'UPDATE users SET username = $1, username_normalized = $2 WHERE id = $3',
        [cleanUsername, normalizeUsername(cleanUsername), user.id],
      )
      user.username = cleanUsername
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('Username sudah dipakai.')
      throw error
    }
  }

  async setPassword(user: UserRecord, password: string): Promise<void> {
    checkPassword(password)
    const secret = await hashPassword(password)
    user.salt = secret.salt
    user.hash = secret.hash
  }

  async save(user: UserRecord): Promise<void> {
    try {
      await this.pool.query(
        `UPDATE users
         SET username = $1,
             username_normalized = $2,
             permissions = $3,
             avatar = $4,
             phone = $5,
             password_salt = $6,
             password_hash = $7,
             disabled = $8
         WHERE id = $9`,
        [
          user.username,
          normalizeUsername(user.username),
          user.permissions,
          user.avatar,
          user.phone,
          user.salt,
          user.hash,
          user.disabled,
          user.id,
        ],
      )
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('Username sudah dipakai.')
      throw error
    }
  }

  async remove(user: UserRecord): Promise<void> {
    await this.pool.query('DELETE FROM users WHERE id = $1', [user.id])
  }

  async list(role?: Role): Promise<UserRecord[]> {
    const result = role
      ? await this.pool.query<UserRow>('SELECT * FROM users WHERE role = $1 ORDER BY created_at ASC', [role])
      : await this.pool.query<UserRow>('SELECT * FROM users ORDER BY created_at ASC')
    return result.rows.map(mapUser)
  }

  async login(username: string, password: string): Promise<{ token: string; user: UserRecord }> {
    const user = await this.findByUsername(username)
    const valid = user ? await verifyPassword(password, user.salt, user.hash) : false
    if (!user || !valid) throw unauthorized('Username atau katasandi salah.')
    if (user.disabled) throw forbidden('Akun ini dinonaktifkan. Hubungi admin.')

    const token = newToken()
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS)

    await this.pool.query('DELETE FROM sessions WHERE user_id = $1 AND expires_at < NOW()', [user.id])
    await this.pool.query(
      'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
      [token, user.id, expiresAt],
    )
    return { token, user }
  }

  async logout(token: string): Promise<void> {
    if (!token) return
    await this.pool.query('DELETE FROM sessions WHERE token = $1', [token])
  }

  async revokeSessions(userId: string, keepToken?: string): Promise<void> {
    if (keepToken) {
      await this.pool.query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [userId, keepToken])
    } else {
      await this.pool.query('DELETE FROM sessions WHERE user_id = $1', [userId])
    }
  }

  async resolveSession(token: string): Promise<UserRecord> {
    const result = await this.pool.query<UserRow & { session_expires_at: Date | string }>(
      `SELECT u.*, s.expires_at AS session_expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1`,
      [token],
    )
    const row = result.rows[0]
    if (!row) throw unauthorized('Sesi berakhir. Silakan masuk kembali.')

    const expiresAt = new Date(row.session_expires_at).getTime()
    if (expiresAt < Date.now()) {
      await this.pool.query('DELETE FROM sessions WHERE token = $1', [token])
      throw unauthorized('Sesi berakhir. Silakan masuk kembali.')
    }

    const user = mapUser(row)
    if (user.disabled) throw unauthorized('Akun tidak aktif.')
    return user
  }

  async mustFind(id: string): Promise<UserRecord> {
    const user = await this.findById(id)
    if (!user) throw notFound('Pengguna tidak ditemukan.')
    return user
  }

  async markNotificationsSeen(userId: string): Promise<void> {
    await this.pool.query('UPDATE users SET notifications_seen_at = NOW() WHERE id = $1', [userId])
  }
}
