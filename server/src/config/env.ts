import 'dotenv/config'
import type { PoolConfig } from 'pg'

export interface ServerConfig {
  apiPort: number
  corsOrigin: string
  autoSeed: boolean
  aiApiUrl: string
  aiServiceUrl: string
  aiServiceToken: string
  db: PoolConfig
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const sslEnabled = process.env.PGSSL === 'true' || process.env.PGSSL === '1'
  const databaseUrl = process.env.DATABASE_URL?.trim()

  const db: PoolConfig = databaseUrl
    ? {
        connectionString: databaseUrl,
        ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
        max: Number(process.env.PGPOOL_MAX || 20),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      }
    : {
        host: process.env.PGHOST || 'localhost',
        port: Number(process.env.PGPORT || 5432),
        database: process.env.PGDATABASE || 'km_karya_lestari',
        user: process.env.PGUSER || 'postgres',
        password: process.env.PGPASSWORD || 'postgres',
        ssl: sslEnabled ? { rejectUnauthorized: false } : undefined,
        max: Number(process.env.PGPOOL_MAX || 20),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      }

  return {
    apiPort: Number(process.env.API_PORT || process.env.SERVER_PORT || 3000),
    corsOrigin: process.env.CORS_ORIGIN || '*',
    autoSeed: process.env.AUTO_SEED !== 'false',
    aiApiUrl: process.env.AI_API_URL || 'https://api.deepseek.com/chat/completions',
    aiServiceUrl: (process.env.AI_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, ''),
    aiServiceToken: process.env.AI_SERVICE_TOKEN || '',
    db,
    ...overrides,
  }
}
