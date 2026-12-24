import fs from 'fs'
import path from 'path'

export interface ScoreStudent {
  score?: string
  totalMarks?: number
  status?: string
}

export function formatNumberClean(val: number): string {
  const rounded = Math.round(val * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function parseAndNormalizeScore(
  rawScore: string,
  totalMarks: number
): string | null {
  const trimmed = String(rawScore || '').trim()
  if (!trimmed) return null
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/)
  if (!match) return null
  const earned = parseFloat(match[1])
  const denom = match[2] ? parseFloat(match[2]) : Number(totalMarks) || 0
  if (!Number.isFinite(earned) || !Number.isFinite(denom) || denom <= 0) return null
  if (earned < 0 || earned > denom) return null
  // Snap cleanly to 0.5 or 0.1? Keep teacher override exact to 0.5/decimal (rounded 1dp)
  const eStr = formatNumberClean(earned)
  const dStr = Number.isInteger(denom) ? String(denom) : denom.toFixed(1)
  return `${eStr}/${dStr}`
}

export function computeAverageScore(
  students: ScoreStudent[],
  fallbackTotalMarks: number
): string {
  const gradedEarned: number[] = []
  let denom = Number(fallbackTotalMarks) || 0

  for (const s of students || []) {
    if (!s?.score || s.score === 'Pending' || s.status === 'submitted') continue
    const match = String(s.score).match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/)
    if (!match) continue
    gradedEarned.push(parseFloat(match[1]))
    if (!denom) denom = parseFloat(match[2])
  }

  if (gradedEarned.length === 0 || !denom) return 'Pending'
  const avg = gradedEarned.reduce((a, b) => a + b, 0) / gradedEarned.length
  return `${formatNumberClean(avg)}/${Number.isInteger(denom) ? denom : denom.toFixed(1)}`
}

export function syncTestInIndex(meta: {
  id: string
  status?: string
  totalMarks?: number
  students?: ScoreStudent[]
}) {
  const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (!fs.existsSync(indexFile)) return
  const indexTests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
  const students = meta.students || []
  const avg = computeAverageScore(students, meta.totalMarks || 0)
  const hasGraded = avg !== 'Pending'
  const updated = indexTests.map((t: Record<string, unknown>) => {
    if (t.id !== meta.id) return t
    return {
      ...t,
      status: hasGraded ? 'graded' : meta.status || t.status,
      studentsCount: students.length,
      averageScore: avg
    }
  })
  fs.writeFileSync(indexFile, JSON.stringify(updated, null, 2))
}

export function removeTestFromIndex(testId: string) {
  const indexFile = path.join(process.cwd(), 'data', 'tests', 'index.json')
  if (!fs.existsSync(indexFile)) return
  const indexTests = JSON.parse(fs.readFileSync(indexFile, 'utf-8'))
  const filtered = indexTests.filter((t: Record<string, unknown>) => t.id !== testId)
  fs.writeFileSync(indexFile, JSON.stringify(filtered, null, 2))
}
