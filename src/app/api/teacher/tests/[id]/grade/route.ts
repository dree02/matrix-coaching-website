import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolvePythonPath } from '@/lib/python'
import {
  enqueueGradingJobs,
  getGradingStatus,
  type GradingJobItem
} from '@/lib/grading-queue'
import { requirePermission } from '@/lib/session'

const execFileAsync = promisify(execFile)

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePermission('view', 'test', params.id)
  if (auth.errorResponse) return auth.errorResponse
  return NextResponse.json({ job: getGradingStatus(params.id) })
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const auth = await requirePermission('grade', 'test', id)
    if (auth.errorResponse) return auth.errorResponse
    const dataTestDir = path.join(process.cwd(), 'data', 'tests', id)
    const submissionsDir = path.join(dataTestDir, 'submissions')
    const keyPath = path.join(dataTestDir, 'answer_key.json')
    const metaPath = path.join(dataTestDir, 'meta.json')

    if (!fs.existsSync(keyPath)) {
      return NextResponse.json(
        { error: 'Answer key not found. Please generate and approve answer key first.' },
        { status: 400 }
      )
    }

    fs.mkdirSync(submissionsDir, { recursive: true })
    const imagesToPdfScript = path.join(process.cwd(), 'scripts', 'images_to_pdf.py')
    const pythonPath = resolvePythonPath()

    const meta: any = fs.existsSync(metaPath)
      ? JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
      : { students: [] }

    const contentType = req.headers.get('content-type') || ''

    // JSON mode: queue 1 self-uploaded student or ALL pending self-uploaded students
    if (contentType.includes('application/json')) {
      const body = await req.json().catch(() => ({}))
      const students = (meta.students || []) as Array<any>

      let targets: Array<any> = []
      if (body?.gradeAllPending) {
        targets = students.filter(
          (s) => (s.status === 'submitted' || s.score === 'Pending') && s.submissionFile
        )
      } else if (body?.studentId) {
        const record = students.find((s) => s.id === String(body.studentId).trim())
        if (record) targets = [record]
      }

      if (targets.length === 0) {
        return NextResponse.json(
          { error: 'No pending student submission PDFs found to grade.' },
          { status: 400 }
        )
      }

      const jobs: GradingJobItem[] = []
      for (const s of targets) {
        const pdfPath = path.join(submissionsDir, path.basename(s.submissionFile))
        if (fs.existsSync(pdfPath)) {
          jobs.push({
            pdfPath,
            label: s.name || s.submissionFile,
            existingStudentId: s.id
          })
        }
      }

      if (jobs.length === 0) {
        return NextResponse.json(
          { error: 'Submission PDF files not found on disk.' },
          { status: 404 }
        )
      }

      const job = enqueueGradingJobs(id, jobs)
      return NextResponse.json({
        success: true,
        queued: true,
        queuedCount: jobs.length,
        job,
        students: meta.students
      })
    }

    // FormData mode: teacher uploaded PDFs or camera photos
    const formData = await req.formData()
    const mode = String(formData.get('mode') || 'pdf')
    const rotationsRaw = String(formData.get('rotations') || '[]')
    const files = formData.getAll('files') as File[]

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No student files uploaded' }, { status: 400 })
    }

    const jobs: GradingJobItem[] = []

    if (mode === 'camera') {
      const tempDir = path.join(submissionsDir, `tmp_teacher_${Date.now()}`)
      fs.mkdirSync(tempDir, { recursive: true })
      const outPdfPath = path.join(submissionsDir, `${Date.now()}_camera_scan.pdf`)
      try {
        const imgPaths: string[] = []
        for (let i = 0; i < files.length; i++) {
          const img = files[i]
          const ext = path.extname(img.name || '').toLowerCase()
          const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg'
          const imgPath = path.join(tempDir, `page_${String(i + 1).padStart(3, '0')}${safeExt}`)
          fs.writeFileSync(imgPath, Buffer.from(await img.arrayBuffer()))
          imgPaths.push(imgPath)
        }
        const { stdout } = await execFileAsync(
          pythonPath,
          [imagesToPdfScript, outPdfPath, rotationsRaw, ...imgPaths],
          { timeout: 60000 }
        )
        const parsed = JSON.parse(stdout.trim())
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error || 'Failed converting photos to PDF' },
            { status: 500 }
          )
        }
        jobs.push({ pdfPath: outPdfPath, label: `${files.length} camera photo(s)` })
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true })
      }
    } else {
      for (const file of files) {
        const bytes = await file.arrayBuffer()
        const safeName = path.basename(file.name || 'submission.pdf')
        const tempPdfPath = path.join(submissionsDir, `${Date.now()}_${safeName}`)
        fs.writeFileSync(tempPdfPath, Buffer.from(bytes))
        jobs.push({ pdfPath: tempPdfPath, label: safeName })
      }
    }

    const job = enqueueGradingJobs(id, jobs)
    return NextResponse.json({
      success: true,
      queued: true,
      queuedCount: jobs.length,
      job,
      students: meta.students
    })
  } catch (error: any) {
    console.error('Error queueing grading job:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to queue submissions for grading' },
      { status: 500 }
    )
  }
}
