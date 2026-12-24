'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileCheck2,
  Lock,
  Phone,
  RefreshCw,
  Upload,
  User
} from 'lucide-react'
import AnswerSheetPicker, { PhotoPageItem } from '@/components/upload/AnswerSheetPicker'
import NoticeBanner, { NoticeState } from '@/components/ui/NoticeBanner'

interface PublicTestInfo {
  id: string
  title: string
  branch: string
  class: string
  subject: string
  totalMarks: number
  submissionsOpen: boolean
}

interface ExistingSubmission {
  submissionId: string
  editToken: string
  studentName: string
  phone: string
  fileName: string
  pageCount: number | null
  submittedAt: string | null
  submissionMode: 'pdf' | 'camera'
  previewUrl: string
  canEdit: boolean
  isGraded?: boolean
  score?: string | null
}

const BLACKLISTED_PHONES = new Set(['9212355118', '9212355119'])

function cleanTenDigits(raw: string): string | null {
  let d = raw.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (!/^[6-9]\d{9}$/.test(d)) return null
  if (BLACKLISTED_PHONES.has(d)) return null
  return d
}

export default function StudentSubmitPage() {
  const params = useParams()
  const testId = params?.id as string

  const [test, setTest] = useState<PublicTestInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [studentName, setStudentName] = useState('')
  const [phone, setPhone] = useState('')
  const [mode, setMode] = useState<'pdf' | 'camera'>('camera')
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [photos, setPhotos] = useState<PhotoPageItem[]>([])
  const [submitting, setSubmitting] = useState(false)

  const [submitted, setSubmitted] = useState<ExistingSubmission | null>(null)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState<NoticeState | null>(null)

  const storageKey = `matrix_sub_${testId}`

  useEffect(() => {
    if (!testId) return
    const load = async () => {
      try {
        setLoading(true)
        let savedQuery = ''
        if (typeof window !== 'undefined') {
          const raw = localStorage.getItem(storageKey)
          if (raw) {
            try {
              const saved = JSON.parse(raw)
              if (saved?.submissionId && saved?.editToken) {
                savedQuery = `?submissionId=${encodeURIComponent(saved.submissionId)}&token=${encodeURIComponent(saved.editToken)}`
              }
            } catch {
              localStorage.removeItem(storageKey)
            }
          }
        }

        const res = await fetch(`/api/submit/${testId}${savedQuery}`, { cache: 'no-store' })
        const data = await res.json()
        if (!res.ok) {
          setErrorMsg(data.error || 'Could not load this test.')
          return
        }
        setTest(data.test)
        if (data.existingSubmission) {
          setSubmitted(data.existingSubmission)
          setStudentName(data.existingSubmission.studentName || '')
          setPhone(data.existingSubmission.phone || '')
          setMode(data.existingSubmission.submissionMode || 'camera')
        }
      } catch (e: unknown) {
        setErrorMsg(e instanceof Error ? e.message : 'Network error loading test.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [testId, storageKey])

  const hasNewFiles = mode === 'pdf' ? Boolean(pdfFile) : photos.length > 0
  const digitsOk = cleanTenDigits(phone) !== null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    if (!studentName.trim()) {
      setNotice({ type: 'error', message: 'Please enter your full name.' })
      return
    }
    if (!digitsOk) {
      setNotice({ type: 'error', message: 'Please enter a valid 10-digit WhatsApp mobile number (not coaching center number).' })
      return
    }
    if (!hasNewFiles && !submitted) {
      setNotice({
        type: 'error',
        message: mode === 'pdf' ? 'Please choose a PDF file.' : 'Please snap or add at least one photo.'
      })
      return
    }

    setSubmitting(true)
    try {
      const fd = new FormData()
      fd.append('studentName', studentName.trim())
      fd.append('phone', phone.trim())
      fd.append('mode', mode)
      if (submitted?.submissionId && submitted?.editToken) {
        fd.append('submissionId', submitted.submissionId)
        fd.append('editToken', submitted.editToken)
      }
      if (mode === 'pdf' && pdfFile) {
        fd.append('files', pdfFile)
      } else if (mode === 'camera' && photos.length > 0) {
        photos.forEach((p) => fd.append('files', p.file))
        fd.append('rotations', JSON.stringify(photos.map((p) => p.rotation)))
      }

      const res = await fetch(`/api/submit/${testId}`, {
        method: 'POST',
        body: fd
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setNotice({ type: 'error', message: data.error || 'Submission failed. Please try again.' })
        return
      }

      const savedSub: ExistingSubmission = {
        submissionId: data.submissionId,
        editToken: data.editToken,
        studentName: data.studentName,
        phone: data.phone,
        fileName: data.fileName,
        pageCount: data.pageCount,
        submittedAt: data.submittedAt,
        submissionMode: mode,
        previewUrl: data.previewUrl,
        canEdit: Boolean(data.canEdit)
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ submissionId: data.submissionId, editToken: data.editToken })
        )
      }

      photos.forEach((p) => URL.revokeObjectURL(p.url))
      setPhotos([])
      setPdfFile(null)
      setSubmitted(savedSub)
      setEditing(false)
      setNotice({ type: 'success', message: 'Answer sheet saved! Review the preview below.' })
    } catch (err: unknown) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error uploading answer sheet.'
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary-500 border-t-transparent"></div>
          <p className="text-sm text-slate-500 mt-3">Loading Matrix Academy upload form...</p>
        </div>
      </div>
    )
  }

  if (errorMsg || !test) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center shadow-sm">
          <AlertCircle size={40} className="text-rose-500 mx-auto mb-3" />
          <h1 className="text-lg font-extrabold text-slate-900">Upload Link Unavailable</h1>
          <p className="text-xs text-slate-500 mt-1">{errorMsg || 'Assessment not found.'}</p>
        </div>
      </div>
    )
  }

  const showPreviewView = Boolean(submitted && !editing)

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary-600">
            Matrix Academy • Student Answer Sheet Upload
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">{test.title}</h1>
          <p className="text-xs text-slate-500 mt-1">
            {test.class} • {test.subject} • {test.branch} • Max Marks: <b>{test.totalMarks}</b>
          </p>
        </div>

        <NoticeBanner notice={notice} onClose={() => setNotice(null)} />

        {/* Closed banner */}
        {!test.submissionsOpen && !submitted && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center">
            <Lock size={32} className="text-amber-600 mx-auto mb-2" />
            <h2 className="text-base font-bold text-amber-950">Submissions Closed</h2>
            <p className="text-xs text-amber-800 mt-1">
              Your teacher has closed uploads for this test. Contact your center if you need help.
            </p>
          </div>
        )}

        {/* SUBMITTED CONFIRMATION + LIVE UPLOADED PDF PREVIEW */}
        {showPreviewView && submitted && (
          <div className="space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={24} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-extrabold text-emerald-950">
                      Answer Sheet Uploaded!
                    </h2>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      <b>{submitted.studentName}</b> • {submitted.phone}
                      {submitted.pageCount ? ` • ${submitted.pageCount} page(s)` : ''}
                    </p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      Check the preview below carefully. If any page is blurry, missing, or rotated, click Edit to fix it before teacher closes submissions.
                    </p>
                  </div>
                </div>

                {submitted.canEdit && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs px-4 py-2 rounded-xl shrink-0"
                  >
                    <Edit3 size={14} /> Edit / Replace Pages
                  </button>
                )}
              </div>

              {submitted.isGraded && submitted.score && (
                <div className="mt-3 pt-3 border-t border-emerald-200 text-xs font-bold text-emerald-900">
                  Checked Score: {submitted.score} (editing locked after grading)
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCheck2 size={16} className="text-primary-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-800 truncate">
                    Uploaded PDF: {submitted.fileName}
                  </span>
                </div>
                <a
                  href={submitted.previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary-600 hover:text-primary-700 bg-primary-50 px-3 py-1.5 rounded-lg shrink-0"
                >
                  <ExternalLink size={12} /> Open Full PDF
                </a>
              </div>
              <iframe
                src={submitted.previewUrl}
                title="Submitted Answer Sheet Preview"
                className="w-full h-[520px] bg-slate-100"
              />
            </div>
          </div>
        )}

        {/* UPLOAD / EDIT FORM */}
        {test.submissionsOpen && !showPreviewView && (
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5"
          >
            {editing && submitted && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-blue-900">
                  Editing your submission ({submitted.fileName}). Leave files blank to keep current PDF and update only your Name/Phone, or upload new PDF/photos to replace it.
                </p>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="text-xs font-bold text-blue-700 underline shrink-0"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <User size={13} /> Student Full Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Radhika Sharma"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                  <Phone size={13} /> WhatsApp Number (10 digits)
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`w-full border rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:ring-2 ${
                    phone.length > 0 && !digitsOk
                      ? 'border-rose-400 focus:ring-rose-400'
                      : 'border-slate-300 focus:ring-primary-500'
                  }`}
                />
                {phone.length > 0 && !digitsOk && (
                  <p className="text-[11px] text-rose-600 mt-1">
                    Enter valid 10-digit mobile number starting with 6–9.
                  </p>
                )}
              </div>
            </div>

            <AnswerSheetPicker
              mode={mode}
              onModeChange={setMode}
              pdfFile={pdfFile}
              onPdfFileChange={setPdfFile}
              photos={photos}
              onPhotosChange={setPhotos}
              disabled={submitting}
            />

            <button
              type="submit"
              disabled={submitting || !studentName.trim() || !digitsOk || (!hasNewFiles && !submitted)}
              className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-3 rounded-xl text-sm shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-all"
            >
              {submitting ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  <span>{mode === 'camera' ? 'Combining photos & uploading...' : 'Uploading PDF...'}</span>
                </>
              ) : (
                <>
                  <Upload size={16} />
                  <span>{editing ? 'Save Updated Answer Sheet' : 'Submit Answer Sheet'}</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
