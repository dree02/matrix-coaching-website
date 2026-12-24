import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import Database from 'better-sqlite3'

const DB_PATH = path.join(process.cwd(), 'data', 'matrix.sqlite')
const BLACKLISTED_PHONES = new Set(['9212355118', '9212355119'])

const globalForDb = globalThis as unknown as {
  __matrixDb?: Database.Database
  __matrixDbSeeded?: boolean
}

export function normalizeLoginPhone(raw?: string | null): string | null {
  let digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2)
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1)
  }
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  if (BLACKLISTED_PHONES.has(digits)) return null
  return `91${digits}`
}

export function formatPhoneDisplay(phone91: string): string {
  const digits = phone91.startsWith('91') && phone91.length === 12 ? phone91.slice(2) : phone91
  return `+91 ${digits}`
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hexHash] = parts
  try {
    const derived = crypto.scryptSync(password, salt, 64)
    const expected = Buffer.from(hexHash, 'hex')
    if (derived.length !== expected.length) return false
    return crypto.timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function hashOtp(phone91: string, code: string): string {
  const secret = (process.env.TEACHER_SESSION_SECRET || 'matrix-academy-portal-v1').trim()
  return sha256(`${phone91}:${code}:${secret}`)
}

function initSchema(db: Database.Database) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      phone TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (phone, purpose)
    );

    CREATE TABLE IF NOT EXISTS relation_tuples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      object_type TEXT NOT NULL,
      object_id TEXT NOT NULL,
      relation TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(object_type, object_id, relation, subject_type, subject_id)
    );

    CREATE INDEX IF NOT EXISTS idx_tuples_subject
      ON relation_tuples(subject_type, subject_id);

    CREATE INDEX IF NOT EXISTS idx_tuples_object
      ON relation_tuples(object_type, object_id, relation);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT,
      actor_phone TEXT,
      action TEXT NOT NULL,
      target TEXT,
      details TEXT,
      created_at TEXT NOT NULL
    );
  `)
}

function ensureAdminSeeded(db: Database.Database) {
  const adminPhoneRaw = process.env.ADMIN_PHONE
  const adminPhone = normalizeLoginPhone(adminPhoneRaw)
  if (!adminPhone) return

  const adminName = (process.env.ADMIN_NAME || 'Admin').trim()
  const adminPassword = (process.env.ADMIN_INITIAL_PASSWORD || '').trim()
  const adminId = `user_${adminPhone.slice(2)}`
  const now = new Date().toISOString()

  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(adminPhone) as
    | { id: string }
    | undefined

  if (!existing && adminPassword) {
    db.prepare(
      'INSERT INTO users (id, phone, name, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    ).run(adminId, adminPhone, adminName, hashPassword(adminPassword), now)
  }

  const targetUser = db.prepare('SELECT id FROM users WHERE phone = ?').get(adminPhone) as
    | { id: string }
    | undefined

  if (targetUser) {
    db.prepare(
      `INSERT OR IGNORE INTO relation_tuples
        (object_type, object_id, relation, subject_type, subject_id, created_at)
       VALUES ('organization', 'matrix', 'admin', 'user', ?, ?)`
    ).run(targetUser.id, now)
  }
}

export function getDb(): Database.Database {
  if (!globalForDb.__matrixDb) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
    const db = new Database(DB_PATH)
    initSchema(db)
    globalForDb.__matrixDb = db
  }
  if (!globalForDb.__matrixDbSeeded) {
    ensureAdminSeeded(globalForDb.__matrixDb)
    globalForDb.__matrixDbSeeded = true
  }
  return globalForDb.__matrixDb
}

export function logAudit(entry: {
  actorUserId?: string | null
  actorPhone?: string | null
  action: string
  target?: string | null
  details?: string | null
}) {
  try {
    const db = getDb()
    db.prepare(
      `INSERT INTO audit_logs (actor_user_id, actor_phone, action, target, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      entry.actorUserId || null,
      entry.actorPhone || null,
      entry.action,
      entry.target || null,
      entry.details || null,
      new Date().toISOString()
    )
  } catch (e) {
    console.error('Failed writing audit log:', e)
  }
}

export function hasAnyUser(): boolean {
  const db = getDb()
  const row = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE active = 1').get() as {
    cnt: number
  }
  return row.cnt > 0
}
