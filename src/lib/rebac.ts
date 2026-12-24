import fs from 'fs'
import path from 'path'
import { getDb } from '@/lib/db'

export type ObjectType = 'organization' | 'branch' | 'test'
export type RelationType = 'admin' | 'teacher' | 'owner' | 'grader' | 'viewer'
export type Permission =
  | 'manage_users'
  | 'manage_relations'
  | 'manage_whatsapp'
  | 'view_audit'
  | 'create_test'
  | 'view'
  | 'grade'
  | 'edit_score'
  | 'edit_key'
  | 'toggle_uploads'
  | 'send_whatsapp'
  | 'delete'

export interface RelationTuple {
  id: number
  object_type: ObjectType
  object_id: string
  relation: RelationType
  subject_type: string
  subject_id: string
  created_at: string
}

export const VALID_RELATIONS: Record<ObjectType, RelationType[]> = {
  organization: ['admin'],
  branch: ['teacher'],
  test: ['owner', 'grader', 'viewer']
}

export function toBranchSlug(branchName?: string | null): string {
  return String(branchName || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function getTestBranchSlug(testId: string): string | null {
  const metaPath = path.join(process.cwd(), 'data', 'tests', path.basename(testId), 'meta.json')
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
      if (meta?.branch) return toBranchSlug(meta.branch)
    } catch {
      // Fallback to index.json below
    }
  }
  const indexPath = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (fs.existsSync(indexPath)) {
    try {
      const list = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as Array<{
        id: string
        branch?: string
      }>
      const found = list.find((t) => t.id === testId)
      if (found?.branch) return toBranchSlug(found.branch)
    } catch {
      return null
    }
  }
  return null
}

function hasDirectTuple(
  userId: string,
  objectType: ObjectType,
  objectId: string,
  relations: RelationType[]
): boolean {
  const db = getDb()
  const placeholders = relations.map(() => '?').join(', ')
  const row = db
    .prepare(
      `SELECT 1 FROM relation_tuples
       WHERE object_type = ? AND object_id = ?
         AND subject_type = 'user' AND subject_id = ?
         AND relation IN (${placeholders})
       LIMIT 1`
    )
    .get(objectType, objectId, userId, ...relations)
  return Boolean(row)
}

export function isOrgAdmin(userId: string): boolean {
  return hasDirectTuple(userId, 'organization', 'matrix', ['admin'])
}

export function getUserBranches(userId: string): string[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT object_id FROM relation_tuples
       WHERE object_type = 'branch' AND relation = 'teacher'
         AND subject_type = 'user' AND subject_id = ?`
    )
    .all(userId) as Array<{ object_id: string }>
  return rows.map((r) => r.object_id)
}

/**
 * Pure Zanzibar-style ReBAC permission check:
 *   organization:matrix#admin -> grants all permissions on all objects.
 *   branch:<slug>#teacher -> grants create_test on branch + view/grade/edit_score/send_whatsapp on tests in branch.
 *   test:<id>#owner -> grants view/grade/edit_score/edit_key/toggle_uploads/send_whatsapp/delete on test.
 *   test:<id>#grader -> grants view/grade/edit_score/send_whatsapp on test.
 *   test:<id>#viewer -> grants view on test.
 */
export function checkPermission(
  userId: string,
  permission: Permission,
  objectType: ObjectType,
  objectId: string,
  branchHint?: string | null
): boolean {
  if (!userId) return false

  // Org admin has full control everywhere
  if (isOrgAdmin(userId)) return true

  if (objectType === 'organization') {
    if (permission === 'create_test') {
      return getUserBranches(userId).length > 0
    }
    return false
  }

  if (objectType === 'branch') {
    const slug = toBranchSlug(objectId)
    if (permission === 'view' || permission === 'create_test') {
      return hasDirectTuple(userId, 'branch', slug, ['teacher'])
    }
    return false
  }

  if (objectType === 'test') {
    if (permission === 'delete' || permission === 'edit_key' || permission === 'toggle_uploads') {
      return hasDirectTuple(userId, 'test', objectId, ['owner'])
    }

    if (permission === 'grade' || permission === 'edit_score' || permission === 'send_whatsapp') {
      if (hasDirectTuple(userId, 'test', objectId, ['owner', 'grader'])) return true
      const branchSlug = branchHint ? toBranchSlug(branchHint) : getTestBranchSlug(objectId)
      if (branchSlug && hasDirectTuple(userId, 'branch', branchSlug, ['teacher'])) return true
      return false
    }

    if (permission === 'view') {
      if (hasDirectTuple(userId, 'test', objectId, ['owner', 'grader', 'viewer'])) return true
      const branchSlug = branchHint ? toBranchSlug(branchHint) : getTestBranchSlug(objectId)
      if (branchSlug && hasDirectTuple(userId, 'branch', branchSlug, ['teacher'])) return true
      return false
    }
  }

  return false
}

export function getTestPermissions(userId: string, testId: string, branchHint?: string | null) {
  return {
    view: checkPermission(userId, 'view', 'test', testId, branchHint),
    grade: checkPermission(userId, 'grade', 'test', testId, branchHint),
    editScore: checkPermission(userId, 'edit_score', 'test', testId, branchHint),
    editKey: checkPermission(userId, 'edit_key', 'test', testId, branchHint),
    toggleUploads: checkPermission(userId, 'toggle_uploads', 'test', testId, branchHint),
    sendWhatsapp: checkPermission(userId, 'send_whatsapp', 'test', testId, branchHint),
    delete: checkPermission(userId, 'delete', 'test', testId, branchHint)
  }
}

export function grantRelation(
  objectType: ObjectType,
  objectId: string,
  relation: RelationType,
  subjectId: string
) {
  const allowed = VALID_RELATIONS[objectType] || []
  if (!allowed.includes(relation)) {
    throw new Error(`Relation '${relation}' is not valid for object type '${objectType}'`)
  }
  const normalizedObjId = objectType === 'branch' ? toBranchSlug(objectId) : objectId.trim()
  const db = getDb()
  db.prepare(
    `INSERT OR IGNORE INTO relation_tuples
      (object_type, object_id, relation, subject_type, subject_id, created_at)
     VALUES (?, ?, ?, 'user', ?, ?)`
  ).run(objectType, normalizedObjId, relation, subjectId, new Date().toISOString())
  return { objectType, objectId: normalizedObjId, relation, subjectId }
}

export function revokeRelationById(tupleId: number): RelationTuple | null {
  const db = getDb()
  const row = db.prepare('SELECT * FROM relation_tuples WHERE id = ?').get(tupleId) as
    | RelationTuple
    | undefined
  if (!row) return null

  if (row.object_type === 'organization' && row.object_id === 'matrix' && row.relation === 'admin') {
    const adminCount = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM relation_tuples
         WHERE object_type = 'organization' AND object_id = 'matrix' AND relation = 'admin'`
      )
      .get() as { cnt: number }
    if (adminCount.cnt <= 1) {
      throw new Error('Cannot remove the last organization admin.')
    }
  }

  db.prepare('DELETE FROM relation_tuples WHERE id = ?').run(tupleId)
  return row
}
