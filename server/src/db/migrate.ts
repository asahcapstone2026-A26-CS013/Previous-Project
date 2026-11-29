import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Pool } from 'pg'

const MIGRATION_LOCK_ID = 7102026

async function resolveMigrationsDir(): Promise<string> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.join(currentDir, 'migrations'),
    path.resolve(process.cwd(), 'server', 'src', 'db', 'migrations'),
  ]
  for (const dir of candidates) {
    try {
      const stat = await fs.stat(dir)
      if (stat.isDirectory()) return dir
    } catch {
      // Coba kandidat direktori berikutnya.
    }
  }
  throw new Error('Direktori migrasi SQL tidak ditemukan.')
}

export async function runMigrations(pool: Pool): Promise<string[]> {
  const migrationsDir = await resolveMigrationsDir()
  const entries = await fs.readdir(migrationsDir)
  const files = entries.filter((file) => file.endsWith('.sql')).sort()

  const client = await pool.connect()
  const appliedNow: string[] = []

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID])
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(128) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)

    const existing = await client.query<{ version: string }>('SELECT version FROM schema_migrations')
    const appliedSet = new Set(existing.rows.map((row) => row.version))

    for (const file of files) {
      if (appliedSet.has(file)) continue
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file])
        await client.query('COMMIT')
        appliedNow.push(file)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID])
    } catch {
      // Abaikan bila koneksi sudah terputus.
    }
    client.release()
  }

  return appliedNow
}
