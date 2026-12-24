import { NextResponse } from 'next/server'
import { getDb, hashPassword, logAudit } from '@/lib/db'
import { requirePermission } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(req: Request, { params }: { params: { userId: string } }) {
  const auth = await requirePermission('manage_users', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const { userId } = params
  const body = await req.json().catch(() => ({}))
  const db = getDb()

  const user = db.prepare('SELECT id, phone, name, active FROM users WHERE id = ?').get(userId) as
    | { id: string; phone: string; name: string; active: number }
    | undefined
  if (!user) {
    return NextResponse.json({ error: 'User not found.' }, { status: 404 })
  }

  if (typeof body?.active === 'boolean') {
    if (!body.active && userId === auth.user.id) {
      return NextResponse.json({ error: 'You cannot disable your own admin account.' }, { status: 400 })
    }
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, userId)
    if (!body.active) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
    }
    logAudit({
      actorUserId: auth.user.id,
      actorPhone: auth.user.phone,
      action: body.active ? 'user_enabled' : 'user_disabled',
      target: userId
    })
  }

  if (typeof body?.name === 'string' && body.name.trim().length >= 2) {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(body.name.trim(), userId)
  }

  if (typeof body?.newPassword === 'string' && body.newPassword.length > 0) {
    if (body.newPassword.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters.' },
        { status: 400 }
      )
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(body.newPassword),
      userId
    )
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
    logAudit({
      actorUserId: auth.user.id,
      actorPhone: auth.user.phone,
      action: 'admin_password_reset',
      target: userId
    })
  }

  return NextResponse.json({ success: true })
}

export async function DELETE(_req: Request, { params }: { params: { userId: string } }) {
  const auth = await requirePermission('manage_users', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const { userId } = params
  if (userId === auth.user.id) {
    return NextResponse.json({ error: 'You cannot delete your own admin account.' }, { status: 400 })
  }

  const db = getDb()
  const adminTuple = db
    .prepare(
      `SELECT 1 FROM relation_tuples
       WHERE object_type = 'organization' AND object_id = 'matrix'
         AND relation = 'admin' AND subject_id = ?`
    )
    .get(userId)
  if (adminTuple) {
    const adminCount = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM relation_tuples
         WHERE object_type = 'organization' AND object_id = 'matrix' AND relation = 'admin'`
      )
      .get() as { cnt: number }
    if (adminCount.cnt <= 1) {
      return NextResponse.json({ error: 'Cannot delete the last organization admin.' }, { status: 400 })
    }
  }

  db.prepare('DELETE FROM relation_tuples WHERE subject_type = ? AND subject_id = ?').run(
    'user',
    userId
  )
  db.prepare('DELETE FROM users WHERE id = ?').run(userId)
  logAudit({
    actorUserId: auth.user.id,
    actorPhone: auth.user.phone,
    action: 'user_deleted',
    target: userId
  })

  return NextResponse.json({ success: true })
}
