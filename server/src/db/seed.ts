import type { Pool } from 'pg'
import { PERMISSIONS } from '../core/types.js'
import { hashPassword, newId } from '../core/security.js'
import { withTransaction } from './pool.js'

export const DEFAULT_BUSINESS_SEED = {
  name: 'KM. Karya Lestari',
  phone: '+62 821-6208-5606',
  address: 'Dermaga KM. Karya Lestari, Sibolga, Sumatera Utara',
  about: 'Penangkapan dan penjualan ikan segar langsung dari dermaga Sibolga.',
  logo: '',
  lat: 1.7427,
  lng: 98.7792,
  banks: [{ bank: 'BRI', accountNumber: '0000-00-000000-00-0', holder: 'KM. Karya Lestari' }],
}

export const DEFAULT_ASSISTANT_SEED = {
  name: 'Asisten Lestari',
  avatar: '',
  greeting: 'Halo, saya asisten KM. Karya Lestari. Tanyakan stok, harga, jadwal kapal, antrean, atau cara memesan ikan.',
  instruction: 'Gunakan bahasa Indonesia yang ramah, singkat, dan jelas.',
  apiKey: '',
  model: 'deepseek-flash',
  thinking: false,
  enabled: true,
}

const INITIAL_FISH = [
  { name: 'Tongkol', price: 28000, stock: 1200 },
  { name: 'Cakalang', price: 32000, stock: 900 },
  { name: 'Layang', price: 24000, stock: 1500 },
  { name: 'Kembung', price: 26000, stock: 800 },
  { name: 'Selar', price: 22000, stock: 650 },
  { name: 'Tenggiri', price: 65000, stock: 300 },
  { name: 'Bawal', price: 58000, stock: 220 },
]

/**
 * Mengisi data awal satu kali secara atomik di PostgreSQL.
 */
export async function seedDatabase(pool: Pool): Promise<boolean> {
  const demoPasswords = ['DEMO_SUPERADMIN_PASSWORD', 'DEMO_ADMIN_PASSWORD', 'DEMO_CUSTOMER_PASSWORD']
    .map((key) => process.env[key])
  if (process.env.NODE_ENV === 'production' &&
      (demoPasswords.some((password) => !password || password.length < 16 || password.length > 72) ||
       new Set(demoPasswords).size !== 3 || demoPasswords.some((password) => /^(Superadmin123|Admin12345|Pelanggan123)$/.test(password || '')))) {
    throw new Error('Siapkan tiga kata sandi demo berbeda, masing-masing 16–72 karakter.')
  }
  return withTransaction(pool, async function (client) {
    const claim = await client.query(
      `INSERT INTO app_metadata (key, value)
       VALUES ('seeded', $1::jsonb)
       ON CONFLICT (key) DO NOTHING
       RETURNING key`,
      [JSON.stringify({ at: new Date().toISOString() })],
    )
    if (claim.rowCount === 0) return false

    const accounts = [
      { username: 'superadmin', password: demoPasswords[0] || 'Superadmin123', role: 'superadmin', permissions: [] as string[], phone: '' },
      { username: 'admin', password: demoPasswords[1] || 'Admin12345', role: 'admin', permissions: [...PERMISSIONS], phone: '' },
      { username: 'pelanggan', password: demoPasswords[2] || 'Pelanggan123', role: 'user', permissions: [] as string[], phone: '081200000000' },
    ]

    for (const acc of accounts) {
      const secret = await hashPassword(acc.password)
      await client.query(
        `INSERT INTO users (id, username, username_normalized, role, permissions, avatar, phone, password_salt, password_hash, disabled)
         VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, FALSE)
         ON CONFLICT (username_normalized) DO NOTHING`,
        [newId(), acc.username, acc.username.toLowerCase(), acc.role, acc.permissions, acc.phone, secret.salt, secret.hash],
      )
    }

    await client.query(
      `INSERT INTO business_settings (id, name, phone, address, about, logo, lat, lng)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        DEFAULT_BUSINESS_SEED.name,
        DEFAULT_BUSINESS_SEED.phone,
        DEFAULT_BUSINESS_SEED.address,
        DEFAULT_BUSINESS_SEED.about,
        DEFAULT_BUSINESS_SEED.logo,
        DEFAULT_BUSINESS_SEED.lat,
        DEFAULT_BUSINESS_SEED.lng,
      ],
    )

    for (let i = 0; i < DEFAULT_BUSINESS_SEED.banks.length; i++) {
      const bank = DEFAULT_BUSINESS_SEED.banks[i]
      await client.query(
        `INSERT INTO business_bank_accounts (business_id, sort_order, bank, account_number, holder)
         VALUES (1, $1, $2, $3, $4)`,
        [i, bank.bank, bank.accountNumber, bank.holder],
      )
    }

    await client.query(
      `INSERT INTO assistant_settings (id, name, avatar, greeting, instruction, api_key, model, thinking, enabled)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        DEFAULT_ASSISTANT_SEED.name,
        DEFAULT_ASSISTANT_SEED.avatar,
        DEFAULT_ASSISTANT_SEED.greeting,
        DEFAULT_ASSISTANT_SEED.instruction,
        DEFAULT_ASSISTANT_SEED.apiKey,
        DEFAULT_ASSISTANT_SEED.model,
        DEFAULT_ASSISTANT_SEED.thinking,
        DEFAULT_ASSISTANT_SEED.enabled,
      ],
    )

    const now = new Date()
    for (const item of INITIAL_FISH) {
      const fishId = newId()
      await client.query(
        `INSERT INTO fishes (id, name, price, stock, estimated_kg, image, active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $4, '', TRUE, $5, $5)`,
        [fishId, item.name, item.price, item.stock, now],
      )
      await client.query(
        `INSERT INTO fish_price_history (fish_id, price, changed_by, changed_at)
         VALUES ($1, $2, 'sistem', $3)`,
        [fishId, item.price, now],
      )
    }

    const arrival = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    arrival.setUTCHours(1, 0, 0, 0)
    await client.query(
      `INSERT INTO voyages (id, name, status, arrival_at, estimated_tons, note, created_at)
       VALUES ($1, 'Pelayaran Perdana', 'berlayar', $2, 12, '', $3)`,
      [newId(), arrival.toISOString().slice(0, 16), now],
    )

    return true
  })
}

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(`
    DROP TABLE IF EXISTS
      chat_messages,
      assistant_settings,
      notifications,
      sale_items,
      sales,
      order_proofs,
      order_items,
      orders,
      queue_tickets,
      queue_sessions,
      voyages,
      fish_price_history,
      fishes,
      business_bank_accounts,
      business_settings,
      sessions,
      users,
      app_metadata,
      schema_migrations
    CASCADE
  `)
}
