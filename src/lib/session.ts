import crypto from 'crypto'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { formatPhoneDisplay, getDb, hasAnyUser, sha256 } from '@/lib/db'
import { checkPermission, getUserBranches, isOrgAdmin, type ObjectType, type Permission } from '@/lib/rebac'
import { isAuthEnabled, TEACHER_COOKIE_NAME, verifySessionCookieValue } from '@/lib/auth'

export interface SessionUser {
  id: string
  phone: string
  displayPhone: string
  name: string
  isAdmin: boolean
  branches: string[]
  isDemoBypass?: boolean
}

const SESSION_DAYS = 7

export function isPortalAuthRequired(): boolean {
  if (process.env.ADMIN_PHONE && process.env.ADMIN_PHONE.trim()) return true
  if (isAuthEnabled()) return true
  return hasAnyUser()
}

export function createUserSession(userId: string): { rawToken: string; expiresAt: Date } {
  const db = getDb()
  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = sha256(rawToken)
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt.toISOString(), new Date().toISOString())

  return { rawToken, expiresAt }
}

export function deleteSessionByRawToken(rawToken?: string | null) {
  if (!rawToken) return
  const db = getDb()
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(rawToken))
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieVal = cookies().get(TEACHER_COOKIE_NAME)?.value

  // Local dev convenience mode when neither ADMIN_PHONE, TEACHER_PASSCODE, nor DB users exist
  if (!isPortalAuthRequired()) {
    return {
      id: 'local_admin',
      phone: '',
      displayPhone: 'Local Mode',
      name: 'Local Admin',
      isAdmin: true,
      branches: ['shalimar-garden', 'dilshad-garden'],
      isDemoBypass: true
    }
  }

  if (!cookieVal) return null

  // Legacy TEACHER_PASSCODE break-glass login support
  if (isAuthEnabled() && (await verifySessionCookieValue(cookieVal))) {
    return {
      id: 'passcode_admin',
      phone: '',
      displayPhone: 'Passcode',
      name: 'Admin (Passcode)',
      isAdmin: true,
      branches: []
    }
  }

  const db = getDb()
  const tokenHash = sha256(cookieVal)
  const row = db
    .prepare(
      `SELECT u.id, u.phone, u.name, u.active, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | { id: string; phone: string; name: string; active: number; expires_at: string }
    | undefined

  if (!row || !row.active) return null
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash)
    return null
  }

  return {
    id: row.id,
    phone: row.phone,
    displayPhone: formatPhoneDisplay(row.phone),
    name: row.name,
    isAdmin: isOrgAdmin(row.id),
    branches: getUserBranches(row.id)
  }
}

export async function requireUser(): Promise<
  { user: SessionUser; errorResponse: null } | { user: null; errorResponse: NextResponse }
> {
  const user = await getCurrentUser()
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
    }
  }
  return { user, errorResponse: null }
}

export async function requirePermission(
  permission: Permission,
  objectType: ObjectType,
  objectId: string,
  branchHint?: string | null
): Promise<
  { user: SessionUser; errorResponse: null } | { user: null; errorResponse: NextResponse }
> {
  const auth = await requireUser()
  if (auth.errorResponse) return auth
  if (auth.user.isDemoBypass || auth.user.isAdmin) return auth

  const allowed = checkPermission(auth.user.id, permission, objectType, objectId, branchHint)
  if (!allowed) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: `Forbidden: missing '${permission}' permission on ${objectType}:${objectId}.` },
        { status: 403 }
      )
    }
  }
  return auth
}
