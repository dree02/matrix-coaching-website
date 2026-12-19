import { NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolvePythonPath } from '@/lib/python'

const execFileAsync = promisify(execFile)

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function syncIndexCount(id: string, studentsCount: number) {
  const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (!fs.existsSync(indexFile)) return
  const indexTests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
  const updatedIndex = indexTests.map((t: Record<string, unknown>) =>
    t.id === id ? { ...t, status: 'graded', studentsCount } : t
  )
  fs.writeFileSync(indexFile, JSON.stringify(updatedIndex, null, 2))
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params
    const dataTestDir = path.join(process.cwd(), 'data', 'tests', id)
    const publicResultsDir = path.join(process.cwd(), 'public', 'tests', id, 'results')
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
    fs.mkdirSync(publicResultsDir, { recursive: true })

    const scriptPath = path.join(process.cwd(), 'scripts', 'grade_paper.py')
    const imagesToPdfScript = path.join(process.cwd(), 'scripts', 'images_to_pdf.py')
    const urlPrefix = `/tests/${id}/results`
    const pythonPath = resolvePythonPath()

    let meta: any = { students: [] }
    if (fs.existsSync(metaPath)) {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    }

    const contentType = req.headers.get('content-type') || ''

    // Mode 1: Grade an existing student self-uploaded submission by studentId
    if (contentType.includes('application/json')) {
      const body = await req.json().catch(() => ({}))
      const studentId = String(body?.studentId || '').trim()
      if (!studentId) {
        return NextResponse.json({ error: 'studentId is required.' }, { status: 400 })
      }
      const record = (meta.students || []).find((s: any) => s.id === studentId)
      if (!record || !record.submissionFile) {
        return NextResponse.json({ error: 'Submitted PDF not found for this student.' }, { status: 404 })
      }
      const pdfPath = path.join(submissionsDir, path.basename(record.submissionFile))
      if (!fs.existsSync(pdfPath)) {
        return NextResponse.json({ error: 'Submission PDF file missing on disk.' }, { status: 404 })
      }

      const { stdout, stderr } = await execFileAsync(pythonPath, [
        scriptPath,
        pdfPath,
        keyPath,
        publicResultsDir,
        urlPrefix
      ])
      if (stderr) console.warn('Grading stderr:', stderr)

      const resData = JSON.parse(stdout.trim())
      if (!resData.success) {
        return NextResponse.json({ error: 'Grading failed.' }, { status: 500 })
      }

      // Preserve student-typed name & verified phone from self-upload
      meta.students = meta.students.map((s: any) => {
        if (s.id !== studentId) return s
        const keptPhone = s.phone || resData.phone || ''
        return {
          ...s,
          name: s.name || resData.name,
          phone: keptPhone,
          phoneStatus: s.phone ? 'verified' : resData.phoneStatus || 'missing',
          score: resData.score,
          totalMarks: resData.totalMarks,
          pdfUrl: resData.pdfUrl,
          status: 'graded',
          whatsappStatus: keptPhone ? 'ready' : 'missing_phone',
          gradedAt: new Date().toISOString()
        }
      })
      meta.status = 'graded'
      meta.studentsCount = meta.students.length
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
      syncIndexCount(id, meta.studentsCount)

      return NextResponse.json({
        success: true,
        gradedCount: 1,
        students: meta.students
      })
    }

    // Mode 2 & 3: Teacher FormData upload (camera photos -> PDF OR one/more PDFs)
    const formData = await req.formData()
    const mode = String(formData.get('mode') || 'pdf')
    const rotationsRaw = String(formData.get('rotations') || '[]')
    const files = formData.getAll('files') as File[]

    if (!files || files.length === 0) {
      return NextResponse.json({ error: 'No student files uploaded' }, { status: 400 })
    }

    const pdfJobs: Array<{ path: string; label: string }> = []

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
        pdfJobs.push({ path: outPdfPath, label: `${files.length} camera photo(s)` })
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true })
      }
    } else {
      for (const file of files) {
        const bytes = await file.arrayBuffer()
        const safeName = path.basename(file.name || 'submission.pdf')
        const tempPdfPath = path.join(submissionsDir, `${Date.now()}_${safeName}`)
        fs.writeFileSync(tempPdfPath, Buffer.from(bytes))
        pdfJobs.push({ path: tempPdfPath, label: safeName })
      }
    }

    const newlyGraded = []
    for (const job of pdfJobs) {
      try {
        console.log(`Grading submission: ${job.label}...`)
        const { stdout, stderr } = await execFileAsync(pythonPath, [
          scriptPath,
          job.path,
          keyPath,
          publicResultsDir,
          urlPrefix
        ])
        if (stderr) console.warn('Grading stderr:', stderr)

        const resData = JSON.parse(stdout.trim())
        if (resData.success) {
          const studentRecord = {
            id: `student-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            name: resData.name,
            phone: resData.phone || '',
            phoneStatus: resData.phoneStatus || (resData.phone ? 'verified' : 'missing'),
            score: resData.score,
            totalMarks: resData.totalMarks,
            pdfUrl: resData.pdfUrl,
            submissionFile: path.basename(job.path),
            status: 'graded',
            whatsappStatus: resData.whatsappStatus || (resData.phone ? 'ready' : 'missing_phone'),
            gradedAt: new Date().toISOString()
          }
          meta.students.unshift(studentRecord)
          meta.studentsCount = meta.students.length
          newlyGraded.push(studentRecord)
        }
      } catch (err) {
        console.error(`Failed to grade ${job.label}:`, err)
      }
    }

    meta.status = 'graded'
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
    syncIndexCount(id, meta.studentsCount)

    return NextResponse.json({
      success: true,
      gradedCount: newlyGraded.length,
      students: meta.students
    })
  } catch (error: any) {
    console.error('Error during batch grading:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to grade submissions' },
      { status: 500 }
    )
  }
}
