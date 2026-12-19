export const TEACHER_COOKIE_NAME = 'matrix_teacher_session'

export function isAuthEnabled(): boolean {
  return Boolean(process.env.TEACHER_PASSCODE && process.env.TEACHER_PASSCODE.trim().length > 0)
}

export async function deriveTeacherSessionToken(): Promise<string> {
  const passcode = (process.env.TEACHER_PASSCODE || '').trim()
  const secret = (process.env.TEACHER_SESSION_SECRET || 'matrix-academy-portal-v1').trim()
  const data = new TextEncoder().encode(`${passcode}:${secret}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function verifySessionCookieValue(cookieVal?: string | null): Promise<boolean> {
  if (!isAuthEnabled()) return true
  if (!cookieVal) return false
  const expected = await deriveTeacherSessionToken()
  if (cookieVal.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) {
    diff |= cookieVal.charCodeAt(i) ^ expected.charCodeAt(i)
  }
  return diff === 0
}
