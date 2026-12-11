import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { buildApp } from '../src/app.js'
import type { ServerConfig } from '../src/config/env.js'
import { createPool } from '../src/db/pool.js'
import { callAiService } from '../src/modules/assistant.js'

test('Express API health, not-found, and malformed JSON responses', async () => {
  const config: ServerConfig = {
    apiPort: 0,
    corsOrigin: '*',
    autoSeed: false,
    aiApiUrl: 'https://api.deepseek.com/chat/completions',
    aiServiceUrl: 'http://127.0.0.1:1',
    aiServiceToken: '',
    db: { host: '127.0.0.1', port: 1, database: 'unused', user: 'unused', password: 'unused' },
  }
  const pool = createPool(config.db)
  const server = buildApp(pool, config).listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address() as AddressInfo
    const baseUrl = `http://127.0.0.1:${address.port}`

    const health = await fetch(`${baseUrl}/api/v1/health`)
    assert.equal(health.status, 200)
    assert.deepEqual(await health.json(), { status: 'ok' })

    const missing = await fetch(`${baseUrl}/api/v1/missing`)
    assert.equal(missing.status, 404)
    assert.deepEqual(await missing.json(), { message: 'Alamat API tidak ditemukan.' })

    const malformed = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    assert.equal(malformed.status, 400)
    assert.deepEqual(await malformed.json(), { message: 'Format data tidak valid.' })
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
    await pool.end()
  }
})

test('callAiService returns 502 HttpError when FastAPI service is unreachable', async () => {
  await assert.rejects(
    () => callAiService('http://127.0.0.1:1', '', '/api/v1/chat', { message: 'halo' }),
    (error: unknown) => {
      return Boolean(
        error &&
          typeof error === 'object' &&
          'status' in error &&
          (error as { status: number }).status === 502,
      )
    },
  )
})
