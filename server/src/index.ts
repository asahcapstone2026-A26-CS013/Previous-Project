import { loadConfig } from './config/env.js'
import { buildApp } from './app.js'
import { runMigrations } from './db/migrate.js'
import { createPool } from './db/pool.js'
import { seedDatabase } from './db/seed.js'

async function main() {
  const config = loadConfig()
  const pool = createPool(config.db)

  try {
    const applied = await runMigrations(pool)
    if (applied.length) console.log(`Migrasi diterapkan: ${applied.join(', ')}`)

    if (config.autoSeed) {
      const seeded = await seedDatabase(pool)
      if (seeded) console.log('Data awal berhasil dimasukkan.')
    }

    const server = buildApp(pool, config).listen(config.apiPort, () => {
      console.log(`API Express berjalan pada port ${config.apiPort}.`)
    })

    const shutdown = () => {
      server.close(async (error) => {
        if (error) {
          console.error('Gagal menghentikan server dengan bersih:', error)
          process.exitCode = 1
        }
        await pool.end()
      })
    }

    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
  } catch (error) {
    await pool.end()
    throw error
  }
}

main().catch((error: unknown) => {
  console.error('Gagal menjalankan server:', error)
  process.exitCode = 1
})
