export const PERMISSIONS = [
  'ikan',
  'harga',
  'pelayaran',
  'antrean',
  'pesanan',
  'transaksi',
  'laporan',
  'pengumuman',
  'pengguna',
  'asisten',
  'usaha',
] as const

export type Permission = (typeof PERMISSIONS)[number]
export type Role = 'superadmin' | 'admin' | 'user'

export interface UserRecord {
  id: string
  username: string
  role: Role
  permissions: string[]
  avatar: string
  phone: string
  salt: string
  hash: string
  disabled: boolean
  notificationsSeenAt: string
  createdAt: string
}

export type PublicUser = Omit<UserRecord, 'salt' | 'hash' | 'notificationsSeenAt'>

declare global {
  namespace Express {
    interface Request {
      user?: UserRecord
      sessionToken?: string
    }
  }
}
