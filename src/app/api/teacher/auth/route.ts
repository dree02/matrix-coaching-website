import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import {
  deriveTeacherSessionToken,
  isAuthEnabled,
  TEACHER_COOKIE_NAME,
  verifySessionCookieValue
} from '@/lib/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const enabled = isAuthEnabled()
  const cookieVal = cookies().get(TEACHER_COOKIE_NAME)?.value
  const authenticated = await verifySessionCookieValue(cookieVal)
  return NextResponse.json({ authRequired: enabled, authenticated })
}

export async function POST(req: Request) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ success: true, authRequired: false })
  }

  const body = await req.json().catch(() => ({}))
  const submitted = String(body?.passcode || '').trim()
  const expected = (process.env.TEACHER_PASSCODE || '').trim()

  if (!submitted || submitted !== expected) {
    return NextResponse.json({ error: 'Incorrect passcode.' }, { status: 401 })
  }

  const token = await deriveTeacherSessionToken()
  const res = NextResponse.json({ success: true, authenticated: true })
  res.cookies.set({
    name: TEACHER_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && req.url.startsWith('https://'),
    path: '/',
    maxAge: 60 * 60 * 24 * 7
  })
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ success: true, authenticated: false })
  res.cookies.set({
    name: TEACHER_COOKIE_NAME,
    value: '',
    httpOnly: true,
    path: '/',
    maxAge: 0
  })
  return res
}
