import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { isAuthEnabled, TEACHER_COOKIE_NAME } from '@/lib/auth'

function hasEnvAuthGate(): boolean {
  return Boolean(
    isAuthEnabled() || (process.env.ADMIN_PHONE && process.env.ADMIN_PHONE.trim().length > 0)
  )
}

export async function middleware(req: NextRequest) {
  if (!hasEnvAuthGate()) {
    return NextResponse.next()
  }

  const { pathname } = req.nextUrl

  // Allow login page and auth endpoint without cookie
  if (pathname === '/teacher/login' || pathname.startsWith('/api/teacher/auth')) {
    return NextResponse.next()
  }

  const isProtectedPage = pathname.startsWith('/teacher')
  const isProtectedApi =
    pathname.startsWith('/api/teacher') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/whatsapp')

  if (!isProtectedPage && !isProtectedApi) {
    return NextResponse.next()
  }

  // Real session hash & ReBAC tuple checks execute inside Node.js API routes (src/lib/session.ts).
  // Edge middleware performs the fast cookie-presence gate.
  const cookieVal = req.cookies.get(TEACHER_COOKIE_NAME)?.value
  if (cookieVal) {
    return NextResponse.next()
  }

  if (isProtectedApi) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  }

  const loginUrl = req.nextUrl.clone()
  loginUrl.pathname = '/teacher/login'
  loginUrl.searchParams.set('next', pathname)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  matcher: ['/teacher/:path*', '/api/teacher/:path*', '/api/admin/:path*', '/api/whatsapp/:path*']
}
