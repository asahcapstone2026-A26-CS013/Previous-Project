import { Router } from 'express'
import type { Pool } from 'pg'
import type { Deps, NotificationInput, NotificationSender } from '../core/deps.js'
import { badRequest, notFound } from '../core/errors.js'
import { requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import { number, text, validate } from '../core/validation.js'
import { toIsoString } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'
import { callAiService, loadAssistantSettings } from './assistant.js'
import type { CatalogService } from './catalog.js'

export interface NotificationRecord {
  id: string
  userId: string | null
  kind: 'pengumuman' | 'pesanan' | 'antrean'
  title: string
  message: string
  createdAt: string
}

interface NotificationRow {
  id: string
  user_id: string | null
  kind: 'pengumuman' | 'pesanan' | 'antrean'
  title: string
  message: string
  created_at: Date | string
}

function mapNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    title: row.title,
    message: row.message,
    createdAt: toIsoString(row.created_at),
  }
}

export class Notifier implements NotificationSender {
  constructor(private pool: Pool) {}

  async send(input: NotificationInput, db: Queryable = this.pool): Promise<NotificationRecord> {
    const result = await db.query<NotificationRow>(
      `INSERT INTO notifications (id, user_id, kind, title, message, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING *`,
      [newId(), input.userId, input.kind, input.title, input.message],
    )
    return mapNotification(result.rows[0])
  }

  async listFor(userId: string): Promise<NotificationRecord[]> {
    const result = await this.pool.query<NotificationRow>(
      `SELECT * FROM notifications
       WHERE user_id IS NULL OR user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [userId],
    )
    return result.rows.map(mapNotification)
  }

  async announcements(): Promise<NotificationRecord[]> {
    const result = await this.pool.query<NotificationRow>(
      `SELECT * FROM notifications
       WHERE user_id IS NULL
       ORDER BY created_at DESC`,
    )
    return result.rows.map(mapNotification)
  }

  async findAnnouncement(id: string): Promise<NotificationRecord> {
    const result = await this.pool.query<NotificationRow>(
      'SELECT * FROM notifications WHERE id = $1 AND user_id IS NULL',
      [id],
    )
    if (!result.rows[0]) throw notFound('Pengumuman tidak ditemukan.')
    return mapNotification(result.rows[0])
  }

  async updateAnnouncement(id: string, input: { title?: string; message?: string }): Promise<NotificationRecord> {
    const current = await this.findAnnouncement(id)
    const nextTitle = input.title !== undefined ? input.title : current.title
    const nextMessage = input.message !== undefined ? input.message : current.message
    const result = await this.pool.query<NotificationRow>(
      `UPDATE notifications
       SET title = $1, message = $2
       WHERE id = $3 AND user_id IS NULL
       RETURNING *`,
      [nextTitle, nextMessage, id],
    )
    return mapNotification(result.rows[0])
  }

  async removeAnnouncement(id: string): Promise<void> {
    const result = await this.pool.query('DELETE FROM notifications WHERE id = $1 AND user_id IS NULL', [id])
    if (result.rowCount === 0) throw notFound('Pengumuman tidak ditemukan.')
  }
}

const announcementSchema = {
  title: text('Judul', { min: 3, max: 100 }),
  message: text('Isi pengumuman', { min: 3, max: 1000 }),
}

const draftSchema = {
  voyageName: text('Nama pelayaran', { min: 2, max: 80, required: false }),
  status: text('Status kapal', { min: 2, max: 20, required: false }),
  arrivalAt: text('Perkiraan tiba', { min: 4, max: 40, required: false }),
  estimatedTons: number('Estimasi tangkapan', { min: 0, max: 1000, required: false }),
  note: text('Catatan', { max: 300, required: false }),
}

export function notificationRoutes(
  deps: Deps,
  notifier: Notifier,
  catalog?: CatalogService,
  aiServiceUrl = 'http://localhost:8000',
  aiServiceToken = '',
): Router {
  const router = Router()
  const { users, guards } = deps

  router.get('/notifications', guards.authenticated(), async function (req, res) {
    const user = requireUser(req)
    const seen = user.notificationsSeenAt || ''
    const items = await notifier.listFor(user.id)
    const data = items.map((item) => ({
      ...item,
      read: Boolean(seen && item.createdAt <= seen),
    }))
    const unread = data.filter((item) => !item.read).length
    res.json({ data, unread })
  })

  router.post('/notifications/read', guards.authenticated(), async function (req, res) {
    await users.markNotificationsSeen(requireUser(req).id)
    res.json({ ok: true })
  })

  router.get('/announcements', guards.authenticated(), guards.permission('pengumuman'), async function (_req, res) {
    res.json({ data: await notifier.announcements() })
  })

  router.post('/announcements', guards.authenticated(), guards.permission('pengumuman'), async function (req, res) {
    const input = validate(req.body, announcementSchema)
    const record = await notifier.send({
      userId: null,
      kind: 'pengumuman',
      title: input.title,
      message: input.message,
    })
    res.status(201).json({ data: record })
  })

  router.post('/announcements/draft', guards.authenticated(), guards.permission('pengumuman'), async function (req, res) {
    const input = validate(req.body || {}, draftSchema, true)
    const activeVoyages = catalog ? await catalog.listVoyages(true) : []
    const fallback = activeVoyages[0]

    const voyageName = input.voyageName || fallback?.name
    const status = input.status || fallback?.status
    const arrivalAt = input.arrivalAt || fallback?.arrivalAt
    if (!voyageName || !status || !arrivalAt) {
      throw badRequest('Belum ada data pelayaran aktif untuk dibuatkan draf pengumuman.')
    }

    const settings = await loadAssistantSettings(deps.pool)
    const draft = await callAiService<{ title: string; message: string }>(
      aiServiceUrl,
      aiServiceToken,
      '/api/v1/announcements/draft',
      {
        voyage_name: voyageName,
        status,
        arrival_at: arrivalAt,
        estimated_tons: input.estimatedTons ?? fallback?.estimatedTons ?? 0,
        note: input.note ?? fallback?.note ?? '',
        settings: {
          provider: settings.model.startsWith('deepseek') ? 'deepseek' : 'gemini',
          model: settings.model,
          api_key: settings.apiKey,
        },
      },
    )
    res.json({ data: draft })
  })

  router.patch('/announcements/:id', guards.authenticated(), guards.permission('pengumuman'), async function (req, res) {
    const input = validate(req.body, announcementSchema, true)
    const updated = await notifier.updateAnnouncement(String(req.params.id), input)
    res.json({ data: updated })
  })

  router.delete('/announcements/:id', guards.authenticated(), guards.permission('pengumuman'), async function (req, res) {
    await notifier.removeAnnouncement(String(req.params.id))
    res.json({ ok: true })
  })

  return router
}
