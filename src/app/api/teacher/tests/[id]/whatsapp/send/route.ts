import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import {
  getWhatsAppStatus,
  normalizeWhatsAppDigits,
  sendStudentPdfViaWhatsApp,
  startBatchWhatsAppDispatch
} from '@/lib/whatsapp'
import { requirePermission } from '@/lib/session'
import { logAudit } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const auth = await requirePermission('send_whatsapp', 'test', id)
    if (auth.errorResponse) return auth.errorResponse

    const body = await req.json().catch(() => ({}))
    const waStatus = getWhatsAppStatus()

    if (waStatus.status !== 'connected') {
      return NextResponse.json(
        { error: 'WhatsApp bot is not connected. Click "Connect WhatsApp Bot" and scan QR first.' },
        { status: 400 }
      )
    }

    if (body?.sendAll) {
      const result = startBatchWhatsAppDispatch(id, Boolean(body?.forceResend))
      logAudit({
        actorUserId: auth.user.id,
        actorPhone: auth.user.phone,
        action: 'whatsapp_batch_started',
        target: `test:${id}`,
        details: `forceResend=${Boolean(body?.forceResend)}`
      })
      return NextResponse.json({ success: true, ...result })
    }

    const { studentId } = body || {}
    if (!studentId) {
      return NextResponse.json({ error: 'studentId or sendAll is required' }, { status: 400 })
    }

    const metaPath = path.join(process.cwd(), 'data', 'tests', id, 'meta.json')
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: 'Test not found' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    const student = (meta.students || []).find((s: { id: string }) => s.id === studentId)
    if (!student) {
      return NextResponse.json({ error: 'Student not found' }, { status: 404 })
    }

    if (!normalizeWhatsAppDigits(student.phone)) {
      return NextResponse.json(
        { error: 'Missing or invalid 10-digit WhatsApp mobile number for this student.' },
        { status: 400 }
      )
    }

    try {
      await sendStudentPdfViaWhatsApp({
        phone: student.phone,
        studentName: student.name,
        score: student.score,
        testTitle: meta.title || id,
        branch: meta.branch || 'Matrix Academy',
        pdfUrl: student.pdfUrl
      })

      meta.students = meta.students.map((s: Record<string, unknown>) =>
        s.id === studentId
          ? {
              ...s,
              whatsappStatus: 'sent',
              whatsappError: undefined,
              whatsappSentAt: new Date().toISOString()
            }
          : s
      )
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
      return NextResponse.json({ success: true, students: meta.students })
    } catch (sendErr: unknown) {
      const msg = sendErr instanceof Error ? sendErr.message : 'Failed to send PDF on WhatsApp'
      meta.students = meta.students.map((s: Record<string, unknown>) =>
        s.id === studentId
          ? { ...s, whatsappStatus: 'failed', whatsappError: msg }
          : s
      )
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
      return NextResponse.json({ error: msg, students: meta.students }, { status: 400 })
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'WhatsApp dispatch error'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
