import { NextResponse } from 'next/server'
import { getDb, logAudit } from '@/lib/db'
import { grantRelation, revokeRelationById, type ObjectType, type RelationType } from '@/lib/rebac'
import { requirePermission } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const auth = await requirePermission('manage_relations', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const body = await req.json().catch(() => ({}))
  const objectType = String(body?.objectType || '') as ObjectType
  const objectId = String(body?.objectId || '').trim()
  const relation = String(body?.relation || '') as RelationType
  const subjectId = String(body?.subjectId || '').trim()

  if (!['organization', 'branch', 'test'].includes(objectType) || !objectId || !subjectId) {
    return NextResponse.json({ error: 'Missing required tuple fields.' }, { status: 400 })
  }

  const db = getDb()
  const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(subjectId)
  if (!userExists) {
    return NextResponse.json({ error: 'Target user not found.' }, { status: 404 })
  }

  try {
    const tuple = grantRelation(objectType, objectId, relation, subjectId)
    logAudit({
      actorUserId: auth.user.id,
      actorPhone: auth.user.phone,
      action: 'tuple_granted',
      target: `${tuple.objectType}:${tuple.objectId}#${tuple.relation}`,
      details: `subject=${subjectId}`
    })
    return NextResponse.json({ success: true, tuple })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed granting relation'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}

export async function DELETE(req: Request) {
  const auth = await requirePermission('manage_relations', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const body = await req.json().catch(() => ({}))
  const tupleId = Number(body?.id)
  if (!Number.isFinite(tupleId) || tupleId <= 0) {
    return NextResponse.json({ error: 'Valid tuple id is required.' }, { status: 400 })
  }

  try {
    const removed = revokeRelationById(tupleId)
    if (!removed) {
      return NextResponse.json({ error: 'Tuple not found.' }, { status: 404 })
    }
    logAudit({
      actorUserId: auth.user.id,
      actorPhone: auth.user.phone,
      action: 'tuple_revoked',
      target: `${removed.object_type}:${removed.object_id}#${removed.relation}`,
      details: `subject=${removed.subject_id}`
    })
    return NextResponse.json({ success: true, removed })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed revoking relation'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
