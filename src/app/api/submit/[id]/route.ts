import { NextResponse } from 'next/server'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { formatDisplayPhone, normalizeWhatsAppDigits } from '@/lib/whatsapp'
import { resolvePythonPath } from '@/lib/python'

const execFileAsync = promisify(execFile)

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024

interface MetaStudent {
  id: string
  name: string
  phone: string
  phoneStatus?: string
  score: string
  totalMarks: number
  pdfUrl?: string
  submissionFile?: string
  submissionFileName?: string
  submissionMode?: 'pdf' | 'camera'
  pageCount?: number
  editToken?: string
  status?: 'submitted' | 'graded'
  whatsappStatus?: string
  gradedAt?: string
  submittedAt?: string
}

function getMetaPath(testId: string) {
  return path.join(process.cwd(), 'data', 'tests', testId, 'meta.json')
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const metaPath = getMetaPath(id)
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: 'Assessment link not found.' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    const url = new URL(req.url)
    const submissionId = url.searchParams.get('submissionId') || ''
    const token = url.searchParams.get('token') || ''

    let existingSubmission = null
    if (submissionId && token) {
      const found = ((meta.students || []) as MetaStudent[]).find(
        (s) => s.id === submissionId && s.editToken && s.editToken === token
      )
      if (found) {
        const isGraded = found.status === 'graded' || (found.score && found.score !== 'Pending')
        existingSubmission = {
          submissionId: found.id,
          editToken: found.editToken,
          studentName: found.name,
          phone: found.phone,
          fileName: found.submissionFileName || `${found.name}_submission.pdf`,
          pageCount: found.pageCount || null,
          submittedAt: found.submittedAt || null,
          submissionMode: found.submissionMode || 'pdf',
          previewUrl: `/api/submit/${id}/file?submissionId=${encodeURIComponent(found.id)}&token=${encodeURIComponent(token)}&t=${Date.now()}`,
          canEdit: meta.submissionsOpen !== false && !isGraded,
          isGraded,
          score: isGraded ? found.score : null
        }
      }
    }

    return NextResponse.json({
      test: {
        id: meta.id || id,
        title: meta.title || id,
        branch: meta.branch || 'Matrix Academy',
        class: meta.class || '',
        subject: meta.subject || '',
        totalMarks: meta.totalMarks || 0,
        submissionsOpen: meta.submissionsOpen !== false
      },
      existingSubmission
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load assessment info'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const dataTestDir = path.join(process.cwd(), 'data', 'tests', id)
    const metaPath = getMetaPath(id)
    if (!fs.existsSync(metaPath)) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 })
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    if (meta.submissionsOpen === false) {
      return NextResponse.json(
        { error: 'Submissions for this test are closed by your teacher.' },
        { status: 403 }
      )
    }

    const formData = await req.formData()
    const studentName = String(formData.get('studentName') || '').trim()
    const rawPhone = String(formData.get('phone') || '').trim()
    const mode = String(formData.get('mode') || 'pdf') === 'camera' ? 'camera' : 'pdf'
    const existingId = String(formData.get('submissionId') || '').trim()
    const existingToken = String(formData.get('editToken') || '').trim()
    const rotationsRaw = String(formData.get('rotations') || '[]')
    const files = formData.getAll('files') as File[]

    if (!studentName || studentName.length < 2) {
      return NextResponse.json({ error: 'Please enter your full name.' }, { status: 400 })
    }
    if (!normalizeWhatsAppDigits(rawPhone)) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-digit Indian WhatsApp mobile number.' },
        { status: 400 }
      )
    }

    const students = (meta.students || []) as MetaStudent[]
    let targetRecord: MetaStudent | null = null
    if (existingId && existingToken) {
      targetRecord =
        students.find((s) => s.id === existingId && s.editToken && s.editToken === existingToken) ||
        null
      if (!targetRecord) {
        return NextResponse.json({ error: 'Invalid edit token for this submission.' }, { status: 403 })
      }
      const alreadyGraded =
        targetRecord.status === 'graded' ||
        Boolean(targetRecord.score && targetRecord.score !== 'Pending')
      if (alreadyGraded) {
        return NextResponse.json(
          { error: 'This paper has already been graded and can no longer be edited.' },
          { status: 400 }
        )
      }
    }

    const hasNewFiles = files && files.length > 0
    if (!hasNewFiles && !targetRecord) {
      return NextResponse.json(
        { error: 'Please upload a PDF or snap at least one answer sheet photo.' },
        { status: 400 }
      )
    }

    const formattedPhone = formatDisplayPhone(rawPhone)
    const submissionsDir = path.join(dataTestDir, 'submissions')
    fs.mkdirSync(submissionsDir, { recursive: true })

    const submissionId = targetRecord ? targetRecord.id : `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
    const editToken = targetRecord?.editToken || crypto.randomBytes(16).toString('hex')
    const safeName = studentName.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().replace(/\s+/g, '_') || 'Student'
    let submissionFile = targetRecord?.submissionFile || `${submissionId}.pdf`
    let submissionFileName = targetRecord?.submissionFileName || `${safeName}_Answer_Sheet.pdf`
    let pageCount = targetRecord?.pageCount || null

    if (hasNewFiles) {
      submissionFile = `${submissionId}.pdf`
      const outPdfPath = path.join(submissionsDir, submissionFile)

      if (mode === 'pdf') {
        const pdfFile = files[0]
        if (pdfFile.size > MAX_FILE_SIZE_BYTES) {
          return NextResponse.json({ error: 'PDF file exceeds 50 MB limit.' }, { status: 400 })
        }
        const buf = Buffer.from(await pdfFile.arrayBuffer())
        if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
          return NextResponse.json(
            { error: 'Uploaded file is not a valid PDF. Please upload a PDF or use Photos mode.' },
            { status: 400 }
          )
        }
        fs.writeFileSync(outPdfPath, buf)
        submissionFileName = pdfFile.name || `${safeName}_Answer_Sheet.pdf`
        pageCount = null
      } else {
        const tempDir = path.join(submissionsDir, `tmp_${submissionId}_${Date.now()}`)
        fs.mkdirSync(tempDir, { recursive: true })
        try {
          const imgPaths: string[] = []
          for (let i = 0; i < files.length; i++) {
            const img = files[i]
            if (img.size > MAX_FILE_SIZE_BYTES) {
              return NextResponse.json({ error: `Photo ${i + 1} exceeds 50 MB limit.` }, { status: 400 })
            }
            const ext = path.extname(img.name || '').toLowerCase()
            const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg'
            const imgPath = path.join(tempDir, `page_${String(i + 1).padStart(3, '0')}${safeExt}`)
            fs.writeFileSync(imgPath, Buffer.from(await img.arrayBuffer()))
            imgPaths.push(imgPath)
          }

          const scriptPath = path.join(process.cwd(), 'scripts', 'images_to_pdf.py')
          const { stdout } = await execFileAsync(
            resolvePythonPath(),
            [scriptPath, outPdfPath, rotationsRaw, ...imgPaths],
            { timeout: 60000 }
          )
          const parsed = JSON.parse(stdout.trim())
          if (!parsed.success) {
            return NextResponse.json(
              { error: parsed.error || 'Could not combine photos into PDF.' },
              { status: 500 }
            )
          }
          pageCount = Number(parsed.pages) || imgPaths.length
          submissionFileName = `${safeName}_${pageCount}_pages.pdf`
        } finally {
          fs.rmSync(tempDir, { recursive: true, force: true })
        }
      }
    }

    const nowIso = new Date().toISOString()
    const updatedRecord: MetaStudent = {
      id: submissionId,
      name: studentName,
      phone: formattedPhone,
      phoneStatus: 'verified',
      score: 'Pending',
      totalMarks: meta.totalMarks || 0,
      pdfUrl: targetRecord?.pdfUrl || '',
      submissionFile,
      submissionFileName,
      submissionMode: hasNewFiles ? mode : targetRecord?.submissionMode || mode,
      pageCount: pageCount ?? undefined,
      editToken,
      status: 'submitted',
      whatsappStatus: 'ready',
      submittedAt: nowIso
    }

    if (targetRecord) {
      meta.students = students.map((s) => (s.id === submissionId ? updatedRecord : s))
    } else {
      meta.students = [updatedRecord, ...students]
    }
    meta.studentsCount = meta.students.length
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))

    // Update index.json count
    const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
    if (fs.existsSync(indexFile)) {
      const indexTests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
      const updatedIdx = indexTests.map((t: Record<string, unknown>) =>
        t.id === id ? { ...t, studentsCount: meta.studentsCount } : t
      )
      fs.writeFileSync(indexFile, JSON.stringify(updatedIdx, null, 2))
    }

    return NextResponse.json({
      success: true,
      submissionId,
      editToken,
      studentName,
      phone: formattedPhone,
      fileName: submissionFileName,
      pageCount,
      submittedAt: nowIso,
      previewUrl: `/api/submit/${id}/file?submissionId=${encodeURIComponent(submissionId)}&token=${encodeURIComponent(editToken)}&t=${Date.now()}`,
      canEdit: true
    })
  } catch (err: unknown) {
    console.error('Student submission error:', err)
    const msg = err instanceof Error ? err.message : 'Failed to save submission'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
