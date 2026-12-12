import { Router } from 'express'
import type { Pool } from 'pg'
import { callAiService } from './assistant.js'
import type { Deps } from '../core/deps.js'
import { badRequest, conflict, notFound } from '../core/errors.js'
import { requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import type { UserRecord } from '../core/types.js'
import { text, validate } from '../core/validation.js'
import { toIsoString, withTransaction } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'

export type TicketStatus = 'menunggu' | 'dipanggil' | 'dilewati' | 'selesai' | 'dibatalkan'

export interface QueueSession {
  id: string
  status: 'buka' | 'tutup'
  openedAt: string
  closedAt: string
  openedBy: string
}

export interface Ticket {
  id: string
  sessionId: string
  number: number
  userId: string | null
  name: string
  phone: string
  walkIn: boolean
  status: TicketStatus
  createdAt: string
  calledAt: string
  finishedAt: string
  position: number
  estimateMinutes: number
  estimateSource?: 'model' | 'formula'
}

const DEFAULT_SERVICE_MINUTES = 4

interface SessionRow {
  id: string
  status: 'buka' | 'tutup'
  is_active: boolean
  opened_by: string
  opened_at: Date | string
  closed_at: Date | string | null
}

interface TicketRow {
  id: string
  session_id: string
  number: number | string
  user_id: string | null
  name: string
  phone: string
  walk_in: boolean
  status: TicketStatus
  created_at: Date | string
  called_at: Date | string | null
  finished_at: Date | string | null
}

function mapSession(row: SessionRow): QueueSession {
  return {
    id: row.id,
    status: row.status,
    openedAt: toIsoString(row.opened_at),
    closedAt: toIsoString(row.closed_at),
    openedBy: row.opened_by,
  }
}

function mapRawTicket(row: TicketRow): Omit<Ticket, 'position' | 'estimateMinutes'> {
  return {
    id: row.id,
    sessionId: row.session_id,
    number: Number(row.number),
    userId: row.user_id,
    name: row.name,
    phone: row.phone || '',
    walkIn: Boolean(row.walk_in),
    status: row.status,
    createdAt: toIsoString(row.created_at),
    calledAt: toIsoString(row.called_at),
    finishedAt: toIsoString(row.finished_at),
  }
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === '23505')
}

export class QueueService {
  constructor(private pool: Pool) {}

  async activeSession(db: Queryable = this.pool): Promise<QueueSession | undefined> {
    const result = await db.query<SessionRow>('SELECT * FROM queue_sessions WHERE is_active = TRUE LIMIT 1')
    return result.rows[0] ? mapSession(result.rows[0]) : undefined
  }

  async openSession(by: string): Promise<QueueSession> {
    return withTransaction(this.pool, async (client) => {
      const existingRes = await client.query<SessionRow>(
        'SELECT * FROM queue_sessions WHERE is_active = TRUE FOR UPDATE',
      )
      const existing = existingRes.rows[0]
      if (existing) {
        if (existing.status === 'buka') throw conflict('Sesi antrean sudah dibuka.')
        await client.query('UPDATE queue_sessions SET is_active = FALSE WHERE id = $1', [existing.id])
      }

      const inserted = await client.query<SessionRow>(
        `INSERT INTO queue_sessions (id, status, is_active, opened_by, opened_at)
         VALUES ($1, 'buka', TRUE, $2, NOW())
         RETURNING *`,
        [newId(), by],
      )
      return mapSession(inserted.rows[0])
    })
  }

  async closeSession(): Promise<QueueSession> {
    const result = await this.pool.query<SessionRow>(
      `UPDATE queue_sessions
       SET status = 'tutup', closed_at = NOW()
       WHERE is_active = TRUE AND status = 'buka'
       RETURNING *`,
    )
    if (!result.rows[0]) throw badRequest('Tidak ada sesi antrean yang sedang dibuka.')
    return mapSession(result.rows[0])
  }

  async resetSession(): Promise<void> {
    await this.pool.query('DELETE FROM queue_sessions WHERE is_active = TRUE')
  }

  private async rawTickets(sessionId: string, db: Queryable = this.pool) {
    const result = await db.query<TicketRow>(
      'SELECT * FROM queue_tickets WHERE session_id = $1 ORDER BY number ASC',
      [sessionId],
    )
    return result.rows.map(mapRawTicket)
  }

  computeAverageMinutes(tickets: Omit<Ticket, 'position' | 'estimateMinutes'>[]): number {
    const done = tickets.filter((t) => t.status === 'selesai' && t.calledAt && t.finishedAt)
    if (done.length === 0) return DEFAULT_SERVICE_MINUTES
    const recent = done.slice(-20)
    let total = 0
    for (const ticket of recent) {
      total += (new Date(ticket.finishedAt).getTime() - new Date(ticket.calledAt).getTime()) / 60000
    }
    return Math.max(1, Math.round((total / recent.length) * 10) / 10)
  }

  describe(
    ticket: Omit<Ticket, 'position' | 'estimateMinutes'>,
    all: Omit<Ticket, 'position' | 'estimateMinutes'>[],
    average: number,
  ): Ticket {
    const ahead = all.filter(
      (other) => other.number < ticket.number && (other.status === 'menunggu' || other.status === 'dipanggil'),
    ).length
    const waiting = ticket.status === 'menunggu'
    return {
      ...ticket,
      position: waiting ? ahead + 1 : 0,
      estimateMinutes: waiting ? Math.round(ahead * average) : 0,
    }
  }

  async boardData() {
    const session = await this.activeSession()
    if (!session) return { session: null, tickets: [] as Ticket[], averageMinutes: DEFAULT_SERVICE_MINUTES }
    const all = await this.rawTickets(session.id)
    const average = this.computeAverageMinutes(all)
    const tickets = all.map((t) => this.describe(t, all, average))
    return { session, tickets, averageMinutes: average }
  }

  async snapshotFor(user: UserRecord, aiUrl = '', aiToken = '') {
    const session = await this.activeSession()
    if (!session) {
      return {
        session: null,
        mine: null,
        waiting: 0,
        nowServing: 0,
        averageMinutes: DEFAULT_SERVICE_MINUTES,
      }
    }

    const all = await this.rawTickets(session.id)
    const average = this.computeAverageMinutes(all)
    const called = all.filter((t) => t.status === 'dipanggil')
    const lastCalled = called.length ? called[called.length - 1].number : 0
    const mineList = all.filter((t) => t.userId === user.id)
    const mine = mineList.length ? this.describe(mineList[mineList.length - 1], all, average) : null
    if (mine?.status === 'menunggu') {
      mine.estimateSource = 'formula'
      if (aiUrl && aiToken) {
        try {
          const prediction = await callAiService<{ estimate_minutes: number }>(aiUrl, aiToken, '/api/v1/queue/estimate', {
            waiting_ahead: all.filter((t) => t.number < mine.number && t.status === 'menunggu').length,
            called_ahead: called.filter((t) => t.number < mine.number).length,
            recent_service_minutes: average,
            minutes_since_open: Math.max(0, (Date.now() - Date.parse(session.openedAt)) / 60_000),
          }, 800)
          if (Number.isSafeInteger(prediction.estimate_minutes) && prediction.estimate_minutes >= 0) {
            mine.estimateMinutes = prediction.estimate_minutes
            mine.estimateSource = 'model'
          }
        } catch {
          // Keep the local estimate when the independent AI service is unavailable.
        }
      }
    }
    const waiting = all.filter((t) => t.status === 'menunggu').length

    return {
      session,
      mine,
      waiting,
      nowServing: lastCalled,
      averageMinutes: average,
    }
  }

  async issue(owner: { userId: string | null; name: string; phone: string; walkIn: boolean }): Promise<Ticket> {
    return withTransaction(this.pool, async (client) => {
      const sessionRes = await client.query<SessionRow>(
        'SELECT * FROM queue_sessions WHERE is_active = TRUE FOR UPDATE',
      )
      const sessionRow = sessionRes.rows[0]
      if (!sessionRow) throw badRequest('Sesi antrean belum dibuka.')
      if (sessionRow.status !== 'buka') throw badRequest('Sesi antrean belum dibuka atau sudah ditutup.')

      const numRes = await client.query<{ next_num: number | string }>(
        'SELECT COALESCE(MAX(number), 0) + 1 AS next_num FROM queue_tickets WHERE session_id = $1',
        [sessionRow.id],
      )
      const nextNum = Number(numRes.rows[0].next_num)

      let created: Omit<Ticket, 'position' | 'estimateMinutes'>
      try {
        const inserted = await client.query<TicketRow>(
          `INSERT INTO queue_tickets (id, session_id, number, user_id, name, phone, walk_in, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'menunggu', NOW())
           RETURNING *`,
          [newId(), sessionRow.id, nextNum, owner.userId, owner.name, owner.phone || '', owner.walkIn],
        )
        created = mapRawTicket(inserted.rows[0])
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict('Anda sudah memiliki nomor antrean aktif.')
        }
        throw error
      }

      const all = await this.rawTickets(sessionRow.id, client)
      const average = this.computeAverageMinutes(all)
      return this.describe(created, all, average)
    })
  }

  async cancelMine(user: UserRecord): Promise<Ticket> {
    return withTransaction(this.pool, async (client) => {
      const sessionRes = await client.query<SessionRow>('SELECT * FROM queue_sessions WHERE is_active = TRUE')
      if (!sessionRes.rows[0]) throw badRequest('Tidak ada nomor antrean yang dapat dibatalkan.')

      const ticketRes = await client.query<TicketRow>(
        `SELECT * FROM queue_tickets
         WHERE session_id = $1 AND user_id = $2
         ORDER BY number DESC
         LIMIT 1
         FOR UPDATE`,
        [sessionRes.rows[0].id, user.id],
      )
      const row = ticketRes.rows[0]
      if (!row || row.status !== 'menunggu') {
        throw badRequest('Tidak ada nomor antrean yang dapat dibatalkan.')
      }

      const updated = await client.query<TicketRow>(
        `UPDATE queue_tickets
         SET status = 'dibatalkan', finished_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [row.id],
      )
      const all = await this.rawTickets(sessionRes.rows[0].id, client)
      const average = this.computeAverageMinutes(all)
      return this.describe(mapRawTicket(updated.rows[0]), all, average)
    })
  }

  async act(id: string, action: string): Promise<{ ticket: Ticket; notifyUserId: string | null }> {
    return withTransaction(this.pool, async (client) => {
      const found = await client.query<TicketRow>(
        `SELECT t.*
         FROM queue_tickets t
         JOIN queue_sessions s ON s.id = t.session_id
         WHERE t.id = $1 AND s.is_active = TRUE
         FOR UPDATE OF t`,
        [id],
      )
      const row = found.rows[0]
      if (!row) throw notFound('Tiket tidak ditemukan pada sesi aktif.')

      let nextStatus: TicketStatus = row.status
      let setCalledNow = false
      let setFinishedNow = false
      let notifyUserId: string | null = null

      if (action === 'call') {
        if (row.status !== 'menunggu' && row.status !== 'dilewati') {
          throw badRequest('Tiket ini tidak dapat dipanggil.')
        }
        nextStatus = 'dipanggil'
        setCalledNow = true
        notifyUserId = row.user_id
      } else if (action === 'skip') {
        if (row.status !== 'menunggu' && row.status !== 'dipanggil') {
          throw badRequest('Tiket ini tidak dapat dilewati.')
        }
        nextStatus = 'dilewati'
      } else if (action === 'done') {
        if (row.status !== 'dipanggil') {
          throw badRequest('Panggil pelanggan terlebih dahulu sebelum menyelesaikan.')
        }
        nextStatus = 'selesai'
        setFinishedNow = true
      } else if (action === 'cancel') {
        if (row.status === 'selesai' || row.status === 'dibatalkan') {
          throw badRequest('Tiket sudah selesai.')
        }
        nextStatus = 'dibatalkan'
        setFinishedNow = true
      } else {
        throw badRequest('Aksi tidak dikenal.')
      }

      const updated = await client.query<TicketRow>(
        `UPDATE queue_tickets
         SET status = $1,
             called_at = CASE WHEN $2::boolean THEN NOW() ELSE called_at END,
             finished_at = CASE WHEN $3::boolean THEN NOW() ELSE finished_at END
         WHERE id = $4
         RETURNING *`,
        [nextStatus, setCalledNow, setFinishedNow, row.id],
      )
      const all = await this.rawTickets(row.session_id, client)
      const average = this.computeAverageMinutes(all)
      return {
        ticket: this.describe(mapRawTicket(updated.rows[0]), all, average),
        notifyUserId,
      }
    })
  }

  async finishIfCalled(ticketId: string, db: Queryable = this.pool): Promise<void> {
    await db.query(
      `UPDATE queue_tickets t
       SET status = 'selesai', finished_at = NOW()
       FROM queue_sessions s
       WHERE t.session_id = s.id
         AND s.is_active = TRUE
         AND t.id = $1
         AND t.status = 'dipanggil'`,
      [ticketId],
    )
  }
}

const walkInSchema = {
  name: text('Nama pelanggan', { min: 2, max: 60 }),
  phone: text('Nomor telepon', { max: 20, required: false }),
}

export function queueRoutes(deps: Deps, queue: QueueService, aiUrl: string, aiToken: string): Router {
  const router = Router()
  const { guards, notifier } = deps
  const manage = guards.permission('antrean')

  router.get('/queue/state', guards.authenticated(), async function (req, res) {
    res.json({ data: await queue.snapshotFor(requireUser(req), aiUrl, aiToken) })
  })

  router.post('/queue/tickets', guards.authenticated(), async function (req, res) {
    const user = requireUser(req)
    const ticket = await queue.issue({
      userId: user.id,
      name: user.username,
      phone: user.phone,
      walkIn: false,
    })
    res.status(201).json({ data: ticket })
  })

  router.post('/queue/tickets/mine/cancel', guards.authenticated(), async function (req, res) {
    const ticket = await queue.cancelMine(requireUser(req))
    res.json({ data: ticket })
  })

  router.post('/queue/sessions/open', guards.authenticated(), manage, async function (req, res) {
    const session = await queue.openSession(requireUser(req).username)
    await notifier.send({
      userId: null,
      kind: 'antrean',
      title: 'Antrean dibuka',
      message: 'Sesi antrean telah dibuka. Ambil nomor Anda sekarang.',
    })
    res.status(201).json({ data: session })
  })

  router.post('/queue/sessions/close', guards.authenticated(), manage, async function (_req, res) {
    res.json({ data: await queue.closeSession() })
  })

  router.delete('/queue/sessions/active', guards.authenticated(), manage, async function (_req, res) {
    await queue.resetSession()
    res.json({ ok: true })
  })

  router.get('/queue/tickets', guards.authenticated(), manage, async function (_req, res) {
    res.json({ data: await queue.boardData() })
  })

  router.post('/queue/walkin', guards.authenticated(), manage, async function (req, res) {
    const input = validate(req.body, walkInSchema)
    const ticket = await queue.issue({
      userId: null,
      name: input.name,
      phone: input.phone || '',
      walkIn: true,
    })
    res.status(201).json({ data: ticket })
  })

  router.post('/queue/tickets/:id/:action', guards.authenticated(), manage, async function (req, res) {
    const result = await queue.act(String(req.params.id), String(req.params.action))
    if (result.notifyUserId) {
      await notifier.send({
        userId: result.notifyUserId,
        kind: 'antrean',
        title: 'Nomor Anda dipanggil',
        message: 'Nomor antrean ' + result.ticket.number + ' dipanggil. Silakan menuju petugas di dermaga.',
      })
    }
    res.json({ data: result.ticket })
  })

  return router
}
