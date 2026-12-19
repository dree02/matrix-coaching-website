import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolvePythonPath } from '@/lib/python'

const execFileAsync = promisify(execFile)

export interface GradingJobItem {
  pdfPath: string
  label: string
  existingStudentId?: string
}

export interface GradingJobState {
  testId: string
  running: boolean
  total: number
  completed: number
  succeeded: number
  failed: number
  currentLabel: string
  errors: string[]
  startedAt: string
  finishedAt?: string
}

const globalForQueue = globalThis as unknown as {
  __matrixGradingQueues?: Record<string, GradingJobState>
  __matrixGradingPending?: Record<string, GradingJobItem[]>
}

const queues = globalForQueue.__matrixGradingQueues ?? (globalForQueue.__matrixGradingQueues = {})
const pending =
  globalForQueue.__matrixGradingPending ?? (globalForQueue.__matrixGradingPending = {})

export function getGradingStatus(testId: string): GradingJobState | null {
  return queues[testId] || null
}

function syncIndexCount(testId: string, studentsCount: number) {
  const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (!fs.existsSync(indexFile)) return
  const indexTests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
  const updatedIndex = indexTests.map((t: Record<string, unknown>) =>
    t.id === testId ? { ...t, status: 'graded', studentsCount } : t
  )
  fs.writeFileSync(indexFile, JSON.stringify(updatedIndex, null, 2))
}

async function processQueue(testId: string) {
  const state = queues[testId]
  const items = pending[testId]
  if (!state || !items) return

  const dataTestDir = path.join(process.cwd(), 'data', 'tests', testId)
  const publicResultsDir = path.join(process.cwd(), 'public', 'tests', testId, 'results')
  const keyPath = path.join(dataTestDir, 'answer_key.json')
  const metaPath = path.join(dataTestDir, 'meta.json')
  const scriptPath = path.join(process.cwd(), 'scripts', 'grade_paper.py')
  const urlPrefix = `/tests/${testId}/results`
  const pythonPath = resolvePythonPath()

  fs.mkdirSync(publicResultsDir, { recursive: true })

  while (items.length > 0) {
    const item = items.shift()!
    state.currentLabel = item.label

    try {
      const { stdout, stderr } = await execFileAsync(
        pythonPath,
        [scriptPath, item.pdfPath, keyPath, publicResultsDir, urlPrefix],
        { timeout: 600000 }
      )
      if (stderr) {
        console.warn(`[grade-queue:${testId}] stderr for ${item.label}:`, stderr.slice(0, 400))
      }

      const resData = JSON.parse(stdout.trim())
      if (!resData.success) {
        throw new Error(resData.error || 'Grader returned failure')
      }

      const meta: any = fs.existsSync(metaPath)
        ? JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
        : { students: [] }

      if (item.existingStudentId) {
        meta.students = (meta.students || []).map((s: any) => {
          if (s.id !== item.existingStudentId) return s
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
      } else {
        const studentRecord = {
          id: `student-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: resData.name,
          phone: resData.phone || '',
          phoneStatus: resData.phoneStatus || (resData.phone ? 'verified' : 'missing'),
          score: resData.score,
          totalMarks: resData.totalMarks,
          pdfUrl: resData.pdfUrl,
          submissionFile: path.basename(item.pdfPath),
          status: 'graded',
          whatsappStatus: resData.whatsappStatus || (resData.phone ? 'ready' : 'missing_phone'),
          gradedAt: new Date().toISOString()
        }
        meta.students = [studentRecord, ...(meta.students || [])]
      }

      meta.status = 'graded'
      meta.studentsCount = meta.students.length
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
      syncIndexCount(testId, meta.studentsCount)
      state.succeeded += 1
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown grading error'
      console.error(`[grade-queue:${testId}] failed for ${item.label}:`, msg)
      state.failed += 1
      state.errors.push(`${item.label}: ${msg.slice(0, 140)}`)
    } finally {
      state.completed += 1
    }
  }

  state.running = false
  state.currentLabel = ''
  state.finishedAt = new Date().toISOString()
}

export function enqueueGradingJobs(testId: string, jobs: GradingJobItem[]): GradingJobState {
  if (!pending[testId]) pending[testId] = []
  pending[testId].push(...jobs)

  const existing = queues[testId]
  if (existing && existing.running) {
    existing.total += jobs.length
    return existing
  }

  const nextState: GradingJobState = {
    testId,
    running: true,
    total: jobs.length,
    completed: 0,
    succeeded: 0,
    failed: 0,
    currentLabel: jobs[0]?.label || '',
    errors: [],
    startedAt: new Date().toISOString()
  }
  queues[testId] = nextState

  void processQueue(testId)
  return nextState
}
