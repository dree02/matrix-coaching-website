import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { formatDisplayPhone, normalizeWhatsAppDigits } from '@/lib/whatsapp'
import {
  computeAverageScore,
  parseAndNormalizeScore,
  removeTestFromIndex,
  syncTestInIndex
} from '@/lib/test-stats'
import { getTestPermissions } from '@/lib/rebac'
import { requirePermission } from '@/lib/session'
import { logAudit } from '@/lib/db'

const dataDir = path.join(process.cwd(), 'data', 'tests')

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const auth = await requirePermission('view', 'test', id)
    if (auth.errorResponse) return auth.errorResponse

    const testFolder = path.join(dataDir, id)
    const metaFile = path.join(testFolder, 'meta.json')
    const keyFile = path.join(testFolder, 'answer_key.json')

    if (!fs.existsSync(metaFile)) {
      return NextResponse.json({ error: 'Test not found' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8'))
    let answerKey = null
    if (fs.existsSync(keyFile)) {
      try {
        answerKey = JSON.parse(fs.readFileSync(keyFile, 'utf-8'))
      } catch (e) {
        console.error('Error parsing answer key:', e)
      }
    }

    const permissions =
      auth.user.isAdmin || auth.user.isDemoBypass
        ? {
            view: true,
            grade: true,
            editScore: true,
            editKey: true,
            toggleUploads: true,
            sendWhatsapp: true,
            delete: true
          }
        : getTestPermissions(auth.user.id, id, meta.branch)

    return NextResponse.json({ test: meta, answerKey, permissions })
  } catch (error) {
    console.error('Error fetching test:', error)
    return NextResponse.json({ error: 'Failed to fetch test' }, { status: 500 })
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const body = await req.json()
    const testFolder = path.join(dataDir, id)
    const metaFile = path.join(testFolder, 'meta.json')

    const requiredPerm =
      body.studentUpdate?.score !== undefined
        ? 'edit_score'
        : typeof body.submissionsOpen === 'boolean'
          ? 'toggle_uploads'
          : body.whatsappStatusUpdate
            ? 'send_whatsapp'
            : 'grade'

    const auth = await requirePermission(requiredPerm, 'test', id)
    if (auth.errorResponse) return auth.errorResponse

    if (!fs.existsSync(metaFile)) {
      return NextResponse.json({ error: 'Test not found' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8'))

    // Allow updating student phone/name or status
    if (body.students) {
      meta.students = body.students
    }
    if (body.studentUpdate) {
      const { studentId, phone, name, score } = body.studentUpdate
      if (phone !== undefined && phone !== '' && !normalizeWhatsAppDigits(phone)) {
        return NextResponse.json(
          { error: 'Please enter a valid 10-digit Indian mobile number (center numbers are blocked).' },
          { status: 400 }
        )
      }
      let normalizedScore: string | null | undefined = undefined
      if (score !== undefined) {
        normalizedScore = parseAndNormalizeScore(String(score), Number(meta.totalMarks) || 0)
        if (!normalizedScore) {
          return NextResponse.json(
            { error: `Invalid score. Enter a number from 0 to ${meta.totalMarks || 100} (e.g. 38.5/${meta.totalMarks || 80}).` },
            { status: 400 }
          )
        }
      }
      meta.students = meta.students.map((s: any) => {
        if (s.id === studentId) {
          const formattedPhone = phone !== undefined ? formatDisplayPhone(phone) : s.phone
          const hasValidPhone = Boolean(formattedPhone)
          return {
            ...s,
            phone: formattedPhone,
            phoneStatus: hasValidPhone ? 'verified' : 'missing',
            whatsappStatus:
              s.whatsappStatus === 'sent'
                ? 'sent'
                : hasValidPhone
                  ? 'ready'
                  : 'missing_phone',
            name: name !== undefined ? String(name).trim() || s.name : s.name,
            score: normalizedScore !== undefined ? normalizedScore : s.score,
            status: normalizedScore !== undefined ? 'graded' : s.status,
            scoreOverridden: normalizedScore !== undefined ? true : s.scoreOverridden
          }
        }
        return s
      })
      if (normalizedScore !== undefined) {
        logAudit({
          actorUserId: auth.user.id,
          actorPhone: auth.user.phone,
          action: 'score_override',
          target: `test:${id}/${studentId}`,
          details: normalizedScore
        })
      }
    }
    if (body.deleteStudentId) {
      const target = (meta.students || []).find((s: any) => s.id === body.deleteStudentId)
      if (target?.submissionFile) {
        const subPath = path.join(testFolder, 'submissions', path.basename(target.submissionFile))
        fs.rmSync(subPath, { force: true })
      }
      meta.students = (meta.students || []).filter((s: any) => s.id !== body.deleteStudentId)
      logAudit({
        actorUserId: auth.user.id,
        actorPhone: auth.user.phone,
        action: 'student_deleted',
        target: `test:${id}/${body.deleteStudentId}`,
        details: target?.name || ''
      })
    }
    if (body.whatsappStatusUpdate) {
      const { studentId, status } = body.whatsappStatusUpdate
      meta.students = meta.students.map((s: any) => {
        if (s.id === studentId) {
          return { ...s, whatsappStatus: status }
        }
        return s
      })
    }
    if (typeof body.submissionsOpen === 'boolean') {
      meta.submissionsOpen = body.submissionsOpen
    }

    meta.studentsCount = (meta.students || []).length
    meta.averageScore = computeAverageScore(meta.students || [], Number(meta.totalMarks) || 0)
    fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2))
    syncTestInIndex({
      id: meta.id || id,
      status: meta.status,
      totalMarks: meta.totalMarks,
      students: meta.students
    })
    return NextResponse.json({ success: true, test: meta })
  } catch (error) {
    console.error('Error updating test:', error)
    return NextResponse.json({ error: 'Failed to update test' }, { status: 500 })
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const safeId = path.basename(params.id)
    const auth = await requirePermission('delete', 'test', safeId)
    if (auth.errorResponse) return auth.errorResponse

    const testFolder = path.join(dataDir, safeId)
    const publicFolder = path.join(process.cwd(), 'public', 'tests', safeId)

    if (!fs.existsSync(testFolder)) {
      return NextResponse.json({ error: 'Test not found' }, { status: 404 })
    }

    fs.rmSync(testFolder, { recursive: true, force: true })
    fs.rmSync(publicFolder, { recursive: true, force: true })
    removeTestFromIndex(safeId)
    logAudit({
      actorUserId: auth.user.id,
      actorPhone: auth.user.phone,
      action: 'test_deleted',
      target: `test:${safeId}`
    })

    return NextResponse.json({ success: true, deletedId: safeId })
  } catch (error) {
    console.error('Error deleting test:', error)
    return NextResponse.json({ error: 'Failed to delete test' }, { status: 500 })
  }
}
