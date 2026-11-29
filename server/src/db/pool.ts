import pg from 'pg'
import type { Pool as PgPool, PoolClient, PoolConfig, QueryResult, QueryResultRow } from 'pg'

const { Pool } = pg

export interface Queryable {
  query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>>
}

export function createPool(config: PoolConfig): PgPool {
  const pool = new Pool(config)
  pool.on('error', function (err) {
    console.error('Kesalahan tak terduga pada koneksi idle PostgreSQL:', err.message)
  })
  return pool
}

/**
 * Menjalankan sekumpulan operasi database di dalam satu transaksi ACID (BEGIN ... COMMIT/ROLLBACK).
 */
export async function withTransaction<T>(pool: PgPool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await action(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (_rollbackError) {
      // Abaikan kegagalan rollback sekunder agar error asli tetap diteruskan.
    }
    throw error
  } finally {
    client.release()
  }
}

export function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return ''
  if (value instanceof Date) return value.toISOString()
  return String(value)
}
