import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import type { Pool } from 'pg'
import type { ServerConfig } from './config/env.js'
import { HttpError } from './core/errors.js'
import type { Deps } from './core/deps.js'
import { Guards } from './core/guards.js'
import { UserService } from './modules/users.js'
import { Notifier, notificationRoutes } from './modules/notifications.js'
import { authRoutes } from './modules/auth.routes.js'
import { userRoutes } from './modules/users.routes.js'
import { CatalogService, catalogRoutes } from './modules/catalog.js'
import { businessRoutes } from './modules/business.js'
import { QueueService, queueRoutes } from './modules/queue.js'
import { SalesService, salesRoutes } from './modules/sales.js'
import { OrderService, orderRoutes } from './modules/orders.js'
import { assistantRoutes } from './modules/assistant.js'

export function buildApp(pool: Pool, config: ServerConfig) {
  const users = new UserService(pool)
  const notifier = new Notifier(pool)
  const deps: Deps = { pool, users, guards: new Guards(users), notifier }
  const catalog = new CatalogService(pool)
  const queue = new QueueService(pool)
  const sales = new SalesService(pool, catalog, queue)
  const orders = new OrderService(pool, catalog, sales, deps)

  const app = express()
  const allowedOrigins = config.corsOrigin === '*'
    ? '*'
    : config.corsOrigin.split(',').map((origin) => origin.trim()).filter(Boolean)

  app.use(cors({
    origin: allowedOrigins,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  }))
  app.use(express.json({ limit: '12mb' }))

  app.get('/health', (_req, res) => res.json({ status: 'ok' }))

  const api = express.Router()
  api.get('/health', (_req, res) => res.json({ status: 'ok' }))
  api.use(authRoutes(deps))
  api.use(userRoutes(deps))
  api.use(notificationRoutes(deps, notifier, catalog, config.aiServiceUrl, config.aiServiceToken))
  api.use(catalogRoutes(deps, catalog))
  api.use(businessRoutes(deps))
  api.use(queueRoutes(deps, queue, config.aiServiceUrl, config.aiServiceToken))
  api.use(salesRoutes(deps, sales))
  api.use(orderRoutes(deps, orders))
  api.use(assistantRoutes(deps, catalog, queue, config.aiServiceUrl, config.aiServiceToken))
  app.use('/api/v1', api)

  app.use((_req, res) => {
    res.status(404).json({ message: 'Alamat API tidak ditemukan.' })
  })

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ message: error.message })
      return
    }

    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ message: 'Format data tidak valid.' })
      return
    }

    console.error('Kesalahan server:', error)
    res.status(500).json({ message: 'Terjadi kesalahan pada server. Silakan coba lagi.' })
  }
  app.use(errorHandler)

  return app
}
