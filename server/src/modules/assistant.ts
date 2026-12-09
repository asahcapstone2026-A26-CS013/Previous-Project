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

export type RouteName = 'rag' | 'sop' | 'escalate' | 'ood'

const SUPPORTED_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'deepseek-chat', 'deepseek-reasoner', 'deepseek-flash', 'deepseek-v4-pro']
const CHAT_RATE_WINDOW_MS = 60_000
const CHAT_RATE_MAX = 20
const chatRateBuckets = new Map<string, number[]>()

function enforceChatRateLimit(userId: string): void {
  const now = Date.now()
  const recent = (chatRateBuckets.get(userId) || []).filter((ts) => now - ts < CHAT_RATE_WINDOW_MS)
  if (recent.length >= CHAT_RATE_MAX) {
    throw new HttpError(429, 'Terlalu banyak pertanyaan dalam satu menit. Tunggu sebentar lalu coba lagi.')
  }
  recent.push(now)
  chatRateBuckets.set(userId, recent)
}
const DEFAULT_ASSISTANT: AssistantSettings = {
  name: 'Asisten Lestari',
  avatar: '',
  greeting: 'Halo, saya asisten KM. Karya Lestari. Tanyakan stok, harga, jadwal kapal, antrean, atau cara memesan ikan.',
  instruction: 'Gunakan bahasa Indonesia yang ramah, singkat, dan jelas.',
  apiKey: '',
  model: 'gemini-2.5-flash',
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

function resolveProviderFromModel(model: string): 'gemini' | 'deepseek' {
  return model.startsWith('deepseek') ? 'deepseek' : 'gemini'
}

function maskKey(key: string): string {
  return key ? '••••' + key.slice(-4) : ''
}

export async function loadAssistantSettings(pool: Pool): Promise<AssistantSettings> {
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

async function buildLiveContext(pool: Pool, catalog: CatalogService, queue: QueueService) {
  const [business, fishes, voyages, session] = await Promise.all([
    loadBusiness(pool),
    catalog.listFish(true),
    catalog.listVoyages(true),
    queue.activeSession(),
  ])
  return {
    business: {
      name: business.name,
      address: business.address,
      phone: business.phone,
    },
    fishes: fishes.map((fish) => ({ name: fish.name, price: fish.price, stock: fish.stock })),
    voyages: voyages.map((voyage) => ({
      name: voyage.name,
      status: voyage.status,
      arrival_at: voyage.arrivalAt,
      estimated_tons: voyage.estimatedTons,
    })),
    queue_open: session?.status === 'buka',
  }
}

export async function callAiService<T>(
  aiServiceUrl: string,
  aiServiceToken: string,
  path: string,
  body: unknown,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 35_000)
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (aiServiceToken) headers['X-Internal-Token'] = aiServiceToken

    const response = await fetch(`${aiServiceUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok) {
      const msg = typeof data.message === 'string' && data.message ? data.message : 'Layanan AI sedang bermasalah. Coba lagi nanti.'
      throw new HttpError(response.status >= 400 && response.status < 600 ? response.status : 502, msg)
    }
    return data as T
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

async function escalateComplaintToAdmins(deps: Deps, customerName: string, summary: string): Promise<void> {
  const staff = await deps.pool.query<{ id: string }>(
    `SELECT id FROM users WHERE role IN ('admin', 'superadmin') AND disabled = FALSE`,
  )
  await Promise.all(
    staff.rows.map((row) =>
      deps.notifier.send({
        userId: row.id,
        kind: 'pesanan',
        title: `Keluhan pelanggan: ${customerName}`,
        message: summary,
      }),
    ),
  )
}

const settingsSchema = {
  name: text('Nama asisten', { min: 2, max: 40 }),
  avatar: image('Foto asisten'),
  greeting: text('Kalimat pembuka', { min: 3, max: 400 }),
  instruction: text('Gaya bahasa', { max: 500, required: false }),
  apiKey: text('API key', { min: 8, max: 200, required: false }),
  model: oneOf('Model', SUPPORTED_MODELS),
  thinking: flag('Mode berpikir'),
  enabled: flag('Status'),
}

export function assistantRoutes(
  deps: Deps,
  catalog: CatalogService,
  queue: QueueService,
  aiServiceUrl: string,
  aiServiceToken = '',
): Router {
  const router = Router()
  const { pool, guards } = deps
  const manage = guards.permission('asisten')

  router.get('/assistant/profile', guards.authenticated(), async (_req, res) => {
    const settings = await loadAssistantSettings(pool)
    res.json({ data: { name: settings.name, avatar: settings.avatar, greeting: settings.greeting, enabled: settings.enabled } })
  })

  router.get('/assistant/settings', guards.authenticated(), manage, async (_req, res) => {
    const { apiKey, ...settings } = await loadAssistantSettings(pool)
    res.json({ data: { ...settings, provider: resolveProviderFromModel(settings.model), hasKey: Boolean(apiKey), keyHint: maskKey(apiKey) } })
  })

  router.put('/assistant/settings', guards.authenticated(), manage, async (req, res) => {
    const input = validate(req.body, settingsSchema, true)
    const current = await loadAssistantSettings(pool)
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
    enforceChatRateLimit(user.id)
    const settings = await loadAssistantSettings(pool)
    if (!settings.enabled) throw new HttpError(503, 'Asisten sedang dinonaktifkan.')

    const [liveContext, past] = await Promise.all([
      buildLiveContext(pool, catalog, queue),
      loadHistory(pool, user.id),
    ])

    const aiResponse = await callAiService<{
      reply: string
      intent: Intent
      confidence: number
      route: RouteName
      citations: { source: string; section: string; score: number }[]
      escalate_to_admin: boolean
      complaint_summary: string | null
    }>(aiServiceUrl, aiServiceToken, '/api/v1/chat', {
      message: input.message,
      history: past.slice(-8).map((item) => ({ role: item.role, content: item.content })),
      live_context: liveContext,
      settings: {
        name: settings.name,
        instruction: settings.instruction,
        provider: settings.model.startsWith('deepseek') ? 'deepseek' : 'gemini',
        model: settings.model,
        api_key: settings.apiKey,
        thinking: settings.thinking,
      },
    })

    if (aiResponse.escalate_to_admin) {
      await escalateComplaintToAdmins(deps, user.username, aiResponse.complaint_summary || input.message)
    }

    await saveMessage(pool, user, 'user', input.message, aiResponse.intent)
    const reply = await saveMessage(pool, user, 'assistant', aiResponse.reply, aiResponse.intent)
    res.json({
      data: {
        reply,
        intent: aiResponse.intent,
        route: aiResponse.route,
        citations: aiResponse.citations || [],
        escalateToAdmin: Boolean(aiResponse.escalate_to_admin),
      },
    })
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
