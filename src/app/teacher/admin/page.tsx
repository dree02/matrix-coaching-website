'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  History,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  UserX
} from 'lucide-react'
import NoticeBanner, { NoticeState } from '@/components/ui/NoticeBanner'
import PasswordInput from '@/components/ui/PasswordInput'

interface AdminUser {
  id: string
  phone: string
  displayPhone: string
  name: string
  active: boolean
  created_at: string
}

interface TupleRow {
  id: number
  object_type: 'organization' | 'branch' | 'test'
  object_id: string
  relation: 'admin' | 'teacher' | 'owner' | 'grader' | 'viewer'
  subject_id: string
  created_at: string
}

interface AuditRow {
  id: number
  actor_phone: string | null
  action: string
  target: string | null
  details: string | null
  created_at: string
}

interface TestLite {
  id: string
  title: string
  branch: string
  studentsCount: number
}

interface BranchLite {
  id: string
  name: string
}

const VALID_RELATIONS: Record<'organization' | 'branch' | 'test', string[]> = {
  organization: ['admin'],
  branch: ['teacher'],
  test: ['owner', 'grader', 'viewer']
}

export default function AdminConsolePage() {
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [tab, setTab] = useState<'users' | 'rebac' | 'audit'>('users')
  const [notice, setNotice] = useState<NoticeState | null>(null)

  const [users, setUsers] = useState<AdminUser[]>([])
  const [tuples, setTuples] = useState<TupleRow[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([])
  const [tests, setTests] = useState<TestLite[]>([])
  const [branches, setBranches] = useState<BranchLite[]>([])

  // Add user form
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newBranch, setNewBranch] = useState('shalimar-garden')

  // Grant tuple form
  const [grantUserId, setGrantUserId] = useState('')
  const [grantObjType, setGrantObjType] = useState<'organization' | 'branch' | 'test'>('branch')
  const [grantObjId, setGrantObjId] = useState('shalimar-garden')
  const [grantRelation, setGrantRelation] = useState('teacher')

  const loadOverview = async () => {
    try {
      setLoading(true)
      const res = await fetch('/api/admin/overview', { cache: 'no-store' })
      if (res.status === 401 || res.status === 403) {
        setForbidden(true)
        return
      }
      const data = await res.json()
      if (!res.ok) {
        setNotice({ type: 'error', message: data.error || 'Failed loading admin data.' })
        return
      }
      setUsers(data.users || [])
      setTuples(data.tuples || [])
      setAuditLogs(data.auditLogs || [])
      setTests(data.tests || [])
      setBranches(data.branches || [])
      if (!grantUserId && data.users?.length > 0) {
        setGrantUserId(data.users[0].id)
      }
    } catch (e: unknown) {
      setNotice({ type: 'error', message: e instanceof Error ? e.message : 'Network error' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadOverview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newName,
        phone: newPhone,
        password: newPassword,
        initialGrant: newBranch
          ? { objectType: 'branch', objectId: newBranch, relation: 'teacher' }
          : undefined
      })
    })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Failed creating teacher.' })
      return
    }
    setNewName('')
    setNewPhone('')
    setNewPassword('')
    setNotice({ type: 'success', message: `Created ${data.user.name} (${data.user.displayPhone}).` })
    loadOverview()
  }

  const handleToggleUser = async (user: AdminUser) => {
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !user.active })
    })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Update failed.' })
      return
    }
    setNotice({
      type: 'info',
      message: `${user.name} ${user.active ? 'disabled' : 'enabled'}.`
    })
    loadOverview()
  }

  const handleResetPassword = async (user: AdminUser) => {
    const pwd = prompt(`Enter new password (min 6 chars) for ${user.name}:`)
    if (!pwd) return
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: pwd })
    })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Password reset failed.' })
      return
    }
    setNotice({ type: 'success', message: `Password reset for ${user.name}.` })
  }

  const handleDeleteUser = async (user: AdminUser) => {
    if (!confirm(`Delete "${user.name}" and revoke all access?`)) return
    const res = await fetch(`/api/admin/users/${user.id}`, { method: 'DELETE' })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Delete failed.' })
      return
    }
    setNotice({ type: 'info', message: `Deleted ${user.name}.` })
    loadOverview()
  }

  const handleGrantTuple = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    const res = await fetch('/api/admin/tuples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        objectType: grantObjType,
        objectId: grantObjId,
        relation: grantRelation,
        subjectId: grantUserId
      })
    })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Grant failed.' })
      return
    }
    setNotice({
      type: 'success',
      message: `Granted ${grantObjType}:${grantObjId}#${grantRelation}.`
    })
    loadOverview()
  }

  const handleRevokeTuple = async (tuple: TupleRow) => {
    const res = await fetch('/api/admin/tuples', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: tuple.id })
    })
    const data = await res.json()
    if (!res.ok) {
      setNotice({ type: 'error', message: data.error || 'Revoke failed.' })
      return
    }
    setNotice({
      type: 'info',
      message: `Revoked ${tuple.object_type}:${tuple.object_id}#${tuple.relation}.`
    })
    loadOverview()
  }

  const userNameById = (id: string) => users.find((u) => u.id === id)?.name || id

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-primary-500 border-t-transparent"></div>
      </div>
    )
  }

  if (forbidden) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center shadow-sm">
          <ShieldCheck size={36} className="text-rose-500 mx-auto mb-2" />
          <h1 className="text-lg font-extrabold text-slate-900">Admin Access Required</h1>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Only organization:matrix#admin users can open the Admin Console.
          </p>
          <Link href="/teacher" className="text-primary-600 font-bold text-sm">
            ← Back to Teacher Dashboard
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <Link
            href="/teacher"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 mb-3"
          >
            <ArrowLeft size={14} /> Back to Teacher Dashboard
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <span className="inline-flex items-center gap-1 bg-purple-100 text-purple-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full mb-1">
                <ShieldCheck size={12} /> ReBAC Admin Console (SQLite)
              </span>
              <h1 className="text-2xl font-extrabold text-slate-900">
                Teachers, Access Relations &amp; Audit Logs
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Manage accounts and grant/revoke relationship tuples (`object#relation@user`).
              </p>
            </div>
            <div className="flex gap-3 text-xs font-bold">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-center">
                <p className="text-slate-400 text-[10px] uppercase">Users</p>
                <p className="text-lg text-slate-900">{users.length}</p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-center">
                <p className="text-slate-400 text-[10px] uppercase">Tuples</p>
                <p className="text-lg text-slate-900">{tuples.length}</p>
              </div>
            </div>
          </div>
        </div>

        <NoticeBanner notice={notice} onClose={() => setNotice(null)} />

        {/* Tabs */}
        <div className="flex border-b border-slate-200 gap-2">
          <button
            onClick={() => setTab('users')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 flex items-center gap-2 ${
              tab === 'users'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users size={15} /> Teachers &amp; Admins
          </button>
          <button
            onClick={() => setTab('rebac')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 flex items-center gap-2 ${
              tab === 'rebac'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck size={15} /> ReBAC Access Tuples
          </button>
          <button
            onClick={() => setTab('audit')}
            className={`pb-3 px-4 font-bold text-sm border-b-2 flex items-center gap-2 ${
              tab === 'audit'
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History size={15} /> Audit Logs
          </button>
        </div>

        {/* TAB 1: USERS */}
        {tab === 'users' && (
          <div className="space-y-5">
            <form
              onSubmit={handleCreateUser}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="Ravi Sir"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Phone (10d)</label>
                <input
                  type="tel"
                  required
                  placeholder="9876543210"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Temp Password</label>
                <PasswordInput
                  required
                  minLength={6}
                  placeholder="Min 6 chars"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Initial Branch</label>
                <select
                  value={newBranch}
                  onChange={(e) => setNewBranch(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white outline-none focus:ring-2 focus:ring-primary-500"
                >
                  <option value="">None (assign later)</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                <Plus size={14} /> Add Teacher
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase font-bold text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Relations</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No users in SQLite yet. Set ADMIN_PHONE + ADMIN_INITIAL_PASSWORD in .env or add a teacher above.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => {
                      const userTuples = tuples.filter((t) => t.subject_id === u.id)
                      return (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-bold text-slate-900">{u.name}</td>
                          <td className="py-3 px-4 font-mono text-slate-600">{u.displayPhone}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                u.active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              {u.active ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1">
                              {userTuples.map((t) => (
                                <span
                                  key={t.id}
                                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]"
                                >
                                  {t.object_type}:{t.object_id}#{t.relation}
                                </span>
                              ))}
                              {userTuples.length === 0 && (
                                <span className="text-slate-400 italic">No relations</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleToggleUser(u)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                                title={u.active ? 'Disable account' : 'Enable account'}
                              >
                                {u.active ? <UserX size={13} /> : <UserCheck size={13} />}
                              </button>
                              <button
                                onClick={() => handleResetPassword(u)}
                                className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700"
                                title="Reset password"
                              >
                                <KeyRound size={13} />
                              </button>
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700"
                                title="Delete user"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: REBAC TUPLES */}
        {tab === 'rebac' && (
          <div className="space-y-5">
            <form
              onSubmit={handleGrantTuple}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">User</label>
                <select
                  value={grantUserId}
                  onChange={(e) => setGrantUserId(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.displayPhone})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Object Type</label>
                <select
                  value={grantObjType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'organization' | 'branch' | 'test'
                    setGrantObjType(nextType)
                    setGrantRelation(VALID_RELATIONS[nextType][0])
                    if (nextType === 'organization') setGrantObjId('matrix')
                    else if (nextType === 'branch') setGrantObjId(branches[0]?.id || 'shalimar-garden')
                    else setGrantObjId(tests[0]?.id || '')
                  }}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                >
                  <option value="organization">organization</option>
                  <option value="branch">branch</option>
                  <option value="test">test</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Object ID</label>
                {grantObjType === 'organization' ? (
                  <input
                    readOnly
                    value="matrix"
                    className="w-full border border-slate-200 bg-slate-50 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                ) : grantObjType === 'branch' ? (
                  <select
                    value={grantObjId}
                    onChange={(e) => setGrantObjId(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={grantObjId}
                    onChange={(e) => setGrantObjId(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                  >
                    {tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.id})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Relation</label>
                <select
                  value={grantRelation}
                  onChange={(e) => setGrantRelation(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs bg-white"
                >
                  {VALID_RELATIONS[grantObjType].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={!grantUserId || !grantObjId}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl disabled:opacity-50"
              >
                Grant Tuple
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase font-bold text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Object</th>
                    <th className="py-3 px-4">Relation</th>
                    <th className="py-3 px-4">Subject (User)</th>
                    <th className="py-3 px-4 text-right">Revoke</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tuples.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-800">
                        {t.object_type}:{t.object_id}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold text-[10px]">
                          #{t.relation}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-700">
                        {userNameById(t.subject_id)}{' '}
                        <span className="text-slate-400 font-mono font-normal">({t.subject_id})</span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          onClick={() => handleRevokeTuple(t)}
                          className="text-rose-600 hover:text-rose-700 font-bold inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-rose-50"
                        >
                          <Trash2 size={12} /> Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase font-bold text-slate-500">
                <tr>
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">
                      {log.actor_phone || 'system'}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{log.target || '-'}</td>
                    <td className="py-2.5 px-4 text-slate-500">{log.details || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
