import fs from 'fs'
import path from 'path'
import pino from 'pino'
import QRCode from 'qrcode'
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useSqliteAuthState,
  type WASocket
} from '@whiskeysockets/baileys'

export type WaConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'connected'

export interface WaBatchProgress {
  testId: string
  running: boolean
  total: number
  completed: number
  sent: number
  failed: number
  currentStudent: string
  startedAt: string
  finishedAt?: string
}

interface WaSingleton {
  sock: WASocket | null
  closeAuthDb: (() => void) | null
  status: WaConnectionStatus
  qrDataUrl: string | null
  connectedPhone: string | null
  connectedName: string | null
  lastError: string | null
  connectingPromise: Promise<void> | null
  reconnectTimer: ReturnType<typeof setTimeout> | null
  manualDisconnect: boolean
  batch: WaBatchProgress | null
}

const globalForWa = globalThis as unknown as {
  __matrixWaState?: WaSingleton
}

const state: WaSingleton =
  globalForWa.__matrixWaState ??
  (globalForWa.__matrixWaState = {
    sock: null,
    closeAuthDb: null,
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    connectedName: null,
    lastError: null,
    connectingPromise: null,
    reconnectTimer: null,
    manualDisconnect: false,
    batch: null
  })

const AUTH_DB_PATH = path.join(process.cwd(), 'data', 'whatsapp-auth.sqlite')
export const BLACKLISTED_PHONES = new Set(['9212355118', '9212355119'])

/**
 * Normalize an Indian 10-digit mobile number to WhatsApp format ("91XXXXXXXXXX")
 * or return null if invalid or blacklisted (coaching center header phones).
 */
export function normalizeWhatsAppDigits(raw?: string | null): string | null {
  let digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2)
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1)
  }
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  if (BLACKLISTED_PHONES.has(digits)) return null
  return `91${digits}`
}

export function formatDisplayPhone(raw?: string | null): string {
  const digits = normalizeWhatsAppDigits(raw)
  return digits ? `+91 ${digits.slice(2)}` : ''
}

export function getWhatsAppStatus() {
  return {
    status: state.status,
    qrDataUrl: state.qrDataUrl,
    connectedPhone: state.connectedPhone,
    connectedName: state.connectedName,
    lastError: state.lastError,
    batch: state.batch
  }
}

export function hasSavedSession(): boolean {
  return fs.existsSync(AUTH_DB_PATH)
}

function cleanupAuthDbFiles() {
  try {
    state.closeAuthDb?.()
  } catch {
    // Ignore close errors
  }
  state.closeAuthDb = null
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${AUTH_DB_PATH}${suffix}`, { force: true })
  }
}

async function initSocket() {
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer)
    state.reconnectTimer = null
  }
  if (state.sock) {
    const prevSock = state.sock
    state.sock = null
    try {
      prevSock.end(undefined)
    } catch {
      // Ignore cleanup errors on superseded socket
    }
  }
  try {
    state.closeAuthDb?.()
  } catch {
    // Ignore close errors
  }
  state.closeAuthDb = null

  fs.mkdirSync(path.dirname(AUTH_DB_PATH), { recursive: true })
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { state: authState, saveCreds, close } = await useSqliteAuthState({ dbPath: AUTH_DB_PATH })
  state.closeAuthDb = close
  const { version } = await fetchLatestBaileysVersion()

  state.manualDisconnect = false
  state.lastError = null
  state.status = 'connecting'

  const sock = makeWASocket({
    version,
    auth: authState,
    logger: pino({ level: 'silent' }),
    browser: Browsers.macOS('Matrix Academy Portal'),
    printQRInTerminal: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false
  })

  state.sock = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (update) => {
    // Ignore events from stale replaced sockets
    if (state.sock !== sock) return

    const { connection, lastDisconnect, qr } = update

    if (qr) {
      try {
        state.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 })
        state.status = 'qr'
        state.connectedPhone = null
        state.connectedName = null
      } catch (err) {
        console.error('QR generation error:', err)
      }
    }

    if (connection === 'open') {
      state.status = 'connected'
      state.qrDataUrl = null
      state.lastError = null
      const rawId = sock.user?.id || ''
      const cleanDigits = rawId.split(':')[0].split('@')[0]
      state.connectedPhone = cleanDigits ? `+${cleanDigits}` : null
      state.connectedName = sock.user?.name || 'Matrix Office'
    }

    if (connection === 'close') {
      const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
        ?.output?.statusCode
      const isLoggedOut = statusCode === DisconnectReason.loggedOut
      const isReplaced = statusCode === DisconnectReason.connectionReplaced

      state.sock = null
      state.qrDataUrl = null
      state.connectedPhone = null
      state.connectedName = null

      if (isLoggedOut) {
        cleanupAuthDbFiles()
        state.status = 'disconnected'
        state.lastError = 'WhatsApp logged out. Scan QR again.'
        return
      }

      if (isReplaced) {
        state.status = 'disconnected'
        state.lastError = 'WhatsApp session replaced by another window.'
        return
      }

      if (!state.manualDisconnect) {
        state.status = 'connecting'
        state.reconnectTimer = setTimeout(() => {
          state.reconnectTimer = null
          connectWhatsApp().catch((err) => {
            state.status = 'disconnected'
            state.lastError = err?.message || 'Reconnect failed'
          })
        }, 2500)
      } else {
        state.status = 'disconnected'
      }
    }
  })
}

export async function connectWhatsApp() {
  if (state.status === 'connected' && state.sock) {
    return getWhatsAppStatus()
  }
  if ((state.status === 'qr' || state.status === 'connecting') && state.sock) {
    return getWhatsAppStatus()
  }
  if (state.connectingPromise) {
    await state.connectingPromise
    return getWhatsAppStatus()
  }

  state.connectingPromise = initSocket().finally(() => {
    state.connectingPromise = null
  })
  await state.connectingPromise
  return getWhatsAppStatus()
}

export async function logoutWhatsApp() {
  state.manualDisconnect = true
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer)
    state.reconnectTimer = null
  }
  try {
    await state.sock?.logout()
  } catch {
    // Ignore errors if socket already closed
  }
  try {
    state.sock?.end(undefined)
  } catch {
    // Ignore close errors
  }
  state.sock = null
  state.status = 'disconnected'
  state.qrDataUrl = null
  state.connectedPhone = null
  state.connectedName = null
  state.lastError = null
  cleanupAuthDbFiles()
  return getWhatsAppStatus()
}

export interface SendPdfParams {
  phone: string
  studentName: string
  score: string
  testTitle: string
  branch: string
  pdfUrl: string
}

export async function sendStudentPdfViaWhatsApp(params: SendPdfParams): Promise<void> {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected. Please scan QR first.')
  }

  const digits = normalizeWhatsAppDigits(params.phone)
  if (!digits) {
    throw new Error('Invalid or missing 10-digit Indian WhatsApp number')
  }

  const relPdf = params.pdfUrl.replace(/^\/+/, '')
  const absPdfPath = path.join(process.cwd(), 'public', relPdf)
  if (!fs.existsSync(absPdfPath)) {
    throw new Error(`Result PDF not found at public/${relPdf}`)
  }

  const [lookup] = (await state.sock.onWhatsApp(digits)) || []
  if (!lookup?.exists) {
    throw new Error(`+${digits} is not registered on WhatsApp`)
  }

  const targetJid = lookup.jid || `${digits}@s.whatsapp.net`
  const pdfBuffer = fs.readFileSync(absPdfPath)
  const fileName = path.basename(absPdfPath)
  const caption =
    `Hello ${params.studentName}!\n\n` +
    `Your Matrix Academy checked result sheet for *${params.testTitle}* is attached.\n\n` +
    `Score: *${params.score}*\n` +
    `— Matrix Academy, ${params.branch}`

  await state.sock.sendMessage(targetJid, {
    document: pdfBuffer,
    mimetype: 'application/pdf',
    fileName,
    caption
  })
}

export async function sendOtpViaWhatsApp(
  phone: string,
  code: string,
  purpose: 'login' | 'reset'
): Promise<void> {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected.')
  }
  const digits = normalizeWhatsAppDigits(phone)
  if (!digits) {
    throw new Error('Invalid 10-digit WhatsApp number.')
  }
  const [lookup] = (await state.sock.onWhatsApp(digits)) || []
  if (!lookup?.exists) {
    throw new Error(`+${digits} is not registered on WhatsApp.`)
  }
  const targetJid = lookup.jid || `${digits}@s.whatsapp.net`
  const label = purpose === 'reset' ? 'Password Reset' : 'Login'
  const text =
    `Matrix Academy Teacher Portal — ${label} OTP\n\n` +
    `Your verification code is: *${code}*\n` +
    `Valid for 5 minutes. Do not share this code with anyone.`
  await state.sock.sendMessage(targetJid, { text })
}

function updateStudentStatusInMeta(
  metaPath: string,
  studentId: string,
  status: 'sending' | 'sent' | 'failed',
  errorMsg?: string
) {
  if (!fs.existsSync(metaPath)) return
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
  meta.students = (meta.students || []).map((s: Record<string, unknown>) => {
    if (s.id === studentId) {
      return {
        ...s,
        whatsappStatus: status,
        whatsappError: errorMsg || undefined,
        whatsappSentAt: status === 'sent' ? new Date().toISOString() : s.whatsappSentAt
      }
    }
    return s
  })
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function startBatchWhatsAppDispatch(testId: string, forceResend = false) {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected. Scan QR first.')
  }
  if (state.batch?.running) {
    throw new Error(`Another WhatsApp batch is already running for test ${state.batch.testId}`)
  }

  const metaPath = path.join(process.cwd(), 'data', 'tests', testId, 'meta.json')
  if (!fs.existsSync(metaPath)) {
    throw new Error('Test metadata not found')
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
  const allStudents = (meta.students || []) as Array<{
    id: string
    name: string
    phone: string
    score: string
    pdfUrl: string
    whatsappStatus?: string
    phoneStatus?: string
  }>

  const validPhoneStudents = allStudents.filter(
    (s) =>
      normalizeWhatsAppDigits(s.phone) !== null &&
      Boolean(s.pdfUrl) &&
      s.phoneStatus !== 'mismatch'
  )

  const eligible = forceResend
    ? validPhoneStudents
    : validPhoneStudents.filter((s) => s.whatsappStatus !== 'sent')

  if (eligible.length === 0) {
    if (validPhoneStudents.length > 0) {
      return {
        batch: null,
        alreadySentAll: true,
        validCount: validPhoneStudents.length
      }
    }
    throw new Error('No eligible students with verified 10-digit WhatsApp numbers')
  }

  state.batch = {
    testId,
    running: true,
    total: eligible.length,
    completed: 0,
    sent: 0,
    failed: 0,
    currentStudent: eligible[0].name,
    startedAt: new Date().toISOString()
  }

  // Run sequentially in background with randomized anti-ban delay (5-8 seconds)
  void (async () => {
    for (let i = 0; i < eligible.length; i++) {
      const student = eligible[i]
      if (!state.batch) break
      state.batch.currentStudent = student.name
      updateStudentStatusInMeta(metaPath, student.id, 'sending')

      try {
        await sendStudentPdfViaWhatsApp({
          phone: student.phone,
          studentName: student.name,
          score: student.score,
          testTitle: meta.title || testId,
          branch: meta.branch || 'Matrix Academy',
          pdfUrl: student.pdfUrl
        })
        updateStudentStatusInMeta(metaPath, student.id, 'sent')
        state.batch.sent += 1
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to send'
        updateStudentStatusInMeta(metaPath, student.id, 'failed', msg)
        state.batch.failed += 1
      }

      state.batch.completed += 1
      if (i < eligible.length - 1) {
        const delayMs = 5000 + Math.floor(Math.random() * 3000)
        await sleep(delayMs)
      }
    }

    if (state.batch) {
      state.batch.running = false
      state.batch.currentStudent = ''
      state.batch.finishedAt = new Date().toISOString()
    }
  })()

  return { batch: state.batch, alreadySentAll: false, validCount: validPhoneStudents.length }
}
