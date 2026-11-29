import { Router } from 'express'
import type { Pool } from 'pg'
import type { Deps } from '../core/deps.js'
import { badRequest, forbidden, notFound } from '../core/errors.js'
import { hasPermission, requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import { flag, image, number, oneOf, text, validate } from '../core/validation.js'
import { toIsoString, withTransaction } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'

export interface Fish {
  id: string
  name: string
  price: number
  stock: number
  estimatedKg: number
  image: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface PriceEntry {
  fishId: string
  price: number
  by: string
  at: string
}

export interface Voyage {
  id: string
  name: string
  status: 'berlayar' | 'tiba' | 'selesai'
  arrivalAt: string
  estimatedTons: number
  note: string
  createdAt: string
}

interface FishRow {
  id: string
  name: string
  price: number | string
  stock: number | string
  estimated_kg: number | string
  image: string
  active: boolean
  created_at: Date | string
  updated_at: Date | string
}

interface VoyageRow {
  id: string
  name: string
  status: 'berlayar' | 'tiba' | 'selesai'
  arrival_at: string
  estimated_tons: number | string
  note: string
  created_at: Date | string
}

function mapFish(row: FishRow): Fish {
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price),
    stock: Number(row.stock),
    estimatedKg: Number(row.estimated_kg),
    image: row.image || '',
    active: Boolean(row.active),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  }
}

function mapVoyage(row: VoyageRow): Voyage {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    arrivalAt: row.arrival_at,
    estimatedTons: Number(row.estimated_tons),
    note: row.note || '',
    createdAt: toIsoString(row.created_at),
  }
}

export class CatalogService {
  constructor(private pool: Pool) {}

  async listFish(activeOnly = false, db: Queryable = this.pool): Promise<Fish[]> {
    const query = activeOnly
      ? 'SELECT * FROM fishes WHERE active = TRUE ORDER BY name ASC'
      : 'SELECT * FROM fishes ORDER BY name ASC'
    const result = await db.query<FishRow>(query)
    return result.rows.map(mapFish)
  }

  async findFish(id: string, db: Queryable = this.pool): Promise<Fish> {
    const result = await db.query<FishRow>('SELECT * FROM fishes WHERE id = $1', [id])
    if (!result.rows[0]) throw notFound('Jenis ikan tidak ditemukan.')
    return mapFish(result.rows[0])
  }

  async recordPrice(fishId: string, price: number, by: string, db: Queryable = this.pool): Promise<void> {
    await db.query(
      'INSERT INTO fish_price_history (fish_id, price, changed_by, changed_at) VALUES ($1, $2, $3, NOW())',
      [fishId, price, by],
    )
  }

  async priceHistory(fishId: string): Promise<PriceEntry[]> {
    const result = await this.pool.query<{
      fish_id: string
      price: number | string
      changed_by: string
      changed_at: Date | string
    }>(
      'SELECT fish_id, price, changed_by, changed_at FROM fish_price_history WHERE fish_id = $1 ORDER BY changed_at DESC, id DESC',
      [fishId],
    )
    return result.rows.map((row) => ({
      fishId: row.fish_id,
      price: Number(row.price),
      by: row.changed_by,
      at: toIsoString(row.changed_at),
    }))
  }

  /**
   * Mengubah stok beberapa ikan sekaligus secara aman menggunakan row-level lock PostgreSQL (SELECT ... FOR UPDATE).
   * Nilai negatif mengurangi stok dan otomatis menolak apabila stok tidak mencukupi.
   */
  async adjustStock(
    deltas: Record<string, number>,
    options: { client?: Queryable; ignoreMissing?: boolean } = {},
  ): Promise<void> {
    const ids = Object.keys(deltas)
      .filter((id) => Math.abs(deltas[id]) >= 0.0001)
      .sort()
    if (ids.length === 0) return

    const execute = async (db: Queryable) => {
      const locked = await db.query<FishRow>(
        'SELECT * FROM fishes WHERE id = ANY($1::varchar[]) ORDER BY id ASC FOR UPDATE',
        [ids],
      )
      const byId = new Map<string, FishRow>()
      for (const row of locked.rows) byId.set(row.id, row)

      const updates: { id: string; nextStock: number }[] = []
      for (const id of ids) {
        const row = byId.get(id)
        if (!row) {
          if (options.ignoreMissing) continue
          throw notFound('Jenis ikan tidak ditemukan.')
        }
        const currentStock = Number(row.stock)
        const nextStock = Math.round((currentStock + deltas[id]) * 100) / 100
        if (nextStock < 0) {
          throw badRequest('Stok ' + row.name + ' tersisa ' + currentStock + ' kg, tidak cukup untuk permintaan ini.')
        }
        updates.push({ id, nextStock })
      }

      for (const item of updates) {
        await db.query('UPDATE fishes SET stock = $1, updated_at = NOW() WHERE id = $2', [item.nextStock, item.id])
      }
    }

    if (options.client) {
      await execute(options.client)
    } else {
      await withTransaction(this.pool, execute)
    }
  }

  async createFish(input: Record<string, any>, actorUsername: string): Promise<Fish> {
    return withTransaction(this.pool, async (client) => {
      const id = newId()
      const result = await client.query<FishRow>(
        `INSERT INTO fishes (id, name, price, stock, estimated_kg, image, active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         RETURNING *`,
        [
          id,
          input.name,
          input.price,
          input.stock,
          input.estimatedKg || 0,
          input.image || '',
          input.active === undefined ? true : input.active,
        ],
      )
      const fish = mapFish(result.rows[0])
      await this.recordPrice(fish.id, fish.price, actorUsername, client)
      return fish
    })
  }

  async updateFish(id: string, input: Record<string, any>, actorUsername: string): Promise<Fish> {
    return withTransaction(this.pool, async (client) => {
      const locked = await client.query<FishRow>('SELECT * FROM fishes WHERE id = $1 FOR UPDATE', [id])
      if (!locked.rows[0]) throw notFound('Jenis ikan tidak ditemukan.')
      const current = mapFish(locked.rows[0])

      const next = {
        name: input.name !== undefined ? input.name : current.name,
        price: input.price !== undefined ? input.price : current.price,
        stock: input.stock !== undefined ? input.stock : current.stock,
        estimatedKg: input.estimatedKg !== undefined ? input.estimatedKg : current.estimatedKg,
        image: input.image !== undefined ? input.image : current.image,
        active: input.active !== undefined ? input.active : current.active,
      }

      const updated = await client.query<FishRow>(
        `UPDATE fishes
         SET name = $1, price = $2, stock = $3, estimated_kg = $4, image = $5, active = $6, updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [next.name, next.price, next.stock, next.estimatedKg, next.image, next.active, id],
      )
      const fish = mapFish(updated.rows[0])

      if (input.price !== undefined && input.price !== current.price) {
        await this.recordPrice(fish.id, fish.price, actorUsername, client)
      }
      return fish
    })
  }

  async deleteFish(id: string): Promise<void> {
    const result = await this.pool.query('DELETE FROM fishes WHERE id = $1', [id])
    if (result.rowCount === 0) throw notFound('Jenis ikan tidak ditemukan.')
  }

  async listVoyages(excludeFinished = false): Promise<Voyage[]> {
    const query = excludeFinished
      ? "SELECT * FROM voyages WHERE status <> 'selesai' ORDER BY arrival_at DESC"
      : 'SELECT * FROM voyages ORDER BY arrival_at DESC'
    const result = await this.pool.query<VoyageRow>(query)
    return result.rows.map(mapVoyage)
  }

  async createVoyage(input: Record<string, any>): Promise<Voyage> {
    const result = await this.pool.query<VoyageRow>(
      `INSERT INTO voyages (id, name, status, arrival_at, estimated_tons, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING *`,
      [newId(), input.name, input.status, input.arrivalAt, input.estimatedTons, input.note || ''],
    )
    return mapVoyage(result.rows[0])
  }

  async updateVoyage(id: string, input: Record<string, any>): Promise<Voyage> {
    const existing = await this.pool.query<VoyageRow>('SELECT * FROM voyages WHERE id = $1', [id])
    if (!existing.rows[0]) throw notFound('Pelayaran tidak ditemukan.')
    const current = mapVoyage(existing.rows[0])

    const next = {
      name: input.name !== undefined ? input.name : current.name,
      status: input.status !== undefined ? input.status : current.status,
      arrivalAt: input.arrivalAt !== undefined ? input.arrivalAt : current.arrivalAt,
      estimatedTons: input.estimatedTons !== undefined ? input.estimatedTons : current.estimatedTons,
      note: input.note !== undefined ? input.note : current.note,
    }

    const updated = await this.pool.query<VoyageRow>(
      `UPDATE voyages
       SET name = $1, status = $2, arrival_at = $3, estimated_tons = $4, note = $5
       WHERE id = $6
       RETURNING *`,
      [next.name, next.status, next.arrivalAt, next.estimatedTons, next.note, id],
    )
    return mapVoyage(updated.rows[0])
  }

  async deleteVoyage(id: string): Promise<void> {
    const result = await this.pool.query('DELETE FROM voyages WHERE id = $1', [id])
    if (result.rowCount === 0) throw notFound('Pelayaran tidak ditemukan.')
  }
}

const fishSchema = {
  name: text('Nama ikan', { min: 2, max: 60 }),
  price: number('Harga per kg', { min: 1, max: 10000000, integer: true }),
  stock: number('Stok aktual (kg)', { min: 0, max: 100000 }),
  estimatedKg: number('Estimasi stok (kg)', { min: 0, max: 100000, required: false }),
  image: image('Foto ikan'),
  active: flag('Status'),
}

const voyageSchema = {
  name: text('Nama pelayaran', { min: 3, max: 80 }),
  status: oneOf('Status', ['berlayar', 'tiba', 'selesai']),
  arrivalAt: text('Waktu tiba', { min: 8, max: 40 }),
  estimatedTons: number('Estimasi tangkapan (ton)', { min: 0, max: 1000 }),
  note: text('Catatan', { max: 300, required: false }),
}

export function catalogRoutes(deps: Deps, catalog: CatalogService): Router {
  const router = Router()
  const { guards } = deps

  router.get('/fish', guards.authenticated(), async function (req, res) {
    const staff = requireUser(req).role !== 'user'
    res.json({ data: await catalog.listFish(!staff) })
  })

  router.post('/fish', guards.authenticated(), guards.permission('ikan'), async function (req, res) {
    const input = validate(req.body, fishSchema)
    const created = await catalog.createFish(input, requireUser(req).username)
    res.status(201).json({ data: created })
  })

  router.patch('/fish/:id', guards.authenticated(), async function (req, res) {
    const actor = requireUser(req)
    const id = String(req.params.id)
    const fish = await catalog.findFish(id)
    const input = validate(req.body, fishSchema, true)
    const priceChanged = input.price !== undefined && input.price !== fish.price

    if (priceChanged && !hasPermission(actor, 'harga')) {
      throw forbidden('Hanya admin dengan izin harga yang dapat mengubah harga acuan.')
    }
    if (Object.keys(input).some((key) => key !== 'price') && !hasPermission(actor, 'ikan')) {
      throw forbidden()
    }

    const updated = await catalog.updateFish(id, input, actor.username)
    res.json({ data: updated })
  })

  router.delete('/fish/:id', guards.authenticated(), guards.permission('ikan'), async function (req, res) {
    await catalog.deleteFish(String(req.params.id))
    res.json({ ok: true })
  })

  router.get('/fish/:id/prices', guards.authenticated(), guards.permission('harga'), async function (req, res) {
    res.json({ data: await catalog.priceHistory(String(req.params.id)) })
  })

  router.get('/voyages', guards.authenticated(), async function (_req, res) {
    res.json({ data: await catalog.listVoyages(false) })
  })

  router.post('/voyages', guards.authenticated(), guards.permission('pelayaran'), async function (req, res) {
    const input = validate(req.body, voyageSchema)
    res.status(201).json({ data: await catalog.createVoyage(input) })
  })

  router.patch('/voyages/:id', guards.authenticated(), guards.permission('pelayaran'), async function (req, res) {
    const input = validate(req.body, voyageSchema, true)
    res.json({ data: await catalog.updateVoyage(String(req.params.id), input) })
  })

  router.delete('/voyages/:id', guards.authenticated(), guards.permission('pelayaran'), async function (req, res) {
    await catalog.deleteVoyage(String(req.params.id))
    res.json({ ok: true })
  })

  return router
}
