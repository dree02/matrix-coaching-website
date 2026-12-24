'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Upload,
  MessageSquare,
  Sparkles,
  Edit2,
  Save,
  Send,
  ExternalLink,
  Camera,
  AlertCircle,
  Eye,
  RefreshCw,
  PlusCircle,
  Check,
  Phone,
  Copy,
  Lock,
  Unlock,
  Link2,
  Trash2
} from 'lucide-react'
import AnswerSheetPicker, { PhotoPageItem } from '@/components/upload/AnswerSheetPicker'
import NoticeBanner, { NoticeState } from '@/components/ui/NoticeBanner'

interface Student {
  id: string
  name: string
  phone: string
  phoneStatus?: 'verified' | 'mismatch' | 'missing'
  score: string
  scoreOverridden?: boolean
  totalMarks: number
  pdfUrl: string
  submissionFile?: string
  status?: 'submitted' | 'graded'
  whatsappStatus: 'sent' | 'ready' | 'failed' | 'sending' | 'missing_phone'
  whatsappError?: string
  gradedAt?: string
  submittedAt?: string
}

interface WaBotStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected'
  qrDataUrl: string | null
  connectedPhone: string | null
  connectedName: string | null
  lastError: string | null
  batch: {
    testId: string
    running: boolean
    total: number
    completed: number
    sent: number
    failed: number
    currentStudent: string
  } | null
}

interface GradingJobStatus {
  testId: string
  running: boolean
  total: number
  completed: number
  succeeded: number
  failed: number
  currentLabel: string
  errors: string[]
}

interface AnswerKeyItem {
  question: string
  correct_answer: string
  marking_points: string[]
  total_marks: number
}

interface TestDetails {
  id: string
  title: string
  branch: string
  class: string
  subject: string
  topic: string
  totalMarks: number
  status: string
  questionPaperUrl?: string
  answerKeyPdfUrl?: string
  submissionsOpen?: boolean
  studentsCount: number
  students: Student[]
}

interface TestPermissions {
  view: boolean
  grade: boolean
  editScore: boolean
  editKey: boolean
  toggleUploads: boolean
  sendWhatsapp: boolean
  delete: boolean
}

const DEFAULT_PERMS: TestPermissions = {
  view: true,
  grade: false,
  editScore: false,
  editKey: false,
  toggleUploads: false,
  sendWhatsapp: false,
  delete: false
}

export default function TestAssessmentRoom() {
  const params = useParams()
  const testId = params?.id as string

  const [test, setTest] = useState<TestDetails | null>(null)
  const [permissions, setPermissions] = useState<TestPermissions>(DEFAULT_PERMS)
  const [isOrgAdmin, setIsOrgAdmin] = useState(false)
  const [answerKey, setAnswerKey] = useState<AnswerKeyItem[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'key' | 'upload' | 'results'>('results')

  // Edit Key states
  const [editingKey, setEditingKey] = useState(false)
  const [keyApproved, setKeyApproved] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [refiningKey, setRefiningKey] = useState(false)

  // Edit student phone / score / notice states
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null)
  const [editPhoneValue, setEditPhoneValue] = useState('')
  const [editingScoreId, setEditingScoreId] = useState<string | null>(null)
  const [editScoreValue, setEditScoreValue] = useState('')
  const [notice, setNotice] = useState<NoticeState | null>(null)

  // Upload & WhatsApp Bot states
  const [uploadMode, setUploadMode] = useState<'pdf' | 'camera'>('pdf')
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [uploadPhotos, setUploadPhotos] = useState<PhotoPageItem[]>([])
  const [gradingInProgress, setGradingInProgress] = useState(false)
  const [gradingStudentId, setGradingStudentId] = useState<string | null>(null)
  const [generatingKey, setGeneratingKey] = useState(false)
  const [sendingStudentId, setSendingStudentId] = useState<string | null>(null)
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [gradingJob, setGradingJob] = useState<GradingJobStatus | null>(null)
  const [waStatus, setWaStatus] = useState<WaBotStatus>({
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    connectedName: null,
    lastError: null,
    batch: null
  })

  // Real upload question paper & generate key
  const handleUploadQuestionPaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setGeneratingKey(true)

    const fd = new FormData()
    fd.append('file', file)

    try {
      const res = await fetch(`/api/teacher/tests/${testId}/question-paper`, {
        method: 'POST',
        body: fd
      })
      const data = await res.json()
      if (data.success) {
        setAnswerKey(data.answerKey)
        setKeyApproved(false)
        if (test) {
          setTest({
            ...test,
            questionPaperUrl: data.questionPaperUrl,
            answerKeyPdfUrl: data.answerKeyPdfUrl
          })
        }
        setNotice({ type: 'success', message: 'Answer key generated successfully! Review marking points below.' })
      } else {
        setNotice({ type: 'error', message: data.error || 'Failed to generate answer key' })
      }
    } catch (err: any) {
      console.error(err)
      setNotice({ type: 'error', message: err.message || 'Error uploading question paper' })
    } finally {
      setGeneratingKey(false)
    }
  }

  // Real grade student submissions (PDFs or snapped camera photos)
  const handleStartGrading = async () => {
    const isCamera = uploadMode === 'camera'
    if (isCamera ? uploadPhotos.length === 0 : uploadFiles.length === 0) return
    setGradingInProgress(true)

    const fd = new FormData()
    fd.append('mode', uploadMode)
    if (isCamera) {
      uploadPhotos.forEach((p) => fd.append('files', p.file))
      fd.append('rotations', JSON.stringify(uploadPhotos.map((p) => p.rotation)))
    } else {
      uploadFiles.forEach((file) => {
        fd.append('files', file)
      })
    }

    try {
      const res = await fetch(`/api/teacher/tests/${testId}/grade`, {
        method: 'POST',
        body: fd
      })
      const data = await res.json()
      if (data.success) {
        if (test && data.students) {
          setTest({
            ...test,
            students: data.students,
            studentsCount: data.students.length
          })
        }
        if (data.job) {
          setGradingJob(data.job)
        }
        uploadPhotos.forEach((p) => URL.revokeObjectURL(p.url))
        setUploadPhotos([])
        setUploadFiles([])
        setActiveTab('results')
        setNotice({ type: 'success', message: `Queued ${data.queuedCount || 1} paper(s) for AI grading.` })
      } else {
        setNotice({ type: 'error', message: data.error || 'Grading failed' })
      }
    } catch (err: any) {
      console.error(err)
      setNotice({ type: 'error', message: err.message || 'Error during grading' })
    } finally {
      setGradingInProgress(false)
    }
  }

  const handleGradeSingleSubmitted = async (studentId: string) => {
    setGradingStudentId(studentId)
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId })
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setNotice({ type: 'error', message: data.error || 'Failed to grade submission' })
        return
      }
      if (data.job) {
        setGradingJob(data.job)
      }
      if (test && data.students) {
        setTest({ ...test, students: data.students, studentsCount: data.students.length })
      }
      setNotice({ type: 'info', message: 'Queued submission for AI grading.' })
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Error grading submission' })
    } finally {
      setGradingStudentId(null)
    }
  }

  const handleGradeAllPending = async () => {
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gradeAllPending: true })
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setNotice({ type: 'error', message: data.error || 'No pending submissions to grade' })
        return
      }
      if (data.job) setGradingJob(data.job)
      setNotice({ type: 'info', message: `Queued ${data.queuedCount} pending submission(s) for AI grading.` })
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Error queueing pending submissions' })
    }
  }

  const handleToggleSubmissions = async () => {
    if (!test) return
    const nextOpen = test.submissionsOpen === false
    try {
      const res = await fetch(`/api/teacher/tests/${testId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionsOpen: nextOpen })
      })
      const data = await res.json()
      if (res.ok && data.test) {
        setTest(data.test)
      }
    } catch (e) {
      console.error('Failed toggling submissions:', e)
    }
  }

  const handleCopyStudentLink = () => {
    if (typeof window === 'undefined') return
    const link = `${window.location.origin}/submit/${testId}`
    navigator.clipboard?.writeText(link)
    setCopiedLink(true)
    setTimeout(() => setCopiedLink(false), 2000)
  }

  const fetchWaStatus = async () => {
    try {
      const res = await fetch('/api/whatsapp', { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setWaStatus(data)
      }
    } catch (e) {
      console.error('Failed loading WhatsApp status:', e)
    }
  }

  const fetchGradingStatus = async () => {
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/grade`, { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setGradingJob(data.job || null)
      }
    } catch (e) {
      console.error('Failed loading grading status:', e)
    }
  }

  useEffect(() => {
    if (testId) {
      loadTest()
      fetchWaStatus()
      fetchGradingStatus()
      fetch('/api/teacher/auth', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          setIsOrgAdmin(Boolean(d?.user?.isAdmin || d?.user?.isDemoBypass))
        })
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId])

  useEffect(() => {
    if (!gradingJob?.running) return
    const timer = setInterval(async () => {
      await fetchGradingStatus()
      const res = await fetch(`/api/teacher/tests/${testId}`, { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        if (data.test) setTest(data.test)
      }
    }, 2500)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gradingJob?.running, testId])

  useEffect(() => {
    const shouldPoll =
      waStatus.status === 'qr' ||
      waStatus.status === 'connecting' ||
      Boolean(waStatus.batch?.running && waStatus.batch?.testId === testId)
    if (!shouldPoll) return

    const timer = setInterval(async () => {
      await fetchWaStatus()
      if (waStatus.batch?.testId === testId) {
        const res = await fetch(`/api/teacher/tests/${testId}`, { cache: 'no-store' })
        if (res.ok) {
          const data = await res.json()
          if (data.test) setTest(data.test)
        }
      }
    }, 2000)

    return () => clearInterval(timer)
  }, [waStatus.status, waStatus.batch?.running, waStatus.batch?.testId, testId])

  const loadTest = async () => {
    try {
      setLoading(true)
      const res = await fetch(`/api/teacher/tests/${testId}`)
      const data = await res.json()
      if (data.permissions) {
        setPermissions(data.permissions)
      }
      if (data.test) {
        setTest(data.test)
        if (data.test.students && data.test.students.length > 0) {
          setActiveTab('results')
        } else {
          setActiveTab('key')
        }
      }
      if (data.answerKey) {
        setAnswerKey(data.answerKey)
        setKeyApproved(true)
      }
    } catch (e) {
      console.error('Failed loading test:', e)
    } finally {
      setLoading(false)
    }
  }

  // Handle phone update for student
  const handleSavePhone = async (studentId: string) => {
    try {
      const res = await fetch(`/api/teacher/tests/${testId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentUpdate: { studentId, phone: editPhoneValue.trim() }
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Invalid mobile number' })
        return
      }
      if (data.permissions) {
        setPermissions(data.permissions)
      }
      if (data.test) {
        setTest(data.test)
      }
      setEditingStudentId(null)
      setNotice({ type: 'success', message: 'Student phone updated.' })
    } catch (e) {
      console.error('Failed saving phone:', e)
    }
  }

  const handleSaveScore = async (studentId: string) => {
    try {
      const res = await fetch(`/api/teacher/tests/${testId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentUpdate: { studentId, score: editScoreValue.trim() }
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Invalid score value' })
        return
      }
      if (data.permissions) {
        setPermissions(data.permissions)
      }
      if (data.test) {
        setTest(data.test)
      }
      setEditingScoreId(null)
      setNotice({ type: 'success', message: 'Score override saved and test average updated.' })
    } catch (e) {
      console.error('Failed saving score:', e)
    }
  }

  const handleDeleteStudent = async (student: Student) => {
    if (!confirm(`Remove "${student.name}" from this test?`)) return
    try {
      const res = await fetch(`/api/teacher/tests/${testId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteStudentId: student.id })
      })
      const data = await res.json()
      if (res.ok && data.test) {
        setTest(data.test)
        setNotice({ type: 'info', message: `Removed ${student.name}.` })
      }
    } catch (e) {
      console.error('Failed deleting student:', e)
    }
  }

  const handleConnectWhatsApp = async () => {
    setIsQrModalOpen(true)
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect' })
      })
      if (res.ok) {
        const data = await res.json()
        setWaStatus(data)
      }
    } catch (e) {
      console.error('Failed connecting WhatsApp:', e)
    }
  }

  const handleLogoutWhatsApp = async () => {
    try {
      const res = await fetch('/api/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' })
      })
      if (res.ok) {
        setWaStatus(await res.json())
      }
    } catch (e) {
      console.error('Failed logging out WhatsApp:', e)
    }
  }

  // Send single student PDF directly via connected Baileys WhatsApp bot
  const handleSendPdfViaBot = async (student: Student) => {
    if (waStatus.status !== 'connected') {
      await handleConnectWhatsApp()
      return
    }
    setSendingStudentId(student.id)
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: student.id })
      })
      const data = await res.json()
      if (data.students && test) {
        setTest({ ...test, students: data.students })
      }
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Failed to send PDF via WhatsApp' })
      } else {
        setNotice({ type: 'success', message: `Sent PDF to ${student.name} (${student.phone}).` })
      }
    } catch (e: any) {
      setNotice({ type: 'error', message: e.message || 'Error sending WhatsApp PDF' })
    } finally {
      setSendingStudentId(null)
    }
  }

  // Manual wa.me fallback link (normalized to 91XXXXXXXXXX)
  const openWhatsAppManualFallback = (student: Student) => {
    let digits = (student.phone || '').replace(/\D/g, '')
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
    if (digits.length === 10) digits = `91${digits}`
    if (!/^91[6-9]\d{9}$/.test(digits)) {
      setNotice({ type: 'error', message: 'Please enter a valid 10-digit Indian mobile number first.' })
      return
    }
    const fullUrl = typeof window !== 'undefined' ? `${window.location.origin}${student.pdfUrl}` : student.pdfUrl
    const message = encodeURIComponent(
      `Hello ${student.name}!\n\nYour Matrix Academy test results for *${test?.title}* are ready!\n\n` +
      `Score: *${student.score}*\n` +
      `Download Result Sheet: ${fullUrl}\n\n` +
      `— Matrix Academy, ${test?.branch}`
    )
    window.open(`https://wa.me/${digits}?text=${message}`, '_blank')
  }

  // Send WhatsApp PDFs to ALL eligible verified students automatically
  const handleSendAllWhatsApp = async (forceResend = false) => {
    if (!test || !test.students) return
    const liveRes = await fetch('/api/whatsapp', { cache: 'no-store' }).catch(() => null)
    const liveWa = liveRes && liveRes.ok ? await liveRes.json() : waStatus
    setWaStatus(liveWa)

    if (liveWa.status !== 'connected') {
      await handleConnectWhatsApp()
      return
    }
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sendAll: true, forceResend })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Failed to start batch WhatsApp dispatch' })
        return
      }
      if (data.alreadySentAll && !forceResend) {
        if (confirm(`All ${data.validCount} verified student(s) already show Sent. Re-send Result PDFs to everyone anyway?`)) {
          await handleSendAllWhatsApp(true)
        }
        return
      }
      await fetchWaStatus()
      setNotice({ type: 'info', message: 'Started auto PDF WhatsApp dispatch in background.' })
    } catch (err: any) {
      setNotice({ type: 'error', message: err.message || 'Error starting WhatsApp batch dispatch' })
    }
  }

  // Save approved answer key
  const handleApproveKey = async () => {
    try {
      await fetch(`/api/teacher/tests/${testId}/answer-key`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answerKey, approved: true })
      })
      setKeyApproved(true)
      setEditingKey(false)
    } catch (e) {
      console.error('Failed approving key:', e)
    }
  }

  // Refine key with real Gemini AI prompt
  const handleRefineWithAI = async () => {
    const instruction = aiPrompt.trim()
    if (!instruction) return
    setRefiningKey(true)
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/answer-key/refine`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, answerKey })
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setNotice({ type: 'error', message: data.error || 'Failed to refine answer key with AI' })
        return
      }
      setAnswerKey(data.answerKey)
      setKeyApproved(false)
      setAiPrompt('')
      if (test && data.answerKeyPdfUrl) {
        setTest({ ...test, answerKeyPdfUrl: data.answerKeyPdfUrl })
      }
      setNotice({
        type: 'success',
        message: `Marking scheme updated by ${data.model || 'Gemini'}. Review and click "Approve & Lock Key".`
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error refining answer key'
      setNotice({ type: 'error', message: msg })
    } finally {
      setRefiningKey(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary-500 border-t-transparent"></div>
          <p className="text-slate-500 text-sm mt-3">Loading Assessment Room...</p>
        </div>
      </div>
    )
  }

  if (!test) {
    return (
      <div className="min-h-screen bg-slate-50 py-16 text-center">
        <h2 className="text-xl font-bold text-slate-800">Test Not Found</h2>
        <Link href="/teacher" className="text-primary-600 font-semibold text-sm mt-3 inline-block">
          ← Back to Teacher Dashboard
        </Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="container mx-auto px-4 max-w-7xl">
        <div className="mb-4">
          <NoticeBanner notice={notice} onClose={() => setNotice(null)} />
        </div>
        {/* Back navigation & Header */}
        <div className="mb-6">
          <Link
            href="/teacher"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 mb-3 transition-colors"
          >
            <ArrowLeft size={14} /> Back to All Assessments
          </Link>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/90 shadow-sm">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-primary-100 text-primary-800">
                  {test.class} • {test.subject}
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {test.branch} Branch
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                  <CheckCircle2 size={12} /> {test.students.length} Graded Papers
                </span>
                {!permissions.grade && !permissions.editScore && !permissions.editKey && !permissions.sendWhatsapp && (
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    View Only
                  </span>
                )}
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {test.title}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Total Exam Marks: <span className="font-bold text-slate-800">{test.totalMarks} Marks</span> • AI Marking Scheme: <span className="text-emerald-600 font-bold">Teacher Approved</span>
              </p>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              {test.questionPaperUrl && (
                <a
                  href={test.questionPaperUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-3.5 py-2 rounded-xl text-xs transition-colors"
                >
                  <FileText size={14} /> Question Paper PDF
                </a>
              )}
              {test.answerKeyPdfUrl && (
                <a
                  href={test.answerKeyPdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-3.5 py-2 rounded-xl text-xs transition-colors"
                >
                  <ExternalLink size={14} /> Answer Key PDF
                </a>
              )}
              {isOrgAdmin && (
                <button
                  onClick={handleConnectWhatsApp}
                  className={`inline-flex items-center gap-1.5 font-bold px-3.5 py-2 rounded-xl text-xs border transition-all ${
                    waStatus.status === 'connected'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <Phone size={13} />
                  {waStatus.status === 'connected'
                    ? `Bot Connected (${waStatus.connectedPhone || 'Online'})`
                    : 'Connect WhatsApp Bot'}
                </button>
              )}
              {permissions.sendWhatsapp && (
                <button
                  onClick={() => handleSendAllWhatsApp(false)}
                  disabled={Boolean(waStatus.batch?.running)}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-sm transition-all disabled:opacity-50"
                >
                  <MessageSquare size={14} />
                  {waStatus.batch?.running && waStatus.batch?.testId === testId
                    ? `Sending PDFs (${waStatus.batch.completed}/${waStatus.batch.total})...`
                    : 'Auto-Send All PDFs (₹0)'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Workflow Tabs */}
        <div className="flex border-b border-slate-200 mb-6 gap-2">
          <button
            onClick={() => setActiveTab('results')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'results'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>3. Graded Results & WhatsApp</span>
            <span className="bg-primary-100 text-primary-800 text-xs px-2 py-0.5 rounded-full font-bold">
              {test.students.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('key')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'key'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>1. Answer Key & Marking Scheme</span>
            {keyApproved && <Check size={14} className="text-emerald-500" />}
          </button>

          <button
            onClick={() => setActiveTab('upload')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
              activeTab === 'upload'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>2. Upload Student Answer Sheets</span>
            <span className="bg-slate-100 text-slate-600 text-xs px-2 py-0.5 rounded-full font-medium">
              Zero Typing
            </span>
          </button>
        </div>

        {/* TAB 1: ANSWER KEY & REVIEW */}
        {activeTab === 'key' && (
          <div className="space-y-6">
            {answerKey.length === 0 ? (
              <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center max-w-xl mx-auto shadow-sm">
                <div className="inline-flex p-3 bg-primary-50 text-primary-600 rounded-2xl mb-4">
                  <FileText size={36} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">
                  Upload Question Paper PDF
                </h3>
                <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                  Upload the exam question paper (.pdf). Gemini Flash will read each question and automatically generate a step-by-step marking scheme for your review and approval.
                </p>

                {generatingKey ? (
                  <div className="p-6 bg-slate-50 rounded-xl border border-slate-200">
                    <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary-500 border-t-transparent mb-2"></div>
                    <p className="text-xs font-bold text-slate-700">
                      Analyzing Question Paper with Gemini Flash...
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Generating step-by-step solutions and marks allocation...
                    </p>
                  </div>
                ) : permissions.editKey ? (
                  <label className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs px-5 py-3 rounded-xl cursor-pointer shadow-sm transition-all">
                    <Upload size={16} /> Choose Question Paper (.pdf)
                    <input
                      type="file"
                      accept=".pdf"
                      className="hidden"
                      onChange={handleUploadQuestionPaper}
                    />
                  </label>
                ) : (
                  <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 inline-block">
                    Only the test owner or admin can upload the question paper.
                  </p>
                )}
              </div>
            ) : (
              <>
                {/* Back & Forth AI refinement prompt box */}
                {permissions.editKey && (
            <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 p-5 rounded-2xl">
              <div className="flex items-center gap-2 mb-2">
                <Sparkles size={18} className="text-primary-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Teacher Control: Refine Marking Scheme with AI
                </h3>
              </div>
              <p className="text-xs text-slate-600 mb-3">
                Teacher decides the exact answers. Type any adjustments (e.g. <i>&quot;Give 1 mark for alternate method in Q11&quot;</i> or <i>&quot;Deduct 0.5 if unit is missing in Q1&quot;</i>) and AI will adapt the grading rules.
              </p>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Tell AI how to adjust marking points..."
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && aiPrompt.trim() && !refiningKey) {
                      handleRefineWithAI()
                    }
                  }}
                  className="flex-1 bg-white border border-slate-200 text-slate-800 text-sm rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-sm"
                />
                <button
                  onClick={handleRefineWithAI}
                  disabled={refiningKey || !aiPrompt}
                  className="bg-primary-600 hover:bg-primary-700 text-white font-semibold text-xs px-5 py-2.5 rounded-xl shadow-sm disabled:opacity-50 transition-all flex items-center gap-1.5"
                >
                  <RefreshCw size={14} className={refiningKey ? 'animate-spin' : ''} />
                  <span>Update Scheme</span>
                </button>
              </div>
            </div>
                )}

            {/* Answer Key Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    Marking Scheme Steps & Solutions
                  </h3>
                  <p className="text-xs text-slate-500">
                    Review every step. Each student paper will be strictly checked against these points.
                  </p>
                </div>

                {permissions.editKey ? (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setEditingKey(!editingKey)}
                      className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                    >
                      <Edit2 size={13} /> {editingKey ? 'Done Editing' : 'Edit Cells'}
                    </button>
                    <button
                      onClick={handleApproveKey}
                      className="inline-flex items-center gap-1 text-xs font-bold px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                    >
                      <CheckCircle2 size={13} /> {keyApproved ? 'Key Approved ✅' : 'Approve & Lock Key'}
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                    View Only Key
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-700">
                  <thead className="bg-slate-100/80 text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4 w-20 text-center">Q No.</th>
                      <th className="py-3 px-4 w-64">Correct Answer</th>
                      <th className="py-3 px-4">Step-by-Step Marking Points</th>
                      <th className="py-3 px-4 w-24 text-center">Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {answerKey.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-bold text-center text-slate-900 bg-slate-50/50">
                          {item.question}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800 align-top">
                          {editingKey ? (
                            <input
                              type="text"
                              value={item.correct_answer}
                              onChange={(e) => {
                                const updated = [...answerKey]
                                updated[idx].correct_answer = e.target.value
                                setAnswerKey(updated)
                              }}
                              className="w-full border border-slate-200 rounded p-1 text-xs font-medium"
                            />
                          ) : (
                            item.correct_answer
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 align-top">
                          <ul className="space-y-1 list-disc list-inside">
                            {item.marking_points?.map((pt, pIdx) => (
                              <li key={pIdx}>{pt}</li>
                            ))}
                          </ul>
                        </td>
                        <td className="py-3 px-4 font-bold text-center text-slate-900 align-top">
                          {item.total_marks}M
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    )}

        {/* TAB 2: UPLOAD ANSWER SHEETS */}
        {activeTab === 'upload' && (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Student Self-Upload Link Card */}
            <div className="bg-gradient-to-r from-emerald-50 to-teal-50 p-5 rounded-2xl border border-emerald-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Link2 size={16} className="text-emerald-700" />
                  <h3 className="text-sm font-extrabold text-emerald-950">
                    Share Student Self-Upload Link
                  </h3>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      test.submissionsOpen === false
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-emerald-200 text-emerald-900'
                    }`}
                  >
                    {test.submissionsOpen === false ? 'Closed' : 'Open'}
                  </span>
                </div>
                <p className="text-xs text-emerald-800">
                  Students enter Name + WhatsApp number, snap/upload pages, preview &amp; edit before closing. Zero OCR phone mistakes!
                </p>
                <p className="text-[11px] font-mono text-emerald-900 bg-white/80 border border-emerald-200 rounded-lg px-2.5 py-1 inline-block">
                  {typeof window !== 'undefined' ? `${window.location.origin}/submit/${testId}` : `/submit/${testId}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyStudentLink}
                  className="inline-flex items-center gap-1.5 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs px-3.5 py-2 rounded-xl"
                >
                  {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                  {copiedLink ? 'Copied!' : 'Copy Link'}
                </button>
                <a
                  href={`/submit/${testId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs px-3 py-2 rounded-xl"
                >
                  <ExternalLink size={13} /> Open
                </a>
                {permissions.toggleUploads && (
                  <button
                    type="button"
                    onClick={handleToggleSubmissions}
                    className={`inline-flex items-center gap-1.5 font-bold text-xs px-3.5 py-2 rounded-xl ${
                      test.submissionsOpen === false
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {test.submissionsOpen === false ? <Unlock size={13} /> : <Lock size={13} />}
                    {test.submissionsOpen === false ? 'Re-open' : 'Close Uploads'}
                  </button>
                )}
              </div>
            </div>

            {permissions.grade ? (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-5">
              <div className="text-center">
                <div className="inline-flex p-3 bg-primary-50 text-primary-600 rounded-2xl mb-3">
                  <Upload size={28} />
                </div>
                <h2 className="text-xl font-bold text-slate-900 mb-1">
                  Teacher Backup Upload
                </h2>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Upload PDFs or snap/preview camera photos directly (zoom, rotate, reorder, or delete blurry pages before grading).
                </p>
              </div>

              <AnswerSheetPicker
                mode={uploadMode}
                onModeChange={setUploadMode}
                pdfFile={null}
                onPdfFileChange={() => {}}
                photos={uploadPhotos}
                onPhotosChange={setUploadPhotos}
                allowMultiplePdfs={true}
                extraPdfFiles={uploadFiles}
                onExtraPdfFilesChange={setUploadFiles}
                disabled={gradingInProgress}
              />

              {((uploadMode === 'camera' && uploadPhotos.length > 0) ||
                (uploadMode === 'pdf' && uploadFiles.length > 0)) && (
                <button
                  onClick={handleStartGrading}
                  disabled={gradingInProgress}
                  className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-3 rounded-xl text-xs shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
                >
                  <Sparkles size={16} className={gradingInProgress ? 'animate-spin' : ''} />
                  {gradingInProgress
                    ? 'Grading with Free Gemini Keys (Please wait)...'
                    : uploadMode === 'camera'
                      ? `Combine ${uploadPhotos.length} Photo(s) & Grade`
                      : `Start AI Batch Grading (${uploadFiles.length} PDF)`}
                </button>
              )}
            </div>
            ) : (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
                View-only access: ask the test owner, a branch teacher, or admin to upload or grade answer sheets.
              </div>
            )}
          </div>
        )}

        {/* TAB 3: RESULTS & WHATSAPP DISPATCH */}
        {activeTab === 'results' && (
          <div className="space-y-6">
            
            {/* Free WhatsApp Bot Banner */}
            <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-600 text-white rounded-xl">
                  <MessageSquare size={20} />
                </div>
                <div>
                  <h4 className="font-bold text-emerald-950 text-sm">
                    Auto PDF WhatsApp Bot ({waStatus.status === 'connected' ? `Connected: ${waStatus.connectedPhone || 'Office'}` : 'QR Scan Required Once'})
                  </h4>
                  <p className="text-xs text-emerald-800">
                    {waStatus.batch?.running && waStatus.batch?.testId === testId
                      ? `Dispatching PDFs sequentially with anti-ban delay: ${waStatus.batch.completed}/${waStatus.batch.total} done (Sent: ${waStatus.batch.sent}, Failed: ${waStatus.batch.failed}) — Current: ${waStatus.batch.currentStudent}`
                      : 'Sends the actual Result Sheet PDF file directly to each verified 10-digit student WhatsApp number with 5–8s delay.'}
                  </p>
                </div>
              </div>

              {isOrgAdmin && (
                <button
                  onClick={handleConnectWhatsApp}
                  className="text-xs font-bold bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-100 px-3 py-1.5 rounded-lg whitespace-nowrap shadow-2xs transition-colors"
                >
                  {waStatus.status === 'connected' ? 'Bot Status' : 'Scan QR to Connect'}
                </button>
              )}
            </div>

            {/* Live Background Grading Progress Banner */}
            {gradingJob && (gradingJob.running || gradingJob.completed > 0) && (
              <div className="bg-blue-50 border border-blue-200 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Sparkles size={18} className={`text-primary-600 shrink-0 ${gradingJob.running ? 'animate-spin' : ''}`} />
                  <div>
                    <h4 className="font-bold text-slate-900 text-sm">
                      {gradingJob.running
                        ? `AI Grading Queue Running (${gradingJob.completed}/${gradingJob.total})`
                        : `Last Batch Finished: ${gradingJob.succeeded} graded, ${gradingJob.failed} failed`}
                    </h4>
                    <p className="text-xs text-slate-600">
                      {gradingJob.running
                        ? `Currently checking: ${gradingJob.currentLabel}. You can leave this tab open — results update automatically.`
                        : gradingJob.errors.length > 0
                          ? `Errors: ${gradingJob.errors.join(' | ')}`
                          : 'All queued answer sheets checked cleanly!'}
                    </p>
                  </div>
                </div>
                <div className="w-full sm:w-44 bg-blue-200/70 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-primary-600 h-2 transition-all duration-500"
                    style={{
                      width: `${gradingJob.total > 0 ? Math.round((gradingJob.completed / gradingJob.total) * 100) : 0}%`
                    }}
                  />
                </div>
              </div>
            )}

            {/* Students Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    Student Result Sheets ({test.students.length} Papers)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Names & scores automatically calculated. Click any phone number to edit if student wrote messy digits.
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {permissions.grade && test.students.some((s) => (s.status === 'submitted' || s.score === 'Pending') && s.submissionFile) && (
                    <button
                      onClick={handleGradeAllPending}
                      disabled={Boolean(gradingJob?.running)}
                      className="inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl disabled:opacity-50"
                    >
                      <Sparkles size={13} />
                      Grade All Pending (
                      {
                        test.students.filter(
                          (s) => (s.status === 'submitted' || s.score === 'Pending') && s.submissionFile
                        ).length
                      }
                      )
                    </button>
                  )}
                  <div className="text-xs text-slate-500 font-semibold">
                    Exam Total: <span className="text-slate-800 font-bold">{test.totalMarks} Marks</span>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-700">
                  <thead className="bg-slate-100/80 text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4 w-12 text-center">#</th>
                      <th className="py-3 px-4">Student Name</th>
                      <th className="py-3 px-4">WhatsApp Phone</th>
                      <th className="py-3 px-4 text-center">Score</th>
                      <th className="py-3 px-4 text-center">Result PDF</th>
                      <th className="py-3 px-4 text-center">WhatsApp Delivery</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {test.students.map((student, idx) => {
                      const isEditing = editingStudentId === student.id
                      return (
                        <tr key={student.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 text-center text-xs text-slate-400 font-medium">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">
                            {student.name}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-600">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editPhoneValue}
                                  onChange={(e) => setEditPhoneValue(e.target.value)}
                                  className="w-36 border border-slate-300 rounded px-2 py-0.5 text-xs outline-none focus:ring-1 focus:ring-primary-500"
                                />
                                <button
                                  onClick={() => handleSavePhone(student.id)}
                                  className="text-emerald-600 hover:text-emerald-700 p-1"
                                >
                                  <Save size={14} />
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`font-mono ${student.phone ? 'text-slate-700' : 'text-slate-400 italic'}`}>
                                  {student.phone || 'Not on sheet'}
                                </span>
                                {student.phoneStatus === 'mismatch' && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                    Check!
                                  </span>
                                )}
                                {(!student.phone || student.phoneStatus === 'missing') && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                    Missing
                                  </span>
                                )}
                                {permissions.grade && (
                                  <button
                                    onClick={() => {
                                      setEditingStudentId(student.id)
                                      setEditPhoneValue(student.phone || '')
                                    }}
                                    className="text-slate-400 hover:text-slate-700 p-0.5"
                                    title="Edit phone number"
                                  >
                                    <Edit2 size={12} />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {editingScoreId === student.id ? (
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="text"
                                  value={editScoreValue}
                                  onChange={(e) => setEditScoreValue(e.target.value)}
                                  placeholder={`0-${test.totalMarks}`}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveScore(student.id)
                                    if (e.key === 'Escape') setEditingScoreId(null)
                                  }}
                                  className="w-20 border border-slate-300 rounded px-2 py-0.5 text-xs text-center outline-none focus:ring-1 focus:ring-primary-500"
                                  autoFocus
                                />
                                <button
                                  onClick={() => handleSaveScore(student.id)}
                                  className="text-emerald-600 hover:text-emerald-700 p-0.5"
                                  title="Save score"
                                >
                                  <Save size={13} />
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                {student.status === 'submitted' || student.score === 'Pending' ? (
                                  <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                    Pending
                                  </span>
                                ) : (
                                  <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                                    {student.score}
                                  </span>
                                )}
                                {student.scoreOverridden && (
                                  <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-purple-100 text-purple-800" title="Manually adjusted by teacher">
                                    Edited
                                  </span>
                                )}
                                {permissions.editScore && (
                                  <button
                                    onClick={() => {
                                      setEditingScoreId(student.id)
                                      setEditScoreValue(
                                        student.score && student.score !== 'Pending'
                                          ? student.score.split('/')[0]
                                          : ''
                                      )
                                    }}
                                    className="text-slate-400 hover:text-slate-700 p-0.5"
                                    title="Override score manually"
                                  >
                                    <Edit2 size={11} />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex flex-wrap items-center justify-center gap-1.5">
                              {student.status === 'submitted' || !student.pdfUrl ? (
                                permissions.grade ? (
                                  <button
                                    onClick={() => handleGradeSingleSubmitted(student.id)}
                                    disabled={gradingStudentId === student.id}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-white bg-primary-600 hover:bg-primary-700 px-3 py-1.5 rounded-lg disabled:opacity-50"
                                  >
                                    <Sparkles size={12} className={gradingStudentId === student.id ? 'animate-spin' : ''} />
                                    {gradingStudentId === student.id ? 'Grading...' : 'Grade Now'}
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400 font-medium">Pending</span>
                                )
                              ) : (
                                <a
                                  href={student.pdfUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-primary-600 hover:text-primary-700 bg-primary-50 hover:bg-primary-100 px-2.5 py-1 rounded-lg transition-colors"
                                >
                                  <Eye size={12} /> Result
                                </a>
                              )}
                              {student.submissionFile && (
                                <a
                                  href={`/api/teacher/tests/${testId}/submissions/${student.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded-lg transition-colors"
                                  title="Inspect raw uploaded answer sheet"
                                >
                                  <FileText size={11} /> Raw
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-2">
                              {student.whatsappStatus === 'sent' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                  <Check size={12} /> Sent
                                </span>
                              ) : student.whatsappStatus === 'sending' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                                  <RefreshCw size={11} className="animate-spin" /> Sending
                                </span>
                              ) : student.whatsappStatus === 'failed' ? (
                                <span
                                  className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200"
                                  title={student.whatsappError || 'Failed'}
                                >
                                  <AlertCircle size={12} /> Failed
                                </span>
                              ) : !student.phone || student.whatsappStatus === 'missing_phone' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                  No Phone
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
                                  Ready
                                </span>
                              )}

                              {permissions.sendWhatsapp && (
                                <>
                                  <button
                                    onClick={() => handleSendPdfViaBot(student)}
                                    disabled={!student.phone || !student.pdfUrl || sendingStudentId === student.id}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-100/70 hover:bg-emerald-200/80 px-2.5 py-1 rounded-lg transition-all disabled:opacity-40"
                                    title="Auto-send Result PDF attachment via WhatsApp Bot"
                                  >
                                    <Send size={11} />
                                    {sendingStudentId === student.id ? 'Sending...' : 'Send PDF'}
                                  </button>
                                  <button
                                    onClick={() => openWhatsAppManualFallback(student)}
                                    disabled={!student.phone || !student.pdfUrl}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700 px-1.5 py-1 rounded-md hover:bg-slate-100 disabled:opacity-40"
                                    title="Open manual wa.me link"
                                  >
                                    <ExternalLink size={11} />
                                  </button>
                                </>
                              )}
                              {permissions.grade && (
                                <button
                                  onClick={() => handleDeleteStudent(student)}
                                  className="inline-flex items-center text-rose-500 hover:text-rose-700 p-1 rounded-md hover:bg-rose-50"
                                  title="Remove student row"
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* WHATSAPP QR CONNECT MODAL */}
        {isQrModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-6 text-center">
              <h3 className="text-lg font-extrabold text-slate-900 mb-1">
                Connect Matrix WhatsApp Bot
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Scan once with the coaching office WhatsApp number (Linked Devices). Session saves locally.
              </p>

              {waStatus.status === 'connected' ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 mb-5">
                  <CheckCircle2 size={36} className="text-emerald-600 mx-auto mb-2" />
                  <p className="text-sm font-bold text-emerald-900">
                    Connected: {waStatus.connectedName || 'Matrix Office'}
                  </p>
                  <p className="text-xs font-mono text-emerald-700 mt-1">
                    {waStatus.connectedPhone}
                  </p>
                </div>
              ) : waStatus.qrDataUrl ? (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={waStatus.qrDataUrl}
                    alt="WhatsApp Web QR Code"
                    className="w-56 h-56 mx-auto rounded-lg"
                  />
                  <p className="text-[11px] text-slate-500 mt-2">
                    WhatsApp -&gt; Settings -&gt; Linked Devices -&gt; Link a Device
                  </p>
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-8 mb-4">
                  <RefreshCw size={28} className="animate-spin text-primary-600 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-slate-600">
                    Starting WhatsApp Web socket &amp; generating QR...
                  </p>
                </div>
              )}

              {waStatus.lastError && (
                <p className="text-xs text-rose-600 font-medium mb-3">{waStatus.lastError}</p>
              )}

              <div className="flex items-center justify-center gap-2">
                {waStatus.status === 'connected' && (
                  <button
                    onClick={handleLogoutWhatsApp}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                  >
                    Disconnect / Unlink
                  </button>
                )}
                <button
                  onClick={() => setIsQrModalOpen(false)}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
