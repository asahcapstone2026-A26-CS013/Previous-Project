const configuredApiUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1'

export const API_BASE_URL = configuredApiUrl.replace(/\/+$/, '')
export const SESSION_STORAGE_KEY = 'kl_session'
export const POLL_INTERVAL_MS = 5000
export const QUEUE_POLL_INTERVAL_MS = 3500
