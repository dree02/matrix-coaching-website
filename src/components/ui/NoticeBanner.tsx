'use client'

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

export type NoticeType = 'success' | 'error' | 'info'

export interface NoticeState {
  type: NoticeType
  message: string
}

export default function NoticeBanner({
  notice,
  onClose
}: {
  notice: NoticeState | null
  onClose: () => void
}) {
  if (!notice) return null

  const styles =
    notice.type === 'success'
      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
      : notice.type === 'error'
        ? 'bg-rose-50 border-rose-200 text-rose-900'
        : 'bg-blue-50 border-blue-200 text-blue-900'

  const Icon =
    notice.type === 'success'
      ? CheckCircle2
      : notice.type === 'error'
        ? AlertCircle
        : Info

  return (
    <div
      role={notice.type === 'error' ? 'alert' : 'status'}
      className={`border rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs font-semibold shadow-xs ${styles}`}
    >
      <div className="flex items-start gap-2">
        <Icon size={15} className="shrink-0 mt-0.5" />
        <span>{notice.message}</span>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="p-0.5 rounded hover:bg-black/5 shrink-0"
        aria-label="Dismiss notification"
      >
        <X size={14} />
      </button>
    </div>
  )
}
