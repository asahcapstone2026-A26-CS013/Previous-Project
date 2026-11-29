import { Router } from 'express'
import type { Pool } from 'pg'
import type { Deps } from '../core/deps.js'
import { badRequest, HttpError, notFound } from '../core/errors.js'
import { requireUser } from '../core/guards.js'
import { newId } from '../core/security.js'
import { flag, image, oneOf, text, validate } from '../core/validation.js'
import { toIsoString } from '../db/pool.js'
import { loadBusiness } from './business.js'
import type { CatalogService } from './catalog.js'
import type { QueueService } from './queue.js'

export type Intent = 'produk_harga' | 'jadwal_lokasi' | 'antrean_pemesanan' | 'keluhan' | 'luar_konteks'

interface AssistantSettings {
  name: string
  avatar: string
  greeting: string
  instruction: string
  apiKey: string
  model: string
  thinking: boolean
  enabled: boolean
}

interface ChatRecord {
  id: string
  userId: string
  username: string
  role: 'user' | 'assistant'
  content: string
  intent: Intent | ''
  at: string
}

const DEFAULT_ASSISTANT: AssistantSettings = {
  name: 'Asisten Lestari',
  avatar: '',
  greeting: 'Halo, saya asisten KM. Karya Lestari. Tanyakan stok, harga, jadwal kapal, antrean, atau cara memesan ikan.',
  instruction: 'Gunakan bahasa Indonesia yang ramah, singkat, dan jelas.',
  apiKey: '',
  model: 'deepseek-flash',
  thinking: false,
  enabled: true,
}

const intentRules: { intent: Intent; words: string[] }[] = [
  { intent: 'keluhan', words: ['keluh', 'kecewa', 'komplain', 'complain', 'lambat', 'tidak puas', 'rusak', 'busuk', 'tidak segar', 'salah', 'protes', 'marah'] },
  { intent: 'antrean_pemesanan', words: ['antre', 'antri', 'nomor', 'pesan', 'order', 'pre-order', 'preorder', 'cod', 'transfer', 'bayar', 'beli', 'booking'] },
  { intent: 'jadwal_lokasi', words: ['jadwal', 'kapal', 'tiba', 'datang', 'lokasi', 'alamat', 'dermaga', 'peta', 'maps', 'rute', 'kapan', 'buka'] },
  { intent: 'produk_harga', words: ['harga', 'stok', 'stock', 'ikan', 'kg', 'berapa', 'jenis', 'tersedia', 'katalog', 'murah', 'segar'] },
]

function classifyIntent(message: string): Intent {
  const lower = message.toLowerCase()
  return intentRules.find((rule) => rule.words.some((word) => lower.includes(word)))?.intent ?? 'luar_konteks'
}

function maskKey(key: string): string {
  return key ? '••••' + key.slice(-4) : ''
}

async function loadSettings(pool: Pool): Promise<AssistantSettings> {
  const result = await pool.query<{
    name: string
    avatar: string
    greeting: string
    instruction: string
    api_key: string
    model: string
    thinking: boolean
    enabled: boolean
  }>('SELECT name, avatar, greeting, instruction, api_key, model, thinking, enabled FROM assistant_settings WHERE id = 1')
  const row = result.rows[0]
  return row ? {
    name: row.name,
    avatar: row.avatar,
    greeting: row.greeting,
    instruction: row.instruction,
    apiKey: row.api_key,
    model: row.model,
    thinking: row.thinking,
    enabled: row.enabled,
  } : { ...DEFAULT_ASSISTANT }
}

async function loadHistory(pool: Pool, userId: string): Promise<ChatRecord[]> {
  const result = await pool.query<{
    id: string
    user_id: string
    username: string
    role: 'user' | 'assistant'
    content: string
    intent: Intent | ''
    created_at: Date | string
  }>(
    `SELECT id, user_id, username, role, content, intent, created_at
     FROM chat_messages WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
    [userId],
  )
  return result.rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    username: row.username,
    role: row.role,
    content: row.content,
    intent: row.intent,
    at: toIsoString(row.created_at),
  }))
}

async function saveMessage(
  pool: Pool,
  user: { id: string; username: string },
  role: ChatRecord['role'],
  content: string,
  intent: Intent,
): Promise<ChatRecord> {
  const id = newId()
  const result = await pool.query<{ created_at: Date | string }>(
    `INSERT INTO chat_messages (id, user_id, username, role, content, intent)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING created_at`,
    [id, user.id, user.username, role, content, intent],
  )
  return { id, userId: user.id, username: user.username, role, content, intent, at: toIsoString(result.rows[0].created_at) }
}

async function buildContext(pool: Pool, catalog: CatalogService, queue: QueueService): Promise<string> {
  const [business, fishes, voyages, session] = await Promise.all([
    loadBusiness(pool),
    catalog.listFish(true),
    catalog.listVoyages(true),
    queue.activeSession(),
  ])
  const lines = [
    `Usaha: ${business.name}. Alamat dermaga: ${business.address}. Telepon: ${business.phone}.`,
    'Daftar ikan (harga acuan per kg dan stok tersisa saat ini):',
    ...(fishes.length
      ? fishes.map((fish) => `- ${fish.name}: Rp ${fish.price.toLocaleString('id-ID')}/kg, stok ${fish.stock} kg`)
      : ['- Belum ada data ikan.']),
    'Jadwal kapal:',
    ...(voyages.length
      ? voyages.map((voyage) => `- ${voyage.name}, status ${voyage.status}, perkiraan tiba ${voyage.arrivalAt}, estimasi tangkapan ${voyage.estimatedTons} ton`)
      : ['- Belum ada jadwal kapal.']),
    `Antrean: ${session?.status === 'buka' ? 'sesi sedang dibuka' : 'sesi sedang ditutup'}.`,
    'Cara antre: login, buka menu Antrean, tekan Ambil Nomor saat sesi dibuka. Nomor urut berdasarkan waktu server (first come first served).',
    'Cara pre-order: buka menu Katalog, pilih jenis ikan dan berat, pilih metode ambil di dermaga atau antar, pilih bayar COD atau transfer. Pesanan melebihi stok ditolak. Admin akan mengonfirmasi atau menolak.',
  ]
  return lines.join('\n')
}

async function callModel(
  apiUrl: string,
  settings: AssistantSettings,
  messages: { role: string; content: string }[],
): Promise<string> {
  if (!settings.apiKey) throw new HttpError(503, 'Asisten belum dikonfigurasi. Admin perlu mengisi API key.')

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 40000)
  try {
    const body: Record<string, unknown> = {
      model: settings.model,
      messages,
      stream: false,
      thinking: { type: settings.thinking ? 'enabled' : 'disabled' },
    }
    if (settings.thinking) body.reasoning_effort = 'high'

    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.apiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (response.status === 401) throw new HttpError(502, 'API key asisten tidak valid. Hubungi admin.')
    if (response.status === 402 || response.status === 429) throw new HttpError(502, 'Kuota layanan AI sedang habis atau penuh. Coba lagi nanti.')
    if (!response.ok) throw new HttpError(502, 'Layanan AI sedang bermasalah. Coba lagi nanti.')

    const data = await response.json() as { choices?: { message?: { content?: unknown } }[] }
    const content = data.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      throw new HttpError(502, 'Layanan AI tidak memberikan jawaban. Coba lagi.')
    }
    return content.trim()
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error instanceof Error && error.name === 'AbortError') {
      throw new HttpError(504, 'Layanan AI terlalu lama merespons. Coba lagi.')
    }
    throw new HttpError(502, 'Layanan AI tidak dapat dihubungi. Fitur lain tetap berjalan.')
  } finally {
    clearTimeout(timer)
  }
}

const settingsSchema = {
  name: text('Nama asisten', { min: 2, max: 40 }),
  avatar: image('Foto asisten'),
  greeting: text('Kalimat pembuka', { min: 3, max: 400 }),
  instruction: text('Gaya bahasa', { max: 500, required: false }),
  apiKey: text('API key', { min: 8, max: 200, required: false }),
  model: oneOf('Model', ['deepseek-flash', 'deepseek-v4-pro']),
  thinking: flag('Mode berpikir'),
  enabled: flag('Status'),
}

export function assistantRoutes(
  deps: Deps,
  catalog: CatalogService,
  queue: QueueService,
  aiApiUrl: string,
): Router {
  const router = Router()
  const { pool, guards } = deps
  const manage = guards.permission('asisten')

  router.get('/assistant/profile', guards.authenticated(), async (_req, res) => {
    const settings = await loadSettings(pool)
    res.json({ data: { name: settings.name, avatar: settings.avatar, greeting: settings.greeting, enabled: settings.enabled } })
  })

  router.get('/assistant/settings', guards.authenticated(), manage, async (_req, res) => {
    const { apiKey, ...settings } = await loadSettings(pool)
    res.json({ data: { ...settings, hasKey: Boolean(apiKey), keyHint: maskKey(apiKey) } })
  })

  router.put('/assistant/settings', guards.authenticated(), manage, async (req, res) => {
    const input = validate(req.body, settingsSchema, true)
    const current = await loadSettings(pool)
    const apiKey = input.apiKey || current.apiKey
    const next = { ...current, ...input, apiKey }
    await pool.query(
      `INSERT INTO assistant_settings (id, name, avatar, greeting, instruction, api_key, model, thinking, enabled, updated_at)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, avatar = EXCLUDED.avatar, greeting = EXCLUDED.greeting,
         instruction = EXCLUDED.instruction, api_key = EXCLUDED.api_key, model = EXCLUDED.model,
         thinking = EXCLUDED.thinking, enabled = EXCLUDED.enabled, updated_at = NOW()`,
      [next.name, next.avatar, next.greeting, next.instruction, next.apiKey, next.model, next.thinking, next.enabled],
    )
    const { apiKey: savedKey, ...settings } = next
    res.json({ data: { ...settings, hasKey: Boolean(savedKey), keyHint: maskKey(savedKey) } })
  })

  router.delete('/assistant/settings/key', guards.authenticated(), manage, async (_req, res) => {
    await pool.query('UPDATE assistant_settings SET api_key = \'\', updated_at = NOW() WHERE id = 1')
    res.json({ ok: true })
  })

  router.post('/assistant/chat', guards.authenticated(), async (req, res) => {
    const input = validate(req.body, { message: text('Pesan', { min: 1, max: 500 }) })
    if (!/[\p{L}\p{N}]/u.test(input.message)) throw badRequest('Tulis pertanyaan dengan huruf atau angka.')

    const user = requireUser(req)
    const settings = await loadSettings(pool)
    if (!settings.enabled) throw new HttpError(503, 'Asisten sedang dinonaktifkan.')
    const intent = classifyIntent(input.message)
    const context = await buildContext(pool, catalog, queue)
    const past = (await loadHistory(pool, user.id)).slice(-8)
    const system = [
      `Kamu adalah ${settings.name}, asisten pelanggan resmi usaha ikan segar KM. Karya Lestari di Sibolga.`,
      settings.instruction,
      'Jawab hanya berdasarkan DATA USAHA di bawah. Jangan mengarang harga, stok, jadwal, atau informasi lain. Jika informasi tidak ada, katakan tidak tahu dan arahkan pelanggan menghubungi admin lewat nomor telepon usaha.',
      'Jika pertanyaan tidak berkaitan dengan usaha ikan segar ini, tolak dengan sopan dalam satu atau dua kalimat dan tawarkan bantuan seputar ikan, antrean, jadwal, atau pemesanan.',
      'Jika pelanggan menyampaikan keluhan, minta maaf dengan tulus, ringkas masalahnya, dan sampaikan bahwa keluhan diteruskan ke admin.',
      `Intent terdeteksi: ${intent}.`,
      `DATA USAHA:\n${context}`,
    ].join('\n\n')
    const messages = [
      { role: 'system', content: system },
      ...past.map((item) => ({ role: item.role, content: item.content })),
      { role: 'user', content: input.message },
    ]
    const replyText = await callModel(aiApiUrl, settings, messages)
    await saveMessage(pool, user, 'user', input.message, intent)
    const reply = await saveMessage(pool, user, 'assistant', replyText, intent)
    res.json({ data: { reply, intent } })
  })

  router.get('/assistant/history', guards.authenticated(), async (req, res) => {
    res.json({ data: await loadHistory(pool, requireUser(req).id) })
  })

  router.delete('/assistant/history', guards.authenticated(), async (req, res) => {
    await pool.query('DELETE FROM chat_messages WHERE user_id = $1', [requireUser(req).id])
    res.json({ ok: true })
  })

  router.get('/assistant/conversations', guards.authenticated(), manage, async (_req, res) => {
    const result = await pool.query<{
      user_id: string
      username: string
      count: string
      last_at: Date | string
      intents: Record<string, number> | null
    }>(
      `SELECT user_id, (ARRAY_AGG(username ORDER BY created_at DESC))[1] AS username,
        COUNT(*)::text AS count, MAX(created_at) AS last_at,
        (SELECT COALESCE(JSONB_OBJECT_AGG(intent, intent_count), '{}'::jsonb)
         FROM (
           SELECT intent, COUNT(*)::integer AS intent_count FROM chat_messages AS history
           WHERE history.user_id = messages.user_id AND role = 'user' AND intent <> ''
           GROUP BY intent
         ) AS counts) AS intents
       FROM chat_messages AS messages
       GROUP BY user_id ORDER BY MAX(created_at) DESC`,
    )
    const data = result.rows.map((row) => ({
      userId: row.user_id,
      username: row.username,
      count: Number(row.count),
      lastAt: toIsoString(row.last_at),
      intents: row.intents || {},
    }))
    res.json({ data })
  })

  router.get('/assistant/conversations/:userId', guards.authenticated(), manage, async (req, res) => {
    const userId = String(req.params.userId)
    const exists = await pool.query('SELECT 1 FROM users WHERE id = $1', [userId])
    if (exists.rowCount === 0) throw notFound('Pengguna tidak ditemukan.')
    res.json({ data: await loadHistory(pool, userId) })
  })

  router.delete('/assistant/conversations/:userId', guards.authenticated(), manage, async (req, res) => {
    await pool.query('DELETE FROM chat_messages WHERE user_id = $1', [String(req.params.userId)])
    res.json({ ok: true })
  })

  return router
}
