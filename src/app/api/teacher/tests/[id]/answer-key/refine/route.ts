import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolvePythonPath } from '@/lib/python'
import { requirePermission } from '@/lib/session'

const execFileAsync = promisify(execFile)

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const auth = await requirePermission('edit_key', 'test', id)
    if (auth.errorResponse) return auth.errorResponse
    const body = await req.json().catch(() => ({}))
    const instruction = String(body?.instruction || '').trim()

    if (!instruction) {
      return NextResponse.json({ error: 'Please enter a refinement instruction.' }, { status: 400 })
    }

    const dataTestDir = path.join(process.cwd(), 'data', 'tests', id)
    const publicTestDir = path.join(process.cwd(), 'public', 'tests', id)
    const keyPath = path.join(dataTestDir, 'answer_key.json')
    const outPdfPath = path.join(publicTestDir, 'answer_key.pdf')
    const metaPath = path.join(dataTestDir, 'meta.json')

    if (!fs.existsSync(dataTestDir)) {
      return NextResponse.json({ error: 'Test not found.' }, { status: 404 })
    }

    if (Array.isArray(body?.answerKey) && body.answerKey.length > 0) {
      fs.writeFileSync(keyPath, JSON.stringify(body.answerKey, null, 2))
    }

    if (!fs.existsSync(keyPath)) {
      return NextResponse.json(
        { error: 'Answer key not found. Upload a question paper first.' },
        { status: 400 }
      )
    }

    fs.mkdirSync(publicTestDir, { recursive: true })
    const scriptPath = path.join(process.cwd(), 'scripts', 'refine_key.py')
    const pythonPath = resolvePythonPath()

    const { stdout, stderr } = await execFileAsync(
      pythonPath,
      [scriptPath, keyPath, outPdfPath, instruction],
      { timeout: 120000 }
    )

    if (stderr) {
      console.warn('Refine key stderr:', stderr)
    }

    const parsed = JSON.parse(stdout.trim())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error || 'AI refinement failed.' }, { status: 500 })
    }

    const updatedKey = JSON.parse(fs.readFileSync(keyPath, 'utf-8'))
    const answerKeyPdfUrl = `/tests/${id}/answer_key.pdf`

    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
      meta.answerKeyPdfUrl = answerKeyPdfUrl
      meta.answerKeyApproved = false
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
    }

    return NextResponse.json({
      success: true,
      model: parsed.model,
      answerKey: updatedKey,
      answerKeyPdfUrl
    })
  } catch (error: unknown) {
    console.error('Error refining answer key:', error)
    const msg = error instanceof Error ? error.message : 'Failed to refine answer key'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
