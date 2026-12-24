'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, KeyRound, Lock, MessageSquare, Phone } from 'lucide-react'
import NoticeBanner, { NoticeState } from '@/components/ui/NoticeBanner'

type LoginTab = 'password' | 'otp' | 'reset'

export default function TeacherLoginPage() {
  const router = useRouter()
  const [tab, setTab] = useState<LoginTab>('password')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [waBotConnected, setWaBotConnected] = useState(false)
  const [passcodeEnabled, setPasscodeEnabled] = useState(false)
  const [showPasscodeFallback, setShowPasscodeFallback] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<NoticeState | null>(null)

  useEffect(() => {
    fetch('/api/teacher/auth', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.waBotConnected) setWaBotConnected(true)
        if (d?.passcodeEnabled) setPasscodeEnabled(true)
      })
      .catch(() => {})
  }, [])

  const finishLogin = () => {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
    const nextPath = params?.get('next') || '/teacher'
    router.push(nextPath.startsWith('/teacher') ? nextPath : '/teacher')
    router.refresh()
  }

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'password_login', phone, password })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Login failed.' })
        return
      }
      finishLogin()
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Login error' })
    } finally {
      setLoading(false)
    }
  }

  const handleRequestOtp = async () => {
    setNotice(null)
    setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_otp',
          phone,
          purpose: tab === 'reset' ? 'reset' : 'login'
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Could not send OTP.' })
        return
      }
      setOtpSent(true)
      setNotice({ type: 'success', message: data.message || 'OTP sent on WhatsApp.' })
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'OTP error' })
    } finally {
      setLoading(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: tab === 'reset' ? 'reset_password_otp' : 'verify_otp',
          phone,
          code: otpCode,
          newPassword: tab === 'reset' ? newPassword : undefined
        })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'OTP verification failed.' })
        return
      }
      finishLogin()
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Verify error' })
    } finally {
      setLoading(false)
    }
  }

  const handlePasscodeLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    setLoading(true)
    try {
      const res = await fetch('/api/teacher/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'passcode_login', passcode })
      })
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Incorrect passcode.' })
        return
      }
      finishLogin()
    } catch (err: unknown) {
      setNotice({ type: 'error', message: err instanceof Error ? err.message : 'Login error' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-7 max-w-sm w-full space-y-5">
        <div className="text-center">
          <div className="inline-flex p-3 bg-primary-50 text-primary-600 rounded-2xl mb-3">
            <Lock size={28} />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Matrix Academy Portal</h1>
          <p className="text-xs text-slate-500 mt-1">
            Sign in with your registered WhatsApp phone number.
          </p>
        </div>

        <NoticeBanner notice={notice} onClose={() => setNotice(null)} />

        {!showPasscodeFallback ? (
          <>
            {/* Mode Tabs */}
            <div className="grid grid-cols-3 p-1 bg-slate-100 rounded-xl text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setTab('password')
                  setNotice(null)
                }}
                className={`py-1.5 rounded-lg transition-all ${
                  tab === 'password' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                }`}
              >
                Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('otp')
                  setOtpSent(false)
                  setNotice(null)
                }}
                className={`py-1.5 rounded-lg transition-all ${
                  tab === 'otp' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                }`}
              >
                WA OTP
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('reset')
                  setOtpSent(false)
                  setNotice(null)
                }}
                className={`py-1.5 rounded-lg transition-all ${
                  tab === 'reset' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
                }`}
              >
                Reset
              </button>
            </div>

            {tab === 'password' ? (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Phone size={12} /> Phone Number (10 digits)
                  </label>
                  <input
                    type="tel"
                    required
                    autoFocus
                    placeholder="9876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <KeyRound size={12} /> Password
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !phone || !password}
                  className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                  <ArrowRight size={15} />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {!waBotConnected && (
                  <p className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
                    WhatsApp bot is currently offline. Use Password login or ask Admin to connect WhatsApp first.
                  </p>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Phone size={12} /> Registered WhatsApp Number
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      required
                      placeholder="9876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="flex-1 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-mono outline-none focus:ring-2 focus:ring-primary-500"
                    />
                    <button
                      type="button"
                      onClick={handleRequestOtp}
                      disabled={loading || !phone}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 rounded-xl disabled:opacity-50 shrink-0 inline-flex items-center gap-1"
                    >
                      <MessageSquare size={13} /> Send
                    </button>
                  </div>
                </div>

                {otpSent && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        6-Digit OTP
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        placeholder="123456"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-mono tracking-widest text-center outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    </div>
                    {tab === 'reset' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          New Password (min 6 chars)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6 || (tab === 'reset' && newPassword.length < 6)}
                      className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>{loading ? 'Verifying...' : tab === 'reset' ? 'Reset & Sign In' : 'Verify & Sign In'}</span>
                      <ArrowRight size={15} />
                    </button>
                  </>
                )}
              </form>
            )}
          </>
        ) : (
          <form onSubmit={handlePasscodeLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Admin Break-Glass Passcode
              </label>
              <input
                type="password"
                required
                autoFocus
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !passcode}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-sm"
            >
              Enter with Passcode
            </button>
          </form>
        )}

        {passcodeEnabled && (
          <div className="pt-2 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={() => {
                setShowPasscodeFallback(!showPasscodeFallback)
                setNotice(null)
              }}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline"
            >
              {showPasscodeFallback ? 'Back to Phone login' : 'Use admin passcode instead'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
