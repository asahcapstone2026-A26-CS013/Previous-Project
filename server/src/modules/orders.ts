import { Router } from 'express'
import type { Request } from 'express'
import type { Pool } from 'pg'
import type { Deps } from '../core/deps.js'
import { badRequest, forbidden, notFound } from '../core/errors.js'
import { hasPermission, requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import { image, number, oneOf, text, validate } from '../core/validation.js'
import { toIsoString, withTransaction } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'
import type { CatalogService } from './catalog.js'
import type { SalesService } from './sales.js'

export type OrderStatus = 'menunggu' | 'dikonfirmasi' | 'ditolak' | 'dibatalkan' | 'selesai'

export interface OrderItem {
  fishId: string
  name: string
  kg: number
  price: number
  subtotal: number
}

export interface Order {
  id: string
  code: string
  userId: string
  customerName: string
  phone: string
  items: OrderItem[]
  subtotal: number
  shippingFee: number
  total: number
  payment: 'cod' | 'transfer'
  bank: string
  delivery: 'dermaga' | 'antar'
  address: string
  note: string
  status: OrderStatus
  paid: boolean
  hasProof: boolean
  reason: string
  createdAt: string
  updatedAt: string
}

interface OrderRow {
  id: string
  code: string
  user_id: string
  customer_name: string
  phone: string
  subtotal: number | string
  shipping_fee: number | string
  total: number | string
  payment: 'cod' | 'transfer'
  bank: string
  delivery: 'dermaga' | 'antar'
  address: string
  note: string
  status: OrderStatus
  paid: boolean
  has_proof: boolean
  reason: string
  created_at: Date | string
  updated_at: Date | string
}

interface OrderItemRow {
  order_id: string
  fish_id: string
  name: string
  kg: number | string
  price: number | string
  subtotal: number | string
}

const orderSchema = {
  payment: oneOf('Metode pembayaran', ['cod', 'transfer']),
  bank: text('Bank tujuan', { max: 30, required: false }),
  delivery: oneOf('Metode pengambilan', ['dermaga', 'antar']),
  address: text('Alamat pengantaran', { max: 250, required: false }),
  note: text('Catatan', { max: 200, required: false }),
}

function parseItem(raw: any): { fishId: string; kg: number } {
  const input = validate(raw, {
    fishId: text('Jenis ikan', { max: 40 }),
    kg: number('Berat (kg)', { min: 0.5, max: 10000 }),
  })
  return { fishId: input.fishId, kg: input.kg }
}

function mapOrder(row: OrderRow, items: OrderItem[]): Order {
  return {
    id: row.id,
    code: row.code,
    userId: row.user_id,
    customerName: row.customer_name,
    phone: row.phone || '',
    items,
    subtotal: Number(row.subtotal),
    shippingFee: Number(row.shipping_fee),
    total: Number(row.total),
    payment: row.payment,
    bank: row.bank || '',
    delivery: row.delivery,
    address: row.address || '',
    note: row.note || '',
    status: row.status,
    paid: Boolean(row.paid),
    hasProof: Boolean(row.has_proof),
    reason: row.reason || '',
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  }
}

export class OrderService {
  constructor(
    private pool: Pool,
    private catalog: CatalogService,
    private sales: SalesService,
    private deps: Deps,
  ) {}

  private async hydrateOrders(rows: OrderRow[], db: Queryable = this.pool): Promise<Order[]> {
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const itemsRes = await db.query<OrderItemRow>(
      `SELECT order_id, fish_id, name, kg, price, subtotal
       FROM order_items
       WHERE order_id = ANY($1::varchar[])
       ORDER BY sort_order ASC, id ASC`,
      [ids],
    )
    const grouped = new Map<string, OrderItem[]>()
    for (const row of itemsRes.rows) {
      const list = grouped.get(row.order_id) || []
      list.push({
        fishId: row.fish_id,
        name: row.name,
        kg: Number(row.kg),
        price: Number(row.price),
        subtotal: Number(row.subtotal),
      })
      grouped.set(row.order_id, list)
    }
    return rows.map((row) => mapOrder(row, grouped.get(row.id) || []))
  }

  async find(id: string, db: Queryable = this.pool): Promise<Order> {
    const result = await db.query<OrderRow>('SELECT * FROM orders WHERE id = $1', [id])
    if (!result.rows[0]) throw notFound('Pesanan tidak ditemukan.')
    return (await this.hydrateOrders(result.rows, db))[0]
  }

  async list(userId?: string): Promise<Order[]> {
    const result = userId
      ? await this.pool.query<OrderRow>('SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC', [userId])
      : await this.pool.query<OrderRow>('SELECT * FROM orders ORDER BY created_at DESC')
    return this.hydrateOrders(result.rows)
  }

  private async restoreStock(order: Order, client: Queryable): Promise<void> {
    const deltas: Record<string, number> = {}
    for (const item of order.items) {
      deltas[item.fishId] = (deltas[item.fishId] || 0) + item.kg
    }
    if (Object.keys(deltas).length > 0) {
      await this.catalog.adjustStock(deltas, { client, ignoreMissing: true })
    }
  }

  async place(user: { id: string; username: string; phone: string }, body: any): Promise<Order> {
    const input = validate(body, orderSchema)
    const rawItems: any[] = Array.isArray(body && body.items) ? body.items : []
    if (rawItems.length === 0) throw badRequest('Pilih minimal satu jenis ikan.')
    if (input.delivery === 'antar' && !input.address) throw badRequest('Alamat pengantaran wajib diisi.')
    if (input.payment === 'transfer' && !input.bank) throw badRequest('Pilih bank tujuan transfer.')

    const merged: Record<string, number> = {}
    for (const raw of rawItems) {
      const item = parseItem(raw)
      merged[item.fishId] = Math.round(((merged[item.fishId] || 0) + item.kg) * 100) / 100
    }

    return withTransaction(this.pool, async (client) => {
      const fishIds = Object.keys(merged).sort()
      const items: OrderItem[] = []

      for (const fishId of fishIds) {
        const fish = await this.catalog.findFish(fishId, client)
        if (!fish.active) throw badRequest(fish.name + ' sedang tidak tersedia.')
        if (merged[fishId] > fish.stock) {
          throw badRequest(
            'Pesanan ' + fish.name + ' ' + merged[fishId] + ' kg melebihi stok tersisa ' + fish.stock + ' kg.',
          )
        }
        items.push({
          fishId,
          name: fish.name,
          kg: merged[fishId],
          price: fish.price,
          subtotal: Math.round(fish.price * merged[fishId]),
        })
      }

      const deltas: Record<string, number> = {}
      for (const item of items) deltas[item.fishId] = -item.kg
      await this.catalog.adjustStock(deltas, { client })

      const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0)
      const nowIso = new Date().toISOString()
      const id = newId()
      const code =
        'PO-' + nowIso.slice(2, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()

      const inserted = await client.query<OrderRow>(
        `INSERT INTO orders (
           id, code, user_id, user_ref, customer_name, phone,
           subtotal, shipping_fee, total, payment, bank, delivery, address, note,
           status, paid, has_proof, reason, created_at, updated_at
         )
         VALUES (
           $1, $2, $3, $3, $4, $5,
           $6, 0, $6, $7, $8, $9, $10, $11,
           'menunggu', FALSE, FALSE, '', NOW(), NOW()
         )
         RETURNING *`,
        [
          id,
          code,
          user.id,
          user.username,
          user.phone || '',
          subtotal,
          input.payment,
          input.payment === 'transfer' ? input.bank : '',
          input.delivery,
          input.delivery === 'antar' ? input.address : '',
          input.note || '',
        ],
      )

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        await client.query(
          `INSERT INTO order_items (order_id, sort_order, fish_id, fish_ref, name, kg, price, subtotal)
           VALUES ($1, $2, $3, $3, $4, $5, $6, $7)`,
          [id, i, item.fishId, item.name, item.kg, item.price, item.subtotal],
        )
      }

      return mapOrder(inserted.rows[0], items)
    })
  }

  async confirm(id: string, shippingFee: number): Promise<Order> {
    const order = await withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      if (current.status !== 'menunggu') {
        throw badRequest('Hanya pesanan yang menunggu yang dapat dikonfirmasi.')
      }
      const fee = current.delivery === 'antar' ? shippingFee : 0
      const total = current.subtotal + fee

      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET status = 'dikonfirmasi', shipping_fee = $1, total = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [fee, total, id],
      )
      await this.deps.notifier.send(
        {
          userId: current.userId,
          kind: 'pesanan',
          title: 'Pembaruan pesanan',
          message: 'Pesanan ' + current.code + ' dikonfirmasi. Total pembayaran Rp ' + total.toLocaleString('id-ID') + '.',
        },
        client,
      )
      return mapOrder(updated.rows[0], current.items)
    })
    return order
  }

  async reject(id: string, reason: string): Promise<Order> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      if (current.status !== 'menunggu' && current.status !== 'dikonfirmasi') {
        throw badRequest('Pesanan ini tidak dapat ditolak.')
      }
      await this.restoreStock(current, client)

      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET status = 'ditolak', reason = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [reason, id],
      )
      await this.deps.notifier.send(
        {
          userId: current.userId,
          kind: 'pesanan',
          title: 'Pembaruan pesanan',
          message: 'Pesanan ' + current.code + ' ditolak. Alasan: ' + reason,
        },
        client,
      )
      return mapOrder(updated.rows[0], current.items)
    })
  }

  async cancel(id: string, actorUserId: string): Promise<Order> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      if (current.userId !== actorUserId) throw forbidden()
      if (current.status !== 'menunggu') {
        throw badRequest('Pesanan yang sudah diproses tidak dapat dibatalkan.')
      }
      await this.restoreStock(current, client)

      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET status = 'dibatalkan', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id],
      )
      return mapOrder(updated.rows[0], current.items)
    })
  }

  async complete(id: string, staffName: string): Promise<Order> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      if (current.status !== 'dikonfirmasi') {
        throw badRequest('Konfirmasi pesanan terlebih dahulu.')
      }

      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET status = 'selesai', paid = TRUE, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id],
      )
      const completed = mapOrder(updated.rows[0], current.items)
      await this.sales.recordFromOrder(completed, staffName, client)
      await this.deps.notifier.send(
        {
          userId: completed.userId,
          kind: 'pesanan',
          title: 'Pembaruan pesanan',
          message: 'Pesanan ' + completed.code + ' selesai. Terima kasih telah berbelanja.',
        },
        client,
      )
      return completed
    })
  }

  async togglePaid(id: string): Promise<Order> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET paid = NOT paid, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id],
      )
      return mapOrder(updated.rows[0], current.items)
    })
  }

  async getProof(orderId: string): Promise<string> {
    const result = await this.pool.query<{ image: string }>(
      'SELECT image FROM order_proofs WHERE order_id = $1',
      [orderId],
    )
    return result.rows[0]?.image || ''
  }

  async uploadProof(id: string, actorUserId: string, rawBody: any): Promise<Order> {
    const input = validate(rawBody, { image: image('Bukti transfer') })
    if (!input.image) throw badRequest('Bukti transfer wajib diunggah.')

    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Pesanan tidak ditemukan.')
      const current = (await this.hydrateOrders(locked.rows, client))[0]

      if (current.userId !== actorUserId) throw forbidden()
      if (current.payment !== 'transfer') throw badRequest('Pesanan ini tidak memakai transfer.')
      if (current.status === 'ditolak' || current.status === 'dibatalkan') {
        throw badRequest('Pesanan ini sudah tidak aktif.')
      }

      await client.query(
        `INSERT INTO order_proofs (order_id, image, uploaded_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (order_id) DO UPDATE SET image = EXCLUDED.image, uploaded_at = NOW()`,
        [id, input.image],
      )
      const updated = await client.query<OrderRow>(
        `UPDATE orders
         SET has_proof = TRUE, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id],
      )
      return mapOrder(updated.rows[0], current.items)
    })
  }
}

export function orderRoutes(deps: Deps, orders: OrderService): Router {
  const router = Router()
  const { guards } = deps
  const manage = guards.permission('pesanan')

  async function loadAccessible(req: Request): Promise<Order> {
    const order = await orders.find(String(req.params.id))
    const user = requireUser(req)
    if (order.userId !== user.id && !hasPermission(user, 'pesanan')) throw forbidden()
    return order
  }

  router.post('/orders', guards.authenticated(), async function (req, res) {
    const order = await orders.place(requireUser(req), req.body)
    res.status(201).json({ data: order })
  })

  router.get('/orders', guards.authenticated(), async function (req, res) {
    const user = requireUser(req)
    const scope = req.query.scope ? String(req.query.scope) : undefined
    const mine = scope === 'mine' || !hasPermission(user, 'pesanan')
    res.json({ data: await orders.list(mine ? user.id : undefined) })
  })

  router.get('/orders/:id', guards.authenticated(), async function (req, res) {
    res.json({ data: await loadAccessible(req) })
  })

  router.get('/orders/:id/proof', guards.authenticated(), async function (req, res) {
    const order = await loadAccessible(req)
    res.json({ data: await orders.getProof(order.id) })
  })

  router.post('/orders/:id/proof', guards.authenticated(), async function (req, res) {
    const updated = await orders.uploadProof(String(req.params.id), requireUser(req).id, req.body)
    res.json({ data: updated })
  })

  router.post('/orders/:id/cancel', guards.authenticated(), async function (req, res) {
    const cancelled = await orders.cancel(String(req.params.id), requireUser(req).id)
    res.json({ data: cancelled })
  })

  router.post('/orders/:id/confirm', guards.authenticated(), manage, async function (req, res) {
    const input = validate(req.body || {}, {
      shippingFee: number('Ongkos kirim', { min: 0, max: 10000000, integer: true, required: false }),
    })
    res.json({ data: await orders.confirm(String(req.params.id), input.shippingFee || 0) })
  })

  router.post('/orders/:id/reject', guards.authenticated(), manage, async function (req, res) {
    const input = validate(req.body || {}, {
      reason: text('Alasan penolakan', { min: 3, max: 200 }),
    })
    res.json({ data: await orders.reject(String(req.params.id), input.reason) })
  })

  router.post('/orders/:id/complete', guards.authenticated(), manage, async function (req, res) {
    res.json({ data: await orders.complete(String(req.params.id), requireUser(req).username) })
  })

  router.post('/orders/:id/paid', guards.authenticated(), manage, async function (req, res) {
    res.json({ data: await orders.togglePaid(String(req.params.id)) })
  })

  return router
}
