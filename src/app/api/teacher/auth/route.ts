import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import {
  getDb,
  hashOtp,
  hashPassword,
  logAudit,
  normalizeLoginPhone,
  verifyPassword
} from '@/lib/db'
import { deriveTeacherSessionToken, isAuthEnabled, TEACHER_COOKIE_NAME } from '@/lib/auth'
import {
  createUserSession,
  deleteSessionByRawToken,
  getCurrentUser,
  isPortalAuthRequired
} from '@/lib/session'
import { getWhatsAppStatus, sendOtpViaWhatsApp } from '@/lib/whatsapp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const OTP_TTL_MS = 5 * 60 * 1000
const OTP_COOLDOWN_MS = 45 * 1000
const OTP_MAX_ATTEMPTS = 5

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (forwardedProto) return forwardedProto === 'https'
  return req.url.startsWith('https://')
}

function setSessionCookie(res: NextResponse, req: Request, token: string, maxAgeSec: number) {
  res.cookies.set({
    name: TEACHER_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && isHttpsRequest(req),
    path: '/',
    maxAge: maxAgeSec
  })
}

export async function GET() {
  const authRequired = isPortalAuthRequired()
  const user = await getCurrentUser()
  const wa = getWhatsAppStatus()
  return NextResponse.json({
    authRequired,
    passcodeEnabled: isAuthEnabled(),
    authenticated: Boolean(user),
    user: user
      ? {
          id: user.id,
          name: user.name,
          phone: user.displayPhone,
          isAdmin: user.isAdmin,
          branches: user.branches,
          isDemoBypass: Boolean(user.isDemoBypass)
        }
      : null,
    waBotConnected: wa.status === 'connected'
  })
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || (body?.passcode ? 'passcode_login' : 'password_login'))
  const db = getDb()

  // Legacy TEACHER_PASSCODE break-glass login
  if (action === 'passcode_login') {
    if (!isAuthEnabled()) {
      return NextResponse.json({ error: 'Passcode login is not configured.' }, { status: 400 })
    }
    const submitted = String(body?.passcode || '').trim()
    const expected = (process.env.TEACHER_PASSCODE || '').trim()
    if (!submitted || submitted !== expected) {
      return NextResponse.json({ error: 'Incorrect passcode.' }, { status: 401 })
    }
    const token = await deriveTeacherSessionToken()
    logAudit({ action: 'passcode_login', target: 'organization:matrix' })
    const res = NextResponse.json({ success: true, authenticated: true })
    setSessionCookie(res, req, token, 60 * 60 * 24 * 7)
    return res
  }

  const phone = normalizeLoginPhone(body?.phone)
  if (!phone) {
    return NextResponse.json(
      { error: 'Please enter a valid 10-digit Indian mobile number.' },
      { status: 400 }
    )
  }

  // 1. Phone + Password Login
  if (action === 'password_login') {
    const password = String(body?.password || '')
    if (!password) {
      return NextResponse.json({ error: 'Please enter your password.' }, { status: 400 })
    }
    const user = db
      .prepare('SELECT id, phone, name, password_hash, active FROM users WHERE phone = ?')
      .get(phone) as
      | { id: string; phone: string; name: string; password_hash: string; active: number }
      | undefined

    if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
      return NextResponse.json({ error: 'Invalid phone number or password.' }, { status: 401 })
    }

    const { rawToken } = createUserSession(user.id)
    logAudit({ actorUserId: user.id, actorPhone: user.phone, action: 'login', target: user.id })
    const res = NextResponse.json({ success: true, authenticated: true })
    setSessionCookie(res, req, rawToken, 60 * 60 * 24 * 7)
    return res
  }

  // 2. Request WhatsApp OTP (for login or password reset)
  if (action === 'request_otp') {
    const purpose = body?.purpose === 'reset' ? 'reset' : 'login'
    const wa = getWhatsAppStatus()
    if (wa.status !== 'connected') {
      return NextResponse.json(
        {
          error:
            'WhatsApp bot is not connected right now. Please login with Phone + Password or ask Admin to link WhatsApp.'
        },
        { status: 503 }
      )
    }

    const existingOtp = db
      .prepare('SELECT created_at FROM otp_codes WHERE phone = ? AND purpose = ?')
      .get(phone, purpose) as { created_at: string } | undefined

    if (existingOtp && Date.now() - new Date(existingOtp.created_at).getTime() < OTP_COOLDOWN_MS) {
      return NextResponse.json(
        { error: 'Please wait 45 seconds before requesting another OTP.' },
        { status: 429 }
      )
    }

    const user = db
      .prepare('SELECT id, phone, name, active FROM users WHERE phone = ?')
      .get(phone) as { id: string; phone: string; name: string; active: number } | undefined

    if (!user || !user.active) {
      // Avoid enumerating whether arbitrary numbers belong to teachers
      return NextResponse.json({
        success: true,
        message: 'If this number is registered, an OTP has been sent on WhatsApp.'
      })
    }

    const code = String(crypto.randomInt(100000, 1000000))
    const nowIso = new Date().toISOString()
    const expiresIso = new Date(Date.now() + OTP_TTL_MS).toISOString()

    db.prepare(
      `INSERT INTO otp_codes (phone, purpose, code_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT(phone, purpose) DO UPDATE SET
         code_hash = excluded.code_hash,
         attempts = 0,
         expires_at = excluded.expires_at,
         created_at = excluded.created_at`
    ).run(phone, purpose, hashOtp(phone, code), expiresIso, nowIso)

    try {
      await sendOtpViaWhatsApp(phone, code, purpose)
      logAudit({
        actorUserId: user.id,
        actorPhone: user.phone,
        action: 'otp_sent',
        target: purpose
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed sending WhatsApp OTP'
      return NextResponse.json({ error: msg }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      message: 'If this number is registered, an OTP has been sent on WhatsApp.'
    })
  }

  // 3. Verify WhatsApp OTP (login or reset password)
  if (action === 'verify_otp' || action === 'reset_password_otp') {
    const purpose = action === 'reset_password_otp' ? 'reset' : 'login'
    const code = String(body?.code || '').trim()
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: 'Enter the 6-digit OTP code.' }, { status: 400 })
    }

    const newPassword = String(body?.newPassword || '')
    if (purpose === 'reset' && newPassword.length < 6) {
      return NextResponse.json(
        { error: 'New password must be at least 6 characters.' },
        { status: 400 }
      )
    }

    const otpRow = db
      .prepare('SELECT code_hash, attempts, expires_at FROM otp_codes WHERE phone = ? AND purpose = ?')
      .get(phone, purpose) as
      | { code_hash: string; attempts: number; expires_at: string }
      | undefined

    if (!otpRow || new Date(otpRow.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: 'OTP expired or not requested.' }, { status: 400 })
    }
    if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      db.prepare('DELETE FROM otp_codes WHERE phone = ? AND purpose = ?').run(phone, purpose)
      return NextResponse.json(
        { error: 'Too many wrong attempts. Request a new OTP.' },
        { status: 429 }
      )
    }

    const suppliedHash = hashOtp(phone, code)
    const match = crypto.timingSafeEqual(
      Buffer.from(suppliedHash, 'hex'),
      Buffer.from(otpRow.code_hash, 'hex')
    )
    if (!match) {
      db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = ? AND purpose = ?').run(
        phone,
        purpose
      )
      return NextResponse.json({ error: 'Incorrect OTP code.' }, { status: 401 })
    }

    db.prepare('DELETE FROM otp_codes WHERE phone = ? AND purpose = ?').run(phone, purpose)

    const user = db
      .prepare('SELECT id, phone, name, active FROM users WHERE phone = ?')
      .get(phone) as { id: string; phone: string; name: string; active: number } | undefined

    if (!user || !user.active) {
      return NextResponse.json({ error: 'Account not found or disabled.' }, { status: 401 })
    }

    if (purpose === 'reset') {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(newPassword),
        user.id
      )
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
      logAudit({
        actorUserId: user.id,
        actorPhone: user.phone,
        action: 'password_reset_otp',
        target: user.id
      })
    } else {
      logAudit({
        actorUserId: user.id,
        actorPhone: user.phone,
        action: 'otp_login',
        target: user.id
      })
    }

    const { rawToken } = createUserSession(user.id)
    const res = NextResponse.json({ success: true, authenticated: true })
    setSessionCookie(res, req, rawToken, 60 * 60 * 24 * 7)
    return res
  }

  return NextResponse.json({ error: 'Unsupported auth action.' }, { status: 400 })
}

export async function DELETE(req: Request) {
  const cookieVal = cookies().get(TEACHER_COOKIE_NAME)?.value
  deleteSessionByRawToken(cookieVal)
  const res = NextResponse.json({ success: true, authenticated: false })
  res.cookies.set({
    name: TEACHER_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && isHttpsRequest(req),
    path: '/',
    maxAge: 0
  })
  return res
}
