import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { isAuthEnabled, TEACHER_COOKIE_NAME, verifySessionCookieValue } from '@/lib/auth'

export async function middleware(req: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.next()
  }

  const { pathname } = req.nextUrl

  // Allow login page and auth endpoint without cookie
  if (pathname === '/teacher/login' || pathname.startsWith('/api/teacher/auth')) {
    return NextResponse.next()
  }

  const isTeacherPage = pathname.startsWith('/teacher')
  const isProtectedApi =
    pathname.startsWith('/api/teacher') || pathname.startsWith('/api/whatsapp')

  if (!isTeacherPage && !isProtectedApi) {
    return NextResponse.next()
  }

  const cookieVal = req.cookies.get(TEACHER_COOKIE_NAME)?.value
  const ok = await verifySessionCookieValue(cookieVal)
  if (ok) {
    return NextResponse.next()
  }

  if (isProtectedApi) {
    return NextResponse.json({ error: 'Teacher authentication required.' }, { status: 401 })
  }

  const loginUrl = req.nextUrl.clone()
  loginUrl.pathname = '/teacher/login'
  loginUrl.searchParams.set('next', pathname)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  matcher: ['/teacher/:path*', '/api/teacher/:path*', '/api/whatsapp/:path*']
}
