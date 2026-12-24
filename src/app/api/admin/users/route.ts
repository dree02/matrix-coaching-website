import { NextResponse } from 'next/server'
import { formatPhoneDisplay, getDb, hashPassword, logAudit, normalizeLoginPhone } from '@/lib/db'
import { grantRelation, type ObjectType, type RelationType } from '@/lib/rebac'
import { requirePermission } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const auth = await requirePermission('manage_users', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const body = await req.json().catch(() => ({}))
  const name = String(body?.name || '').trim()
  const phone = normalizeLoginPhone(body?.phone)
  const password = String(body?.password || '')

  if (!name || name.length < 2) {
    return NextResponse.json({ error: 'Teacher name is required.' }, { status: 400 })
  }
  if (!phone) {
    return NextResponse.json(
      { error: 'Please enter a valid 10-digit Indian mobile number.' },
      { status: 400 }
    )
  }
  if (password.length < 6) {
    return NextResponse.json(
      { error: 'Password must be at least 6 characters.' },
      { status: 400 }
    )
  }

  const db = getDb()
  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)
  if (existing) {
    return NextResponse.json({ error: 'A user with this phone already exists.' }, { status: 409 })
  }

  const userId = `user_${phone.slice(2)}`
  const now = new Date().toISOString()
  db.prepare(
    'INSERT INTO users (id, phone, name, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  ).run(userId, phone, name, hashPassword(password), now)

  if (body?.initialGrant?.objectType && body?.initialGrant?.objectId && body?.initialGrant?.relation) {
    try {
      grantRelation(
        body.initialGrant.objectType as ObjectType,
        String(body.initialGrant.objectId),
        body.initialGrant.relation as RelationType,
        userId
      )
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid initial relation'
      return NextResponse.json({ error: msg }, { status: 400 })
    }
  }

  logAudit({
    actorUserId: auth.user.id,
    actorPhone: auth.user.phone,
    action: 'user_created',
    target: userId,
    details: `${name} (${formatPhoneDisplay(phone)})`
  })

  return NextResponse.json({
    success: true,
    user: { id: userId, phone, displayPhone: formatPhoneDisplay(phone), name, active: true, created_at: now }
  })
}
