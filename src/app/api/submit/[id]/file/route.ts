import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const url = new URL(req.url)
    const submissionId = url.searchParams.get('submissionId') || ''
    const token = url.searchParams.get('token') || ''

    if (!submissionId || !token) {
      return NextResponse.json({ error: 'Missing submission credentials.' }, { status: 400 })
    }

    const metaPath = path.join(process.cwd(), 'data', 'tests', id, 'meta.json')
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: 'Test not found.' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    const record = (meta.students || []).find(
      (s: { id: string; editToken?: string; submissionFile?: string }) =>
        s.id === submissionId && s.editToken && s.editToken === token
    )

    if (!record || !record.submissionFile) {
      return NextResponse.json({ error: 'Submission not found or access denied.' }, { status: 403 })
    }

    const safeFile = path.basename(record.submissionFile)
    const absPath = path.join(process.cwd(), 'data', 'tests', id, 'submissions', safeFile)
    if (!fs.existsSync(absPath)) {
      return NextResponse.json({ error: 'PDF file not found on disk.' }, { status: 404 })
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
    const msg = err instanceof Error ? err.message : 'Failed to stream submission PDF'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
