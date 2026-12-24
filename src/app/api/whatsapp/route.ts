import { NextResponse } from 'next/server'
import {
  connectWhatsApp,
  getWhatsAppStatus,
  hasSavedSession,
  logoutWhatsApp
} from '@/lib/whatsapp'
import { requirePermission, requireUser } from '@/lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requireUser()
  if (auth.errorResponse) return auth.errorResponse

  try {
    const status = getWhatsAppStatus()
    if (status.status === 'disconnected' && !status.lastError && hasSavedSession()) {
      await connectWhatsApp()
    }
    return NextResponse.json(getWhatsAppStatus())
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch WhatsApp status'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function POST(req: Request) {
  const auth = await requirePermission('manage_whatsapp', 'organization', 'matrix')
  if (auth.errorResponse) return auth.errorResponse
  try {
    const body = await req.json().catch(() => ({}))
    const action = body?.action

    if (action === 'logout') {
      const status = await logoutWhatsApp()
      return NextResponse.json(status)
    }

    const status = await connectWhatsApp()
    return NextResponse.json(status)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to control WhatsApp session'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
