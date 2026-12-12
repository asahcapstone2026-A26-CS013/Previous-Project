import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { buildApp } from '../src/app.js'
import type { ServerConfig } from '../src/config/env.js'
import { createPool } from '../src/db/pool.js'
import { runMigrations } from '../src/db/migrate.js'
import { seedDatabase } from '../src/db/seed.js'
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

const testDatabaseUrl = process.env.KMKL_TEST_DATABASE_URL

test('PostgreSQL orders, queue, and AI fallback preserve access and side effects', {
  skip: !testDatabaseUrl && 'Set KMKL_TEST_DATABASE_URL to an empty, disposable PostgreSQL database.',
}, async (t) => {
  const config: ServerConfig = {
    apiPort: 0,
    corsOrigin: '*',
    autoSeed: false,
    aiApiUrl: 'https://api.deepseek.com/chat/completions',
    aiServiceUrl: 'http://ai-service.test',
    aiServiceToken: 'test-internal-token',
    db: { connectionString: testDatabaseUrl },
  }
  const pool = createPool(config.db)
  t.after(() => pool.end())
  const { rows: [database] } = await pool.query(
    "SELECT COUNT(*)::integer AS tables FROM information_schema.tables WHERE table_schema = 'public'",
  )
  assert.equal(database.tables, 0, 'The test needs an empty disposable database')
  assert.deepEqual(await runMigrations(pool), ['001_initial_schema.sql'])
  assert.deepEqual(await runMigrations(pool), [])
  assert.equal(await seedDatabase(pool), true)

  const request = globalThis.fetch
  const server = buildApp(pool, config).listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  const apiUrl = `http://127.0.0.1:${port}/api/v1`
  let chatStatus = 200
  let chatCalls = 0
  let draftCalls = 0
  let estimateMinutes = 12
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === `${config.aiServiceUrl}/api/v1/queue/estimate`) {
      assert.equal(new Headers(options.headers).get('X-Internal-Token'), config.aiServiceToken)
      return Response.json({ estimate_minutes: estimateMinutes })
    }
    if (url === `${config.aiServiceUrl}/api/v1/announcements/draft`) {
      draftCalls++
      return Response.json({ title: 'Jadwal kapal', message: 'Pelayaran Perdana segera tiba.' })
    }
    if (url === `${config.aiServiceUrl}/api/v1/chat`) {
      assert.equal(new Headers(options.headers).get('X-Internal-Token'), config.aiServiceToken)
      chatCalls++
      if (chatStatus !== 200) return Response.json({ message: 'Layanan uji' }, { status: chatStatus })
      return Response.json({
        reply: 'Jawaban FastAPI tiruan', intent: 'produk_harga', route: 'rag',
        citations: [{ source: 'panduan', section: 'Harga', score: 1 }], escalate_to_admin: false,
      })
    }
    return new Response(null, { status: 503 })
  })

  async function post(path: string, body: unknown, expected: number, token = '') {
    const response = await request(apiUrl + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': token },
      body: JSON.stringify(body),
    })
    const payload = await response.json()
    assert.equal(response.status, expected, `${path} ${JSON.stringify(payload)}`)
    return payload
  }

  const customer = await post('/auth/login', { username: 'Pelanggan', password: 'Pelanggan123' }, 200)
  const admin = await post('/auth/login', { username: 'Admin', password: 'Admin12345' }, 200)
  assert.equal(customer.user.role, 'user')
  assert.equal(admin.user.role, 'admin')

  await post('/queue/sessions/open', {}, 403, customer.token)
  await post('/queue/sessions/open', {}, 201, admin.token)
  const ticket = await post('/queue/tickets', {}, 201, customer.token)
  assert.ok(ticket.data.id)
  const checkEstimate = async () => {
    const response = await request(apiUrl + '/queue/state', { headers: { 'X-Session': customer.token } })
    assert.equal(response.status, 200)
    return (await response.json()).data.mine
  }
  assert.equal((await checkEstimate()).estimateMinutes, 12)
  assert.equal((await checkEstimate()).estimateSource, 'model')
  estimateMinutes = -1
  assert.equal((await checkEstimate()).estimateSource, 'formula')
  const concurrent = await Promise.all(Array.from({ length: 50 }, (_, index) =>
    post('/queue/walkin', { name: `Walk-in ${index + 1}` }, 201, admin.token)))
  assert.deepEqual(concurrent.map(({ data }) => data.number).sort((a, b) => a - b),
    Array.from({ length: 50 }, (_, index) => ticket.data.number + index + 1))

  const { rows: [fish] } = await pool.query("SELECT id, stock FROM fishes WHERE name = 'Tongkol'")
  const order = await post('/orders', {
    payment: 'cod', delivery: 'dermaga', items: [{ fishId: fish.id, kg: 1 }],
  }, 201, customer.token)
  assert.equal(Number(order.data.total), 28000)
  const stock = await pool.query('SELECT stock FROM fishes WHERE id = $1', [fish.id])
  assert.equal(Number(stock.rows[0].stock), Number(fish.stock) - 1)
  await post(`/orders/${order.data.id}/cancel`, {}, 200, customer.token)
  const restored = await pool.query('SELECT stock FROM fishes WHERE id = $1', [fish.id])
  assert.equal(Number(restored.rows[0].stock), Number(fish.stock))


  const chat = (message: string, status = 200) => post('/assistant/chat', { message }, status, customer.token)
  const fastApi = await chat('harga tongkol')
  assert.equal(fastApi.data.reply.content, 'Jawaban FastAPI tiruan')
  assert.equal(fastApi.data.citations.length, 1)

  chatStatus = 502
  const fallback = await chat('harga tongkol')
  assert.match(fallback.data.reply.content, /Tongkol/)
  assert.equal(fallback.data.citations.length, 0)

  chatStatus = 503
  const unconfigured = await chat('harga tongkol')
  assert.match(unconfigured.data.reply.content, /Tongkol/)

  chatStatus = 504
  const complaint = await chat('Saya mau komplain')
  assert.equal(complaint.data.escalateToAdmin, true)
  const notified = await pool.query(
    "SELECT user_id FROM notifications WHERE title LIKE 'Keluhan pelanggan:%' ORDER BY user_id",
  )
  const staff = await pool.query("SELECT id FROM users WHERE role IN ('admin', 'superadmin') ORDER BY id")
  assert.deepEqual(notified.rows.map((row) => row.user_id), staff.rows.map((row) => row.id))

  chatStatus = 401
  const tokenMismatch = await chat('harga tongkol')
  assert.match(tokenMismatch.data.reply.content, /Tongkol/)
  assert.equal(chatCalls, 5)

  await post('/announcements/draft', {}, 403, customer.token)
  const draft = await post('/announcements/draft', {}, 200, admin.token)
  assert.equal(draft.data.title, 'Jadwal kapal')
  assert.equal(draftCalls, 1)
})
