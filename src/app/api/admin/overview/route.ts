import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { formatPhoneDisplay, getDb } from '@/lib/db'
import { requirePermission } from '@/lib/session'
import { getWhatsAppStatus } from '@/lib/whatsapp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('manage_users', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse

  const db = getDb()
  const users = (
    db
      .prepare('SELECT id, phone, name, active, created_at FROM users ORDER BY created_at DESC')
      .all() as Array<{ id: string; phone: string; name: string; active: number; created_at: string }>
  ).map((u) => ({
    ...u,
    displayPhone: formatPhoneDisplay(u.phone),
    active: Boolean(u.active)
  }))

  const tuples = db
    .prepare('SELECT * FROM relation_tuples ORDER BY object_type, object_id, relation')
    .all()

  const auditLogs = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100')
    .all()

  let tests: Array<{ id: string; title: string; branch: string; studentsCount: number }> = []
  const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (fs.existsSync(indexFile)) {
    try {
      tests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
    } catch {
      tests = []
    }
  }

  return NextResponse.json({
    users,
    tuples,
    auditLogs,
    tests,
    branches: [
      { id: 'shalimar-garden', name: 'Shalimar Garden' },
      { id: 'dilshad-garden', name: 'Dilshad Garden' },
      { id: 'sahibabad-shalimar-garden', name: 'Sahibabad / Shalimar Garden' }
    ],
    waStatus: getWhatsAppStatus()
  })
}
