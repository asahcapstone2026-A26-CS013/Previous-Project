import type { Pool } from 'pg'
import type { Queryable } from '../db/pool.js'
import type { Guards } from './guards.js'
import type { UserService } from '../modules/users.js'

export interface NotificationInput {
  userId: string | null
  kind: 'pengumuman' | 'pesanan' | 'antrean'
  title: string
  message: string
}

export interface NotificationSender {
  send(input: NotificationInput, db?: Queryable): Promise<any>
}

export interface Deps {
  pool: Pool
  users: UserService
  guards: Guards
  notifier: NotificationSender
}
