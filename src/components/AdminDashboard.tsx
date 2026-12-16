import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  KeyRound,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  COMPANIONS,
  DEFAULT_FLIRT_LEVELS,
  getCompanionById,
  type CompanionId,
  type FlirtLevel,
  type FlirtLevelsMap,
} from '../lib/personas.ts';
import type {
  AdminUserRow,
  ChatHistoryRecord,
  ComplaintRecord,
} from '../types/chat.ts';
import {
  formatMessageTime,
  formatShortDateTime,
  getCalendarDayKey,
  getDateDividerLabel,
} from '../utils/dateFormat.ts';
import { readJsonSafe } from '../utils/http.ts';
import { AvatarImg } from './AvatarImg.tsx';

interface AdminDashboardProps {
  onBackToChat: () => void;
}

const FLIRT_OPTIONS: FlirtLevel[] = ['off', 'subtle', 'playful', 'warm'];

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | boolean>>) {
  const csvContent = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function AdminDashboard({ onBackToChat }: AdminDashboardProps) {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [databaseConfigured, setDatabaseConfigured] = useState(true);
  const [secretInput, setSecretInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<'users' | 'complaints'>('users');

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loadingComplaints, setLoadingComplaints] = useState(false);
  const [complaintCompanionFilter, setComplaintCompanionFilter] = useState<
    'all' | CompanionId
  >('all');
  const [complaintStatusFilter, setComplaintStatusFilter] = useState<
    'all' | 'open' | 'resolved'
  >('all');
  const [complaintSearch, setComplaintSearch] = useState('');
  const [confirmDeleteComplaintId, setConfirmDeleteComplaintId] = useState<
    number | null
  >(null);

  const [inspectUser, setInspectUser] = useState<AdminUserRow | null>(null);
  const [inspectHistories, setInspectHistories] = useState<ChatHistoryRecord[]>([]);
  const [inspectCompanionTab, setInspectCompanionTab] = useState<CompanionId>('kashish');
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const checkAdminStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/admin/status');
      const data = await readJsonSafe<{
        configured?: boolean;
        databaseConfigured?: boolean;
        error?: string;
      }>(res, 'Unable to verify admin status');
      if (res.ok) {
        setAdminConfigured(Boolean(data.configured));
        setDatabaseConfigured(data.databaseConfigured !== false);
      } else if (data.error) {
        toast.error(data.error);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to verify admin status');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAdminStatus();
  }, [checkAdminStatus]);

  const fetchUsers = useCallback(async (sessionToken: string) => {
    setLoadingUsers(true);
    try {
      const res = await fetch('/api/admin/users', {
        headers: {
          'x-admin-token': sessionToken,
        },
      });
      if (res.status === 403) {
        setAdminToken(null);
        toast.error('Admin session expired. Please verify again.');
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load users');
      }
      const data = await readJsonSafe<{ users: AdminUserRow[] }>(res, 'Failed to load users');
      setUsers(data.users);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load users';
      toast.error(msg);
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  const fetchComplaints = useCallback(async (sessionToken: string) => {
    setLoadingComplaints(true);
    try {
      const res = await fetch('/api/admin/complaints', {
        headers: {
          'x-admin-token': sessionToken,
        },
      });
      if (res.status === 403) {
        setAdminToken(null);
        toast.error('Admin session expired. Please verify again.');
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load complaints');
      }
      const data = await readJsonSafe<{ complaints: ComplaintRecord[] }>(
        res,
        'Failed to load complaints',
      );
      setComplaints(data.complaints);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load complaints';
      toast.error(msg);
    } finally {
      setLoadingComplaints(false);
    }
  }, []);

  async function handleAdminAuth(e: React.FormEvent) {
    e.preventDefault();
    if (!secretInput.trim()) return;
    setAuthSubmitting(true);
    try {
      const endpoint = adminConfigured ? '/api/admin/login' : '/api/admin/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SaathiClient',
        },
        body: JSON.stringify({ secretKey: secretInput.trim() }),
      });
      const data = await readJsonSafe<{ adminToken?: string; error?: string }>(
        res,
        'Verification failed',
      );
      if (!res.ok || !data.adminToken) {
        throw new Error(data.error || 'Verification failed');
      }
      setAdminToken(data.adminToken);
      setAdminConfigured(true);
      setSecretInput('');
      toast.success('Admin session unlocked');
      await Promise.all([
        fetchUsers(data.adminToken),
        fetchComplaints(data.adminToken),
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      toast.error(msg);
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleToggleRomantic(user: AdminUserRow) {
    if (!adminToken) return;
    const nextVal = !user.romanticMode;
    setUsers((prev) =>
      prev.map((u) =>
        u.localUserId === user.localUserId ? { ...u, romanticMode: nextVal } : u,
      ),
    );
    try {
      const res = await fetch(`/api/admin/users/${user.localUserId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SaathiClient',
          'x-admin-token': adminToken,
        },
        body: JSON.stringify({ romanticMode: nextVal }),
      });
      if (!res.ok) throw new Error('Update failed');
      toast.success(
        `${user.name}: Romantic Mode ${nextVal ? 'Enabled' : 'Disabled'}`,
      );
    } catch {
      setUsers((prev) =>
        prev.map((u) =>
          u.localUserId === user.localUserId
            ? { ...u, romanticMode: user.romanticMode }
            : u,
        ),
      );
      toast.error('Could not update Romantic Mode');
    }
  }

  async function handleChangeFlirtLevel(
    user: AdminUserRow,
    companionId: CompanionId,
    level: FlirtLevel,
  ) {
    if (!adminToken) return;
    const currentLevels: FlirtLevelsMap = {
      ...DEFAULT_FLIRT_LEVELS,
      ...(user.flirtLevels ?? {}),
    };
    const nextLevels: FlirtLevelsMap = { ...currentLevels, [companionId]: level };

    setUsers((prev) =>
      prev.map((u) =>
        u.localUserId === user.localUserId
          ? { ...u, flirtLevels: nextLevels }
          : u,
      ),
    );

    try {
      const res = await fetch(`/api/admin/users/${user.localUserId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SaathiClient',
          'x-admin-token': adminToken,
        },
        body: JSON.stringify({ flirtLevels: nextLevels }),
      });
      if (!res.ok) throw new Error('Update failed');
      toast.success(
        `${user.name} · ${getCompanionById(companionId).name}: ${level}`,
      );
    } catch {
      setUsers((prev) =>
        prev.map((u) =>
          u.localUserId === user.localUserId
            ? { ...u, flirtLevels: currentLevels }
            : u,
        ),
      );
      toast.error('Failed to update character flirt level');
    }
  }

  async function openInspectModal(user: AdminUserRow) {
    if (!adminToken) return;
    setInspectUser(user);
    setLoadingInspect(true);
    try {
      const res = await fetch(`/api/admin/users/${user.localUserId}/chats`, {
        headers: {
          'x-admin-token': adminToken,
        },
      });
      if (!res.ok) throw new Error('Failed to load chats');
      const data = await readJsonSafe<{ histories: ChatHistoryRecord[] }>(
        res,
        'Failed to load chats',
      );
      setInspectHistories(data.histories);
      if (data.histories.length > 0) {
        setInspectCompanionTab(data.histories[0].companionId);
      } else {
        setInspectCompanionTab('kashish');
      }
    } catch {
      toast.error('Unable to load user chat history');
    } finally {
      setLoadingInspect(false);
    }
  }

  async function handleExportUserChats(user: AdminUserRow) {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/users/${user.localUserId}/chats`, {
        headers: {
          'x-admin-token': adminToken,
        },
      });
      if (!res.ok) throw new Error('Export failed');
      const data = await readJsonSafe<{ histories: ChatHistoryRecord[] }>(
        res,
        'Export failed',
      );
      const rows: Array<Array<string | number | boolean>> = [
        ['User Name', 'User ID', 'Companion', 'Role', 'Message', 'Timestamp'],
      ];
      for (const h of data.histories) {
        for (const m of h.messages ?? []) {
          rows.push([
            user.name,
            user.localUserId,
            getCompanionById(h.companionId).name,
            m.role,
            m.content,
            m.createdAt,
          ]);
        }
      }
      downloadCsv(`saathi-chats-${user.localUserId}.csv`, rows);
      toast.success(`Exported chats for ${user.name}`);
    } catch {
      toast.error('Failed to export user chats');
    }
  }

  async function handleDeleteUserChats(user: AdminUserRow) {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/users/${user.localUserId}/chats`, {
        method: 'DELETE',
        headers: {
          'X-Requested-With': 'SaathiClient',
          'x-admin-token': adminToken,
        },
      });
      if (!res.ok) throw new Error('Delete failed');
      setConfirmDeleteId(null);
      setUsers((prev) =>
        prev.map((u) =>
          u.localUserId === user.localUserId
            ? { ...u, threadCount: 0, messageCount: 0 }
            : u,
        ),
      );
      if (inspectUser?.localUserId === user.localUserId) {
        setInspectHistories([]);
      }
      toast.success(`Deleted all chats for ${user.name}`);
    } catch {
      toast.error('Could not delete user chats');
    }
  }

  async function handleToggleComplaintStatus(complaint: ComplaintRecord) {
    if (!adminToken) return;
    const nextStatus: 'open' | 'resolved' =
      complaint.status === 'open' ? 'resolved' : 'open';

    setComplaints((prev) =>
      prev.map((c) =>
        c.id === complaint.id ? { ...c, status: nextStatus } : c,
      ),
    );

    try {
      const res = await fetch(`/api/admin/complaints/${complaint.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SaathiClient',
          'x-admin-token': adminToken,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Update failed');
      toast.success(
        `Complaint #${complaint.id} marked ${nextStatus === 'resolved' ? 'Resolved' : 'Open'}`,
      );
    } catch {
      setComplaints((prev) =>
        prev.map((c) =>
          c.id === complaint.id ? { ...c, status: complaint.status } : c,
        ),
      );
      toast.error('Could not update complaint status');
    }
  }

  async function handleDeleteComplaint(id: number) {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/complaints/${id}`, {
        method: 'DELETE',
        headers: {
          'X-Requested-With': 'SaathiClient',
          'x-admin-token': adminToken,
        },
      });
      if (!res.ok) throw new Error('Delete failed');
      setConfirmDeleteComplaintId(null);
      setComplaints((prev) => prev.filter((c) => c.id !== id));
      toast.success(`Deleted complaint #${id}`);
    } catch {
      toast.error('Failed to delete complaint');
    }
  }

  function handleExportDirectoryCsv() {
    const rows: Array<Array<string | number | boolean>> = [
      [
        'User ID',
        'Name',
        'Gender',
        'Language',
        'Theme',
        'Romantic Mode',
        ...COMPANIONS.map((c) => `${c.name} Flirt`),
        'Messages',
        'Last Active',
      ],
    ];
    for (const u of users) {
      const flirts = { ...DEFAULT_FLIRT_LEVELS, ...(u.flirtLevels ?? {}) };
      rows.push([
        u.localUserId,
        u.name,
        u.gender,
        u.language,
        u.theme,
        u.romanticMode ? 'ON' : 'OFF',
        ...COMPANIONS.map((c) => flirts[c.id]),
        u.messageCount,
        u.lastActive,
      ]);
    }
    downloadCsv('saathi-users-directory.csv', rows);
    toast.success('Exported user directory CSV');
  }

  function handleExportComplaintsCsv() {
    const rows: Array<Array<string | number | boolean>> = [
      [
        'Complaint ID',
        'Assistant',
        'User Name',
        'User ID',
        'Summary',
        'User Complaint Quote',
        'Assistant Note to Mayank',
        'Status',
        'Logged At',
      ],
    ];
    for (const c of filteredComplaints) {
      rows.push([
        c.id,
        getCompanionById(c.companionId).name,
        c.userName,
        c.localUserId,
        c.summary,
        c.userQuote,
        c.assistantNote,
        c.status.toUpperCase(),
        c.createdAt,
      ]);
    }
    downloadCsv('saathi-complaints-report.csv', rows);
    toast.success('Exported complaints CSV');
  }

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.localUserId.toLowerCase().includes(q),
    );
  }, [users, searchQuery]);

  const filteredComplaints = useMemo(() => {
    const q = complaintSearch.trim().toLowerCase();
    return complaints.filter((c) => {
      if (
        complaintCompanionFilter !== 'all' &&
        c.companionId !== complaintCompanionFilter
      ) {
        return false;
      }
      if (complaintStatusFilter !== 'all' && c.status !== complaintStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.userName.toLowerCase().includes(q) ||
        c.localUserId.toLowerCase().includes(q) ||
        c.summary.toLowerCase().includes(q) ||
        c.userQuote.toLowerCase().includes(q) ||
        c.assistantNote.toLowerCase().includes(q) ||
        getCompanionById(c.companionId).name.toLowerCase().includes(q)
      );
    });
  }, [
    complaints,
    complaintCompanionFilter,
    complaintStatusFilter,
    complaintSearch,
  ]);

  const totalMessages = useMemo(
    () => users.reduce((sum, u) => sum + u.messageCount, 0),
    [users],
  );
  const romanticEnabledCount = useMemo(
    () => users.filter((u) => u.romanticMode).length,
    [users],
  );
  const openComplaintsCount = useMemo(
    () => complaints.filter((c) => c.status === 'open').length,
    [complaints],
  );
  const resolvedComplaintsCount = useMemo(
    () => complaints.filter((c) => c.status === 'resolved').length,
    [complaints],
  );

  if (!adminToken) {
    return (
      <div
        className="min-h-screen w-full flex flex-col items-center justify-center p-4"
        style={{
          backgroundColor: 'var(--saathi-bg)',
          color: 'var(--saathi-text)',
        }}
      >
        <div
          className="w-full max-w-md p-6 space-y-5"
          style={{
            backgroundColor: 'var(--saathi-surface)',
            border: '1px solid var(--saathi-border)',
            borderRadius: 'var(--saathi-radius)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound
                className="w-5 h-5"
                style={{ color: 'var(--saathi-primary)' }}
              />
              <h1 className="font-display text-lg font-semibold">
                {!databaseConfigured
                  ? 'Database Required for Admin'
                  : adminConfigured
                    ? 'Admin Verification'
                    : 'Set Admin Passcode'}
              </h1>
            </div>
            <button
              type="button"
              onClick={onBackToChat}
              className="text-xs font-medium flex items-center gap-1 cursor-pointer hover:underline"
              style={{ color: 'var(--saathi-text-muted)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
          </div>

          {!databaseConfigured && !statusLoading ? (
            <div className="space-y-4">
              <p
                className="text-xs leading-relaxed"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                This deployment is currently running in browser local-storage
                mode with no Postgres database attached. Multi-user directory
                records and companion complaint logs require connecting a{' '}
                <code className="font-mono-tabular">DATABASE_URL</code> or{' '}
                <code className="font-mono-tabular">POSTGRES_URL</code>{' '}
                environment variable.
              </p>
              <button
                type="button"
                onClick={onBackToChat}
                className="w-full h-11 font-semibold text-sm cursor-pointer"
                style={{
                  backgroundColor: 'var(--saathi-primary)',
                  color: 'var(--saathi-primary-text)',
                  borderRadius: 'var(--saathi-radius)',
                }}
              >
                Back to Chat
              </button>
            </div>
          ) : (
            <>
              <p
                className="text-xs leading-relaxed"
                style={{ color: 'var(--saathi-text-muted)' }}
              >
                {statusLoading
                  ? 'Checking admin configuration...'
                  : adminConfigured
                    ? 'Enter the ADMIN_SECRET_KEY passcode to access user management, romantic controls, and companion complaints.'
                    : 'No environment ADMIN_SECRET_KEY is configured yet. Create a first-run admin passcode (min 6 characters) to lock this console.'}
              </p>

              <form onSubmit={(e) => void handleAdminAuth(e)} className="space-y-4">
                <input
                  type="password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder={
                    adminConfigured
                      ? 'Enter ADMIN_SECRET_KEY'
                      : 'Create admin passcode (min 6 chars)'
                  }
                  required
                  minLength={adminConfigured ? 1 : 6}
                  className="w-full h-11 px-3.5 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--saathi-bg)',
                    color: 'var(--saathi-text)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                />
                <button
                  type="submit"
                  disabled={statusLoading || authSubmitting || !secretInput.trim()}
                  className="w-full h-11 font-semibold text-sm cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--saathi-primary)',
                    color: 'var(--saathi-primary-text)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  {authSubmitting
                    ? 'Verifying...'
                    : adminConfigured
                      ? 'Unlock Admin Dashboard'
                      : 'Claim & Unlock Admin'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  const activeInspectHistory = inspectHistories.find(
    (h) => h.companionId === inspectCompanionTab,
  );
  let inspectLastDay = '';

  return (
    <div
      className="min-h-screen w-full flex flex-col"
      style={{
        backgroundColor: 'var(--saathi-bg)',
        color: 'var(--saathi-text)',
      }}
    >
      {/* Top Bar */}
      <header
        className="sticky top-0 z-30 h-16 px-4 sm:px-6 flex items-center justify-between gap-4 border-b"
        style={{
          backgroundColor: 'var(--saathi-surface)',
          borderColor: 'var(--saathi-border)',
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToChat}
            className="h-10 px-3 flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--saathi-surface-elevated)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Chat</span>
          </button>
          <h1 className="font-display text-base sm:text-lg font-semibold truncate">
            Saathi Admin Console
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'users') {
                void fetchUsers(adminToken);
              } else {
                void fetchComplaints(adminToken);
              }
            }}
            disabled={loadingUsers || loadingComplaints}
            className="h-10 px-3 flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: 'var(--saathi-surface-elevated)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingUsers || loadingComplaints ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={
              activeTab === 'users'
                ? handleExportDirectoryCsv
                : handleExportComplaintsCsv
            }
            disabled={
              activeTab === 'users'
                ? users.length === 0
                : filteredComplaints.length === 0
            }
            className="h-10 px-3.5 flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-40"
            style={{
              backgroundColor: 'var(--saathi-primary)',
              color: 'var(--saathi-primary-text)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {activeTab === 'users' ? 'Export Users CSV' : 'Export Complaints CSV'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAdminToken(null)}
            title="Lock Admin Session"
            className="h-10 w-10 flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--saathi-surface-elevated)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
            aria-label="Lock Admin Session"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Segmented Navigation Tabs: Users | Complaints */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            className="inline-flex items-center gap-1 p-1"
            style={{
              backgroundColor: 'var(--saathi-surface)',
              border: '1px solid var(--saathi-border)',
              borderRadius: 'var(--saathi-radius)',
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className="h-9 px-4 text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              style={{
                backgroundColor:
                  activeTab === 'users' ? 'var(--saathi-primary)' : 'transparent',
                color:
                  activeTab === 'users'
                    ? 'var(--saathi-primary-text)'
                    : 'var(--saathi-text-muted)',
                borderRadius: 'calc(var(--saathi-radius) - 4px)',
              }}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Users</span>
              <span className="font-mono-tabular opacity-80">{users.length}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('complaints');
                void fetchComplaints(adminToken);
              }}
              className="h-9 px-4 text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              style={{
                backgroundColor:
                  activeTab === 'complaints'
                    ? 'var(--saathi-primary)'
                    : 'transparent',
                color:
                  activeTab === 'complaints'
                    ? 'var(--saathi-primary-text)'
                    : 'var(--saathi-text-muted)',
                borderRadius: 'calc(var(--saathi-radius) - 4px)',
              }}
            >
              <MessageSquareWarning className="w-3.5 h-3.5" />
              <span>Complaints</span>
              <span className="font-mono-tabular opacity-80">
                {openComplaintsCount} open
              </span>
            </button>
          </div>
        </div>

        {activeTab === 'users' ? (
          <>
            {/* User Metrics & Search */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-7 grid grid-cols-3 gap-3">
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Registered Users
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1">
                    {users.length}
                  </p>
                </div>
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Romantic Active
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1">
                    {romanticEnabledCount}
                  </p>
                </div>
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Total Messages
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1">
                    {totalMessages}
                  </p>
                </div>
              </div>

              <div className="md:col-span-5">
                <div
                  className="h-11 px-3.5 flex items-center gap-2.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <Search
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name or name_user_id..."
                    className="w-full bg-transparent text-sm outline-none"
                  />
                </div>
              </div>
            </div>

            {/* User Management Table */}
            <div
              className="overflow-hidden"
              style={{
                backgroundColor: 'var(--saathi-surface)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[1060px]">
                  <thead>
                    <tr
                      className="border-b text-xs font-semibold"
                      style={{
                        borderColor: 'var(--saathi-border)',
                        color: 'var(--saathi-text-muted)',
                      }}
                    >
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-3">Profile</th>
                      <th className="py-3 px-3">Activity</th>
                      <th className="py-3 px-3">Romantic</th>
                      {COMPANIONS.map((c) => (
                        <th key={c.id} className="py-3 px-2">
                          {c.name}
                        </th>
                      ))}
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody
                    className="divide-y"
                    style={{ borderColor: 'var(--saathi-border)' }}
                  >
                    {loadingUsers && users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={11}
                          className="py-12 text-center text-sm"
                          style={{ color: 'var(--saathi-text-muted)' }}
                        >
                          Loading user directory...
                        </td>
                      </tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={11}
                          className="py-12 text-center text-sm"
                          style={{ color: 'var(--saathi-text-muted)' }}
                        >
                          No users match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const flirts: FlirtLevelsMap = {
                          ...DEFAULT_FLIRT_LEVELS,
                          ...(u.flirtLevels ?? {}),
                        };
                        return (
                          <tr
                            key={u.localUserId}
                            className="text-xs hover:bg-white/[0.02]"
                            style={{ borderColor: 'var(--saathi-border)' }}
                          >
                            <td className="py-3 px-4">
                              <p className="font-medium text-sm">{u.name}</p>
                              <p
                                className="text-[11px] font-mono-tabular"
                                style={{ color: 'var(--saathi-text-muted)' }}
                              >
                                {u.localUserId}
                              </p>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap">
                              <span className="capitalize">{u.gender}</span>
                              <span style={{ color: 'var(--saathi-text-muted)' }}>
                                {' · '}
                              </span>
                              <span className="capitalize">{u.language}</span>
                            </td>

                            <td className="py-3 px-3 whitespace-nowrap font-mono-tabular">
                              <p>{u.messageCount} msgs</p>
                              <p
                                className="text-[11px]"
                                style={{ color: 'var(--saathi-text-muted)' }}
                              >
                                {formatShortDateTime(u.lastActive)}
                              </p>
                            </td>

                            <td className="py-3 px-3">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={u.romanticMode}
                                onClick={() => void handleToggleRomantic(u)}
                                className="w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center"
                                style={{
                                  backgroundColor: u.romanticMode
                                    ? 'var(--saathi-primary)'
                                    : 'var(--saathi-bg)',
                                  border: '1px solid var(--saathi-border)',
                                  justifyContent: u.romanticMode
                                    ? 'flex-end'
                                    : 'flex-start',
                                }}
                                title={`Toggle Romantic Mode for ${u.name}`}
                              >
                                <span
                                  className="w-4 h-4 rounded-full"
                                  style={{
                                    backgroundColor: u.romanticMode
                                      ? 'var(--saathi-primary-text)'
                                      : 'var(--saathi-text-muted)',
                                  }}
                                />
                              </button>
                            </td>

                            {COMPANIONS.map((c) => (
                              <td
                                key={`${u.localUserId}-${c.id}`}
                                className="py-3 px-1.5"
                              >
                                <select
                                  aria-label={`${u.name} ${c.name} flirt level`}
                                  value={flirts[c.id]}
                                  onChange={(e) =>
                                    void handleChangeFlirtLevel(
                                      u,
                                      c.id,
                                      e.target.value as FlirtLevel,
                                    )
                                  }
                                  className="h-8 px-1.5 rounded-md text-[11px] outline-none cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--saathi-bg)',
                                    color: 'var(--saathi-text)',
                                    border: '1px solid var(--saathi-border)',
                                  }}
                                >
                                  {FLIRT_OPTIONS.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            ))}

                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void openInspectModal(u)}
                                  title="Inspect Chats"
                                  className="h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--saathi-bg)',
                                    border: '1px solid var(--saathi-border)',
                                  }}
                                  aria-label={`Inspect ${u.name} chats`}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleExportUserChats(u)}
                                  title="Export User Chats CSV"
                                  className="h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--saathi-bg)',
                                    border: '1px solid var(--saathi-border)',
                                  }}
                                  aria-label={`Export ${u.name} chats`}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>

                                {confirmDeleteId === u.localUserId ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteUserChats(u)}
                                    className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                                  >
                                    Confirm
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(u.localUserId)}
                                    title="Delete User Chat History"
                                    className="h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer text-rose-400"
                                    style={{
                                      backgroundColor: 'var(--saathi-bg)',
                                      border: '1px solid var(--saathi-border)',
                                    }}
                                    aria-label={`Delete ${u.name} chats`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Complaints Metrics & Filters */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-5 grid grid-cols-3 gap-3">
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Total Logged
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1">
                    {complaints.length}
                  </p>
                </div>
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Open Queue
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1 text-amber-400">
                    {openComplaintsCount}
                  </p>
                </div>
                <div
                  className="p-3.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <p
                    className="text-xs"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    Resolved
                  </p>
                  <p className="font-mono-tabular text-2xl font-bold mt-1 text-emerald-400">
                    {resolvedComplaintsCount}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                <div
                  className="flex-1 min-w-[200px] h-11 px-3.5 flex items-center gap-2.5"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <Search
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  />
                  <input
                    type="search"
                    value={complaintSearch}
                    onChange={(e) => setComplaintSearch(e.target.value)}
                    placeholder="Search complaints, user, or summary..."
                    className="w-full bg-transparent text-sm outline-none"
                  />
                </div>

                <select
                  aria-label="Filter complaints by assistant"
                  value={complaintCompanionFilter}
                  onChange={(e) =>
                    setComplaintCompanionFilter(
                      e.target.value as 'all' | CompanionId,
                    )
                  }
                  className="h-11 px-3 text-xs font-medium outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    color: 'var(--saathi-text)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <option value="all">All Companions</option>
                  {COMPANIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter complaints by status"
                  value={complaintStatusFilter}
                  onChange={(e) =>
                    setComplaintStatusFilter(
                      e.target.value as 'all' | 'open' | 'resolved',
                    )
                  }
                  className="h-11 px-3 text-xs font-medium outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-surface)',
                    color: 'var(--saathi-text)',
                    border: '1px solid var(--saathi-border)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <option value="all">All Status</option>
                  <option value="open">Open Only</option>
                  <option value="resolved">Resolved Only</option>
                </select>
              </div>
            </div>

            {/* Complaints List */}
            <div
              className="overflow-hidden"
              style={{
                backgroundColor: 'var(--saathi-surface)',
                border: '1px solid var(--saathi-border)',
                borderRadius: 'var(--saathi-radius)',
              }}
            >
              {loadingComplaints && complaints.length === 0 ? (
                <p
                  className="py-12 text-center text-sm"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Loading escalated complaints...
                </p>
              ) : filteredComplaints.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <p className="text-sm font-medium">
                    No escalated complaints found
                  </p>
                  <p
                    className="text-xs max-w-md mx-auto"
                    style={{ color: 'var(--saathi-text-muted)' }}
                  >
                    When a user shares an issue or asks any companion to inform
                    Mayank, the escalated complaint appears here automatically.
                  </p>
                </div>
              ) : (
                <div
                  className="divide-y"
                  style={{ borderColor: 'var(--saathi-border)' }}
                >
                  {filteredComplaints.map((c) => {
                    const comp = getCompanionById(c.companionId);
                    const isOpen = c.status === 'open';
                    return (
                      <div
                        key={c.id}
                        className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:bg-white/[0.02]"
                        style={{ borderColor: 'var(--saathi-border)' }}
                      >
                        <div className="space-y-2.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <AvatarImg
                              src={comp.avatarUrl}
                              name={comp.name}
                              sizeClass="w-8 h-8"
                              accentHex={comp.accentHex}
                            />
                            <span className="font-display text-sm font-semibold">
                              {comp.name}
                            </span>
                            <span
                              className="text-xs"
                              style={{ color: 'var(--saathi-text-muted)' }}
                            >
                              · Reported by {c.userName} ({c.localUserId}) ·{' '}
                              <span className="font-mono-tabular">
                                {formatShortDateTime(c.createdAt)}
                              </span>
                            </span>
                          </div>

                          <p className="text-sm font-semibold">{c.summary}</p>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            <div
                              className="p-3 space-y-1"
                              style={{
                                backgroundColor: 'var(--saathi-bg)',
                                border: '1px solid var(--saathi-border)',
                                borderRadius: 'var(--saathi-radius)',
                              }}
                            >
                              <p
                                className="font-semibold"
                                style={{ color: 'var(--saathi-text-muted)' }}
                              >
                                User Said
                              </p>
                              <p className="leading-relaxed whitespace-pre-wrap break-words">
                                {c.userQuote}
                              </p>
                            </div>

                            <div
                              className="p-3 space-y-1"
                              style={{
                                backgroundColor: 'var(--saathi-bg)',
                                border: '1px solid var(--saathi-border)',
                                borderRadius: 'var(--saathi-radius)',
                              }}
                            >
                              <p
                                className="font-semibold"
                                style={{ color: 'var(--saathi-text-muted)' }}
                              >
                                {comp.name} Note to Mayank
                              </p>
                              <p className="leading-relaxed whitespace-pre-wrap break-words">
                                {c.assistantNote}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleComplaintStatus(c)}
                            className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                              isOpen ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                            style={{
                              backgroundColor: 'var(--saathi-bg)',
                              border: '1px solid var(--saathi-border)',
                            }}
                            title={
                              isOpen
                                ? 'Mark as Resolved'
                                : 'Reopen Complaint'
                            }
                          >
                            {isOpen ? (
                              <AlertCircle className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>{isOpen ? 'Open' : 'Resolved'}</span>
                          </button>

                          {confirmDeleteComplaintId === c.id ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteComplaint(c.id)}
                              className="h-9 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteComplaintId(c.id)}
                              className="h-9 w-9 rounded-lg flex items-center justify-center cursor-pointer text-rose-400"
                              style={{
                                backgroundColor: 'var(--saathi-bg)',
                                border: '1px solid var(--saathi-border)',
                              }}
                              aria-label={`Delete complaint ${c.id}`}
                              title="Delete Complaint"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Live Chat Inspection Modal */}
      {inspectUser ? (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectUser(null)}
        >
          <div
            className="w-full max-w-3xl h-[82vh] flex flex-col overflow-hidden rounded-2xl shadow-2xl"
            style={{
              backgroundColor: 'var(--saathi-surface)',
              border: '1px solid var(--saathi-border)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-4 flex items-center justify-between border-b shrink-0"
              style={{ borderColor: 'var(--saathi-border)' }}
            >
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold truncate">
                  {inspectUser.name} · Chat Inspection
                </h2>
                <p
                  className="text-xs font-mono-tabular truncate"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  {inspectUser.localUserId}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleExportUserChats(inspectUser)}
                  className="h-9 px-3 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--saathi-primary)',
                    color: 'var(--saathi-primary-text)',
                    borderRadius: 'var(--saathi-radius)',
                  }}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectUser(null)}
                  className="h-9 w-9 flex items-center justify-center rounded-lg cursor-pointer"
                  style={{ color: 'var(--saathi-text-muted)' }}
                  aria-label="Close inspection modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div
              className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b shrink-0"
              style={{ borderColor: 'var(--saathi-border)' }}
            >
              {COMPANIONS.map((c) => {
                const count =
                  inspectHistories.find((h) => h.companionId === c.id)?.messages
                    .length ?? 0;
                const active = inspectCompanionTab === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setInspectCompanionTab(c.id)}
                    className="h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: active
                        ? 'var(--saathi-primary)'
                        : 'var(--saathi-bg)',
                      color: active
                        ? 'var(--saathi-primary-text)'
                        : 'var(--saathi-text)',
                      border: '1px solid var(--saathi-border)',
                    }}
                  >
                    {c.name} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto saathi-scroll p-5 space-y-3">
              {loadingInspect ? (
                <p
                  className="text-sm text-center py-12"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  Loading messages...
                </p>
              ) : !activeInspectHistory ||
                activeInspectHistory.messages.length === 0 ? (
                <p
                  className="text-sm text-center py-12"
                  style={{ color: 'var(--saathi-text-muted)' }}
                >
                  No messages with {getCompanionById(inspectCompanionTab).name}.
                </p>
              ) : (
                activeInspectHistory.messages.map((m) => {
                  const dayKey = getCalendarDayKey(m.createdAt);
                  const showDivider = dayKey !== inspectLastDay;
                  inspectLastDay = dayKey;
                  const isUser = m.role === 'user';

                  return (
                    <div key={m.id} className="space-y-2.5">
                      {showDivider ? (
                        <div className="flex justify-center py-1">
                          <span
                            className="px-3 py-1 rounded-full text-[11px] font-mono-tabular"
                            style={{
                              backgroundColor: 'var(--saathi-bg)',
                              color: 'var(--saathi-text-muted)',
                              border: '1px solid var(--saathi-border)',
                            }}
                          >
                            {getDateDividerLabel(m.createdAt)}
                          </span>
                        </div>
                      ) : null}
                      <div
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className="max-w-[80%] px-3.5 py-2.5 text-sm space-y-1"
                          style={{
                            backgroundColor: isUser
                              ? 'var(--saathi-user-bubble)'
                              : 'var(--saathi-assistant-bubble)',
                            color: isUser
                              ? 'var(--saathi-user-bubble-text)'
                              : 'var(--saathi-text)',
                            border: '1px solid var(--saathi-border)',
                            borderRadius: 'var(--saathi-radius)',
                          }}
                        >
                          <p className="whitespace-pre-wrap break-words">
                            {m.content}
                          </p>
                          <p className="text-[10px] font-mono-tabular opacity-75">
                            {formatMessageTime(m.createdAt)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
