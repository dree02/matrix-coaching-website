import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { requirePermission } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(
  _req: Request,
  { params }: { params: { id: string; studentId: string } }
) {
  try {
    const { id, studentId } = params
    const safeTestId = path.basename(id)
    const auth = await requirePermission('view', 'test', safeTestId)
    if (auth.errorResponse) return auth.errorResponse
    const metaPath = path.join(process.cwd(), 'data', 'tests', safeTestId, 'meta.json')
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: 'Test not found.' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    const record = (meta.students || []).find(
      (s: { id: string; submissionFile?: string }) => s.id === studentId
    )
    if (!record || !record.submissionFile) {
      return NextResponse.json({ error: 'Raw uploaded file not available for this student.' }, { status: 404 })
    }

    const safeFile = path.basename(record.submissionFile)
    const absPath = path.join(
      process.cwd(),
      'data',
      'tests',
      safeTestId,
      'submissions',
      safeFile
    )
    if (!fs.existsSync(absPath)) {
      return NextResponse.json({ error: 'Uploaded PDF missing on disk.' }, { status: 404 })
    }

    const buf = fs.readFileSync(absPath)
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${safeFile}"`,
        'Cache-Control': 'no-store'
      }
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load raw submission PDF'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
