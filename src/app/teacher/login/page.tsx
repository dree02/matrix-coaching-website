'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Lock, ArrowRight } from 'lucide-react'

export default function TeacherLoginPage() {
  const router = useRouter()
  const [passcode, setPasscode] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode })
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'Incorrect passcode.')
        return
      }
      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
      const nextPath = params?.get('next') || '/teacher'
      router.push(nextPath.startsWith('/teacher') ? nextPath : '/teacher')
      router.refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 max-w-sm w-full space-y-5"
      >
        <div className="text-center">
          <div className="inline-flex p-3 bg-primary-50 text-primary-600 rounded-2xl mb-3">
            <Lock size={28} />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Teacher Portal Login</h1>
          <p className="text-xs text-slate-500 mt-1">
            Enter your Matrix Academy teacher passcode to manage tests and WhatsApp dispatch.
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Passcode</label>
          <input
            type="password"
            required
            autoFocus
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Enter teacher passcode"
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>

        {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={loading || !passcode}
          className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <span>{loading ? 'Checking...' : 'Enter Teacher Portal'}</span>
          <ArrowRight size={15} />
        </button>
      </form>
    </div>
  )
}
