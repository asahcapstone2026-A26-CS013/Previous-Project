import { loadConfig } from '../config/env.js'
import { createPool } from './pool.js'
import { runMigrations } from './migrate.js'
import { resetDatabase, seedDatabase } from './seed.js'

async function main() {
  const command = process.argv[2] || 'migrate'
  const config = loadConfig()
  const pool = createPool(config.db)

  try {
    if (command === 'migrate') {
      const applied = await runMigrations(pool)
      console.log(applied.length ? `Migrasi diterapkan: ${applied.join(', ')}` : 'Skema database sudah mutakhir.')
    } else if (command === 'seed') {
      await runMigrations(pool)
      const seeded = await seedDatabase(pool)
      console.log(seeded ? 'Data awal berhasil dimasukkan.' : 'Data awal sudah tersedia (dilewati).')
    } else if (command === 'reset') {
      if (process.env.NODE_ENV === 'production') throw new Error('Reset database dibatasi untuk pengembangan lokal.')
      await resetDatabase(pool)
      const applied = await runMigrations(pool)
      await seedDatabase(pool)
      console.log(`Database berhasil direset, dimigrasi (${applied.join(', ')}), dan diisi data awal.`)
    } else {
      console.error(`Perintah tidak dikenal: ${command}. Gunakan: migrate | seed | reset`)
      process.exitCode = 1
    }
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error('Gagal menjalankan utilitas database:', error.message || error)
  process.exit(1)
})
