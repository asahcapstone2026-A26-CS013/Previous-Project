import { Router } from 'express'
import type { Pool } from 'pg'
import type { Deps } from '../core/deps.js'
import { withTransaction } from '../db/pool.js'
import type { Queryable } from '../db/pool.js'
import { DEFAULT_BUSINESS_SEED } from '../db/seed.js'
import { image, list, number, text, validate } from '../core/validation.js'

export interface BankAccount {
  bank: string
  accountNumber: string
  holder: string
}

export interface Business {
  name: string
  phone: string
  address: string
  about: string
  logo: string
  lat: number
  lng: number
  banks: BankAccount[]
}

export const DEFAULT_BUSINESS: Business = {
  ...DEFAULT_BUSINESS_SEED,
  banks: DEFAULT_BUSINESS_SEED.banks.map((b) => ({ ...b })),
}

export async function loadBusiness(db: Queryable): Promise<Business> {
  const settingsRes = await db.query(
    'SELECT name, phone, address, about, logo, lat, lng FROM business_settings WHERE id = 1',
  )
  if (!settingsRes.rows[0]) {
    return { ...DEFAULT_BUSINESS, banks: DEFAULT_BUSINESS.banks.map((b) => ({ ...b })) }
  }

  const banksRes = await db.query<{ bank: string; account_number: string; holder: string }>(
    'SELECT bank, account_number, holder FROM business_bank_accounts WHERE business_id = 1 ORDER BY sort_order ASC, id ASC',
  )
  const row = settingsRes.rows[0]
  return {
    name: row.name,
    phone: row.phone,
    address: row.address,
    about: row.about || '',
    logo: row.logo || '',
    lat: Number(row.lat),
    lng: Number(row.lng),
    banks: banksRes.rows.map((b) => ({
      bank: b.bank,
      accountNumber: b.account_number,
      holder: b.holder,
    })),
  }
}

function parseBank(item: any): BankAccount {
  const input = validate(item, {
    bank: text('Nama bank', { min: 2, max: 30 }),
    accountNumber: text('Nomor rekening', { min: 5, max: 30 }),
    holder: text('Atas nama', { min: 2, max: 60 }),
  })
  return {
    bank: input.bank,
    accountNumber: input.accountNumber,
    holder: input.holder,
  }
}

const businessSchema = {
  name: text('Nama usaha', { min: 3, max: 60 }),
  phone: text('Telepon', { min: 6, max: 20 }),
  address: text('Alamat', { min: 5, max: 200 }),
  about: text('Tentang usaha', { max: 400, required: false }),
  logo: image('Logo'),
  lat: number('Garis lintang', { min: -90, max: 90 }),
  lng: number('Garis bujur', { min: -180, max: 180 }),
  banks: list('Rekening', parseBank, { max: 5 }),
}

export async function saveBusiness(pool: Pool, input: Partial<Business>): Promise<Business> {
  return withTransaction(pool, async function (client) {
    const current = await loadBusiness(client)
    const next: Business = { ...current, ...input }

    await client.query(
      `INSERT INTO business_settings (id, name, phone, address, about, logo, lat, lng, updated_at)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         phone = EXCLUDED.phone,
         address = EXCLUDED.address,
         about = EXCLUDED.about,
         logo = EXCLUDED.logo,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         updated_at = NOW()`,
      [next.name, next.phone, next.address, next.about, next.logo, next.lat, next.lng],
    )

    if (input.banks !== undefined) {
      await client.query('DELETE FROM business_bank_accounts WHERE business_id = 1')
      for (let i = 0; i < next.banks.length; i++) {
        const b = next.banks[i]
        await client.query(
          `INSERT INTO business_bank_accounts (business_id, sort_order, bank, account_number, holder)
           VALUES (1, $1, $2, $3, $4)`,
          [i, b.bank, b.accountNumber, b.holder],
        )
      }
    }

    return next
  })
}

export function businessRoutes(deps: Deps): Router {
  const router = Router()
  const { pool, guards } = deps

  router.get('/business', async function (_req, res) {
    res.json({ data: await loadBusiness(pool) })
  })

  router.put('/business', guards.authenticated(), guards.permission('usaha'), async function (req, res) {
    const input = validate(req.body, businessSchema, true)
    const saved = await saveBusiness(pool, input)
    res.json({ data: saved })
  })

  return router
}
