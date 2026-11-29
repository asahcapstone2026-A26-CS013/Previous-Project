import { Router } from 'express'
import type { Pool } from 'pg'
import type { Deps } from '../core/deps.js'
import { badRequest, notFound } from '../core/errors.js'
import { requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import { number, text, validate } from '../core/validation.js'
import { toIsoString, withTransaction } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'
import type { CatalogService } from './catalog.js'
import type { Order } from './orders.js'
import type { QueueService } from './queue.js'

export interface SaleItem {
  fishId: string
  name: string
  kg: number
  pricePerKg: number
  subtotal: number
}

export interface Sale {
  id: string
  date: string
  customerName: string
  phone: string
  address: string
  source: 'dermaga' | 'aplikasi'
  payment: string
  orderId: string
  items: SaleItem[]
  total: number
  stockManaged: boolean
  recordedBy: string
  createdAt: string
}

interface SaleRow {
  id: string
  sale_date: string
  customer_name: string
  phone: string
  address: string
  source: 'dermaga' | 'aplikasi'
  payment: string
  order_id: string | null
  total: number | string
  stock_managed: boolean
  recorded_by: string
  created_at: Date | string
}

interface SaleItemRow {
  sale_id: string
  fish_id: string
  name: string
  kg: number | string
  price_per_kg: number | string
  subtotal: number | string
}

const saleSchema = {
  customerName: text('Nama pelanggan', { min: 2, max: 60 }),
  phone: text('Telepon', { max: 20, required: false }),
  address: text('Alamat', { max: 200, required: false }),
  date: text('Tanggal', { min: 10, max: 10 }),
  payment: text('Pembayaran', { max: 20, required: false }),
  ticketId: text('Tiket', { max: 40, required: false }),
}

function mapSale(row: SaleRow, items: SaleItem[]): Sale {
  return {
    id: row.id,
    date: row.sale_date,
    customerName: row.customer_name,
    phone: row.phone || '',
    address: row.address || '',
    source: row.source,
    payment: row.payment || 'tunai',
    orderId: row.order_id || '',
    items,
    total: Number(row.total),
    stockManaged: Boolean(row.stock_managed),
    recordedBy: row.recorded_by,
    createdAt: toIsoString(row.created_at),
  }
}

export class SalesService {
  constructor(
    private pool: Pool,
    private catalog: CatalogService,
    private queue: QueueService,
  ) {}

  private async hydrateSales(rows: SaleRow[], db: Queryable = this.pool): Promise<Sale[]> {
    if (rows.length === 0) return []
    const ids = rows.map((r) => r.id)
    const itemsRes = await db.query<SaleItemRow>(
      `SELECT sale_id, fish_id, name, kg, price_per_kg, subtotal
       FROM sale_items
       WHERE sale_id = ANY($1::varchar[])
       ORDER BY sort_order ASC, id ASC`,
      [ids],
    )
    const grouped = new Map<string, SaleItem[]>()
    for (const row of itemsRes.rows) {
      const list = grouped.get(row.sale_id) || []
      list.push({
        fishId: row.fish_id,
        name: row.name,
        kg: Number(row.kg),
        pricePerKg: Number(row.price_per_kg),
        subtotal: Number(row.subtotal),
      })
      grouped.set(row.sale_id, list)
    }
    return rows.map((row) => mapSale(row, grouped.get(row.id) || []))
  }

  async list(month?: string): Promise<Sale[]> {
    const result = month
      ? await this.pool.query<SaleRow>(
          'SELECT * FROM sales WHERE sale_date LIKE $1 ORDER BY sale_date DESC, created_at DESC',
          [month + '%'],
        )
      : await this.pool.query<SaleRow>('SELECT * FROM sales ORDER BY sale_date DESC, created_at DESC')
    return this.hydrateSales(result.rows)
  }

  async find(id: string, db: Queryable = this.pool): Promise<Sale> {
    const result = await db.query<SaleRow>('SELECT * FROM sales WHERE id = $1', [id])
    if (!result.rows[0]) throw notFound('Catatan tidak ditemukan.')
    const hydrated = await this.hydrateSales(result.rows, db)
    return hydrated[0]
  }

  private async buildItems(rawItems: any, db: Queryable): Promise<SaleItem[]> {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw badRequest('Tambahkan minimal satu jenis ikan.')
    }
    const items: SaleItem[] = []
    for (const raw of rawItems) {
      const input = validate(raw, {
        fishId: text('Jenis ikan', { max: 40 }),
        kg: number('Berat (kg)', { min: 0.1, max: 10000 }),
        pricePerKg: number('Harga per kg', { min: 1, max: 10000000, integer: true }),
      })
      const fish = await this.catalog.findFish(input.fishId, db)
      items.push({
        fishId: fish.id,
        name: fish.name,
        kg: input.kg,
        pricePerKg: input.pricePerKg,
        subtotal: Math.round(input.kg * input.pricePerKg),
      })
    }
    return items
  }

  private sum(items: SaleItem[]): number {
    return items.reduce((total, item) => total + item.subtotal, 0)
  }

  private deltas(oldItems: SaleItem[], newItems: SaleItem[]): Record<string, number> {
    const result: Record<string, number> = {}
    for (const item of oldItems) result[item.fishId] = (result[item.fishId] || 0) + item.kg
    for (const item of newItems) result[item.fishId] = (result[item.fishId] || 0) - item.kg
    for (const id of Object.keys(result)) {
      if (Math.abs(result[id]) < 0.0001) delete result[id]
    }
    return result
  }

  private async insertSaleItems(saleId: string, items: SaleItem[], db: Queryable): Promise<void> {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const fishExists = await db.query('SELECT 1 FROM fishes WHERE id = $1', [item.fishId])
      const fishRef = fishExists.rowCount ? item.fishId : null
      await db.query(
        `INSERT INTO sale_items (sale_id, sort_order, fish_id, fish_ref, name, kg, price_per_kg, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [saleId, i, item.fishId, fishRef, item.name, item.kg, item.pricePerKg, item.subtotal],
      )
    }
  }

  async create(body: any, staffName: string): Promise<Sale> {
    return withTransaction(this.pool, async (client) => {
      const input = validate(body, saleSchema)
      const items = await this.buildItems(body?.items, client)
      await this.catalog.adjustStock(this.deltas([], items), { client })

      const saleId = newId()
      const total = this.sum(items)
      const inserted = await client.query<SaleRow>(
        `INSERT INTO sales (id, sale_date, customer_name, phone, address, source, payment, order_id, total, stock_managed, recorded_by, created_at)
         VALUES ($1, $2, $3, $4, $5, 'dermaga', $6, NULL, $7, TRUE, $8, NOW())
         RETURNING *`,
        [
          saleId,
          input.date,
          input.customerName,
          input.phone || '',
          input.address || '',
          input.payment || 'tunai',
          total,
          staffName,
        ],
      )
      await this.insertSaleItems(saleId, items, client)

      if (input.ticketId) {
        await this.queue.finishIfCalled(input.ticketId, client)
      }

      return mapSale(inserted.rows[0], items)
    })
  }

  async update(id: string, body: any): Promise<Sale> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<SaleRow>('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Catatan tidak ditemukan.')
      const current = (await this.hydrateSales(locked.rows, client))[0]

      const input = validate(body, saleSchema, true)
      let items = current.items
      let total = current.total

      if (body && body.items !== undefined) {
        if (!current.stockManaged) {
          throw badRequest('Item transaksi dari pesanan aplikasi tidak dapat diubah.')
        }
        items = await this.buildItems(body.items, client)
        await this.catalog.adjustStock(this.deltas(current.items, items), { client })
        total = this.sum(items)
        await client.query('DELETE FROM sale_items WHERE sale_id = $1', [id])
        await this.insertSaleItems(id, items, client)
      }

      const nextCustomer = input.customerName !== undefined ? input.customerName : current.customerName
      const nextPhone = input.phone !== undefined ? input.phone : current.phone
      const nextAddress = input.address !== undefined ? input.address : current.address
      const nextDate = input.date !== undefined ? input.date : current.date
      const nextPayment = input.payment !== undefined ? input.payment : current.payment

      const updated = await client.query<SaleRow>(
        `UPDATE sales
         SET customer_name = $1, phone = $2, address = $3, sale_date = $4, payment = $5, total = $6
         WHERE id = $7
         RETURNING *`,
        [nextCustomer, nextPhone, nextAddress, nextDate, nextPayment, total, id],
      )
      return mapSale(updated.rows[0], items)
    })
  }

  async remove(id: string): Promise<void> {
    await withTransaction(this.pool, async (client) => {
      const locked = await client.query<SaleRow>('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Catatan tidak ditemukan.')
      const current = (await this.hydrateSales(locked.rows, client))[0]

      if (current.stockManaged) {
        const restore = this.deltas(current.items, [])
        await this.catalog.adjustStock(restore, { client, ignoreMissing: true })
      }
      await client.query('DELETE FROM sales WHERE id = $1', [id])
    })
  }

  async recordFromOrder(order: Order, staffName: string, db: Queryable = this.pool): Promise<void> {
    const saleId = newId()
    const saleDate = new Date().toISOString().slice(0, 10)
    const items: SaleItem[] = order.items.map((item) => ({
      fishId: item.fishId,
      name: item.name,
      kg: item.kg,
      pricePerKg: item.price,
      subtotal: item.subtotal,
    }))

    await db.query(
      `INSERT INTO sales (id, sale_date, customer_name, phone, address, source, payment, order_id, total, stock_managed, recorded_by, created_at)
       VALUES ($1, $2, $3, $4, $5, 'aplikasi', $6, $7, $8, FALSE, $9, NOW())`,
      [
        saleId,
        saleDate,
        order.customerName,
        order.phone,
        order.address,
        order.payment === 'cod' ? 'COD' : 'Transfer',
        order.id,
        order.total,
        staffName,
      ],
    )
    await this.insertSaleItems(saleId, items, db)
  }
}

export function salesRoutes(deps: Deps, sales: SalesService): Router {
  const router = Router()
  const { guards } = deps
  const manage = guards.permission('transaksi')

  router.get('/sales', guards.authenticated(), manage, async function (req, res) {
    const month = req.query.month ? String(req.query.month) : undefined
    res.json({ data: await sales.list(month) })
  })

  router.post('/sales', guards.authenticated(), manage, async function (req, res) {
    const created = await sales.create(req.body, requireUser(req).username)
    res.status(201).json({ data: created })
  })

  router.patch('/sales/:id', guards.authenticated(), manage, async function (req, res) {
    res.json({ data: await sales.update(String(req.params.id), req.body) })
  })

  router.delete('/sales/:id', guards.authenticated(), manage, async function (req, res) {
    await sales.remove(String(req.params.id))
    res.json({ ok: true })
  })

  router.get('/reports', guards.authenticated(), guards.permission('laporan'), async function (req, res) {
    const month = req.query.month ? String(req.query.month) : new Date().toISOString().slice(0, 7)
    const list = await sales.list(month)

    const byFish: Record<string, { name: string; kg: number; total: number }> = {}
    const byDay: Record<string, number> = {}
    const byHour: Record<string, number> = {}
    const bySource = { dermaga: 0, aplikasi: 0 }
    let total = 0

    for (const sale of list) {
      total += sale.total
      bySource[sale.source] += 1
      byDay[sale.date] = (byDay[sale.date] || 0) + sale.total
      const hour = new Date(sale.createdAt).getUTCHours()
      const localHour = String((hour + 7) % 24).padStart(2, '0')
      byHour[localHour] = (byHour[localHour] || 0) + 1
      for (const item of sale.items) {
        const entry = byFish[item.fishId] || { name: item.name, kg: 0, total: 0 }
        entry.kg = Math.round((entry.kg + item.kg) * 100) / 100
        entry.total += item.subtotal
        byFish[item.fishId] = entry
      }
    }

    res.json({
      data: {
        month,
        totalSales: total,
        totalOrders: list.length,
        averageOrder: list.length ? Math.round(total / list.length) : 0,
        bySource,
        byFish: Object.values(byFish).sort((a, b) => b.total - a.total),
        byDay: Object.keys(byDay)
          .sort()
          .map((day) => ({ day, total: byDay[day] })),
        byHour: Object.keys(byHour)
          .sort()
          .map((hour) => ({ hour, count: byHour[hour] })),
      },
    })
  })

  return router
}
