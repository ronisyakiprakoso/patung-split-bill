import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Camera, LayoutGrid, Plus, User } from 'lucide-react';
import {
  authFetch,
  getAccessToken,
  getSupabaseBrowserClient,
  logOut,
  mapSupabaseUser,
  type AuthUser,
} from './lib/supabaseAuth.ts';
import type {
  GroupCategory,
  GroupDetail,
  GroupSummaryCard,
  SplitMethod,
  TransferEdge,
  UserProfile,
} from './shared/types.ts';
import { ReceiptScannerView } from './components/ReceiptScannerView.tsx';

const LandingView = lazy(() =>
  import('./components/LandingView.tsx').then((m) => ({ default: m.LandingView })),
);
const DashboardView = lazy(() =>
  import('./components/DashboardView.tsx').then((m) => ({ default: m.DashboardView })),
);
const GroupDetailView = lazy(() =>
  import('./components/GroupDetailView.tsx').then((m) => ({ default: m.GroupDetailView })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView.tsx').then((m) => ({ default: m.ProfileView })),
);
const AuthModal = lazy(() =>
  import('./components/AuthModal.tsx').then((m) => ({ default: m.AuthModal })),
);
const CreateGroupModal = lazy(() =>
  import('./components/CreateGroupModal.tsx').then((m) => ({ default: m.CreateGroupModal })),
);

interface DemoCardInfo {
  inviteCode: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  expenseCount: number;
  totalExpense: number;
  rawTransferCount: number;
  simplifiedTransferCount: number;
  savedTransferCount: number;
}

type Screen = 'receipt' | 'landing' | 'dashboard' | 'group' | 'profile';

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [groups, setGroups] = useState<GroupSummaryCard[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [demos, setDemos] = useState<DemoCardInfo[]>([]);

  const [screen, setScreen] = useState<Screen>('receipt');
  const [receiptResetKey, setReceiptResetKey] = useState(0);
  const [activeGroup, setActiveGroup] = useState<GroupDetail | null>(null);
  const [activeIsDemo, setActiveIsDemo] = useState(false);
  const [loadingGroup, setLoadingGroup] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const updateUrlGroupParam = useCallback((inviteCode: string | null) => {
    const url = new URL(window.location.href);
    if (inviteCode) {
      url.searchParams.set('group', inviteCode);
    } else {
      url.searchParams.delete('group');
    }
    window.history.replaceState({}, '', url.toString());
  }, []);

  const loadDemos = useCallback(async () => {
    try {
      const res = await fetch('/api/public/demos');
      if (res.ok) {
        const data = await res.json();
        setDemos(data.demos ?? []);
      }
    } catch {
      // ignore transient error on landing load
    }
  }, []);

  const loadProfileAndGroups = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) {
      setProfile(null);
      setGroups([]);
      return;
    }
    setLoadingGroups(true);
    setGlobalError(null);
    try {
      const [meRes, grpRes] = await Promise.all([
        authFetch('/api/me'),
        authFetch('/api/groups'),
      ]);
      if (meRes.ok) {
        const meData = await meRes.json();
        setProfile(meData.user);
      }
      if (grpRes.ok) {
        const grpData = await grpRes.json();
        setGroups(grpData.groups ?? []);
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Gagal memuat data akun.');
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  const openGroupByInviteCode = useCallback(
    async (inviteCode: string) => {
      setLoadingGroup(true);
      setGlobalError(null);
      try {
        const headers: HeadersInit = {};
        const token = await getAccessToken();
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }
        const res = await fetch(`/api/public/groups/${encodeURIComponent(inviteCode)}`, {
          headers,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? 'Grup tidak ditemukan.');
        }
        setActiveGroup(data.group);
        setActiveIsDemo(Boolean(data.isDemo));
        setScreen('group');
        updateUrlGroupParam(inviteCode);
        window.scrollTo({ top: 0 });
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Gagal membuka grup.');
      } finally {
        setLoadingGroup(false);
      }
    },
    [updateUrlGroupParam],
  );

  // Initial auth & demos listener (Supabase Auth)
  useEffect(() => {
    loadDemos();
    let active = true;
    let unsubscribe: (() => void) | undefined;

    getSupabaseBrowserClient().then(async (client) => {
      if (!active) return;
      if (!client) {
        setAuthUser(null);
        setAuthReady(true);
        return;
      }

      const { data } = await client.auth.getSession();
      if (!active) return;
      const initialUser = mapSupabaseUser(data.session?.user ?? null);
      setAuthUser(initialUser);
      setAuthReady(true);
      if (initialUser) {
        loadProfileAndGroups();
      } else {
        setProfile(null);
        setGroups([]);
      }

      const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        const nextUser = mapSupabaseUser(session?.user ?? null);
        setAuthUser(nextUser);
        setAuthReady(true);
        if (nextUser) {
          loadProfileAndGroups();
        } else {
          setProfile(null);
          setGroups([]);
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [loadDemos, loadProfileAndGroups]);

  // Open invite link from ?group=<code> on initial mount
  useEffect(() => {
    if (!authReady) return;
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('group');
    if (inviteCode) {
      openGroupByInviteCode(inviteCode);
    }
  }, [authReady, openGroupByInviteCode]);

  function goReceipt(reset = false) {
    updateUrlGroupParam(null);
    setActiveGroup(null);
    setActiveIsDemo(false);
    setGlobalError(null);
    if (reset) {
      setReceiptResetKey((k) => k + 1);
    }
    setScreen('receipt');
    window.scrollTo({ top: 0 });
  }

  function goGroups() {
    updateUrlGroupParam(null);
    setActiveGroup(null);
    setActiveIsDemo(false);
    setGlobalError(null);
    setScreen(authUser ? 'dashboard' : 'landing');
  }

  function goHome() {
    goGroups();
  }

  function handleGetStarted() {
    if (authUser) {
      setCreateModalOpen(true);
    } else {
      setAuthModalOpen(true);
    }
  }

  async function handleCreateGroup(payload: {
    name: string;
    description: string;
    category: GroupCategory;
    memberNames: string[];
  }) {
    const res = await authFetch('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal membuat grup.');
    setActiveGroup(data.group);
    setActiveIsDemo(false);
    setScreen('group');
    updateUrlGroupParam(data.group.inviteCode);
    await loadProfileAndGroups();
  }

  async function handleJoinGroup(claimMemberId?: number) {
    if (!activeGroup) return;
    const res = await authFetch(
      `/api/public/groups/${encodeURIComponent(activeGroup.inviteCode)}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ claimMemberId }),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal bergabung ke grup.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleSaveExpense(
    expenseId: number | null,
    payload: {
      paidByMemberId: number;
      title: string;
      category: string;
      amount: number;
      splitMethod: SplitMethod;
      expenseDate: string;
      notes: string | null;
      splits: Array<{ memberId: number; shareAmount?: number; percentage?: number }>;
    },
  ) {
    if (!activeGroup) return;
    const url = expenseId
      ? `/api/groups/${activeGroup.id}/expenses/${expenseId}`
      : `/api/groups/${activeGroup.id}/expenses`;
    const method = expenseId ? 'PUT' : 'POST';
    const res = await authFetch(url, { method, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal menyimpan pengeluaran.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleDeleteExpense(expenseId: number) {
    if (!activeGroup) return;
    const isSettlement = expenseId < 0;
    const url = isSettlement
      ? `/api/groups/${activeGroup.id}/settlements/${Math.abs(expenseId)}`
      : `/api/groups/${activeGroup.id}/expenses/${expenseId}`;
    const res = await authFetch(url, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal menghapus catatan.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleSettleTransfer(edge: TransferEdge) {
    if (!activeGroup) return;
    const res = await authFetch(`/api/groups/${activeGroup.id}/settlements`, {
      method: 'POST',
      body: JSON.stringify({
        fromMemberId: edge.fromMemberId,
        toMemberId: edge.toMemberId,
        amount: edge.amount,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal mencatat pelunasan.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleAddMember(name: string, paymentNote: string | null) {
    if (!activeGroup) return;
    const res = await authFetch(`/api/groups/${activeGroup.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ name, paymentNote }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal menambah anggota.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleUpdateMember(memberId: number, name: string, paymentNote: string | null) {
    if (!activeGroup) return;
    const res = await authFetch(`/api/groups/${activeGroup.id}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, paymentNote }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal memperbarui anggota.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleDeleteMember(memberId: number) {
    if (!activeGroup) return;
    const res = await authFetch(`/api/groups/${activeGroup.id}/members/${memberId}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal menghapus anggota.');
    setActiveGroup(data.group);
    await loadProfileAndGroups();
  }

  async function handleDeleteGroup() {
    if (!activeGroup) return;
    const res = await authFetch(`/api/groups/${activeGroup.id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal menghapus grup.');
    await loadProfileAndGroups();
    goHome();
  }

  async function handleSaveProfile(payload: {
    displayName: string;
    bankName: string | null;
    accountNumber: string | null;
  }) {
    const res = await authFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Gagal memperbarui profil.');
    setProfile(data.user);
  }

  async function handleSignOut() {
    await logOut();
    updateUrlGroupParam(null);
    setActiveGroup(null);
    setActiveIsDemo(false);
    setScreen('receipt');
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <button
            type="button"
            onClick={() => goReceipt(true)}
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Patung
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => goReceipt(false)}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 transition-colors ${
                screen === 'receipt' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              Foto Struk
            </button>
            <button
              type="button"
              onClick={goGroups}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 transition-colors ${
                screen === 'dashboard' || screen === 'landing' ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              Grup Patungan
            </button>
            <button
              type="button"
              onClick={() => openGroupByInviteCode('demo-kos')}
              className={`whitespace-nowrap shrink-0 hover:text-slate-900 transition-colors ${
                screen === 'group' && activeIsDemo ? 'text-slate-900 font-semibold' : ''
              }`}
            >
              Contoh Grup
            </button>
            {authUser && (
              <button
                type="button"
                onClick={() => {
                  updateUrlGroupParam(null);
                  setScreen('profile');
                }}
                className={`whitespace-nowrap shrink-0 hover:text-slate-900 transition-colors ${
                  screen === 'profile' ? 'text-slate-900 font-semibold' : ''
                }`}
              >
                Profil
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {authUser ? (
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="min-h-[38px] px-4 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Grup</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[38px] px-4 rounded-xl bg-teal-600 text-white text-xs sm:text-sm font-semibold hover:bg-teal-700 transition-colors whitespace-nowrap shrink-0"
              >
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6">
        {globalError && (
          <div className="mt-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {loadingGroup ? (
          <div className="py-20 text-center text-sm text-slate-500">Memuat data grup...</div>
        ) : screen === 'receipt' ? (
          <ReceiptScannerView key={receiptResetKey} onOpenGroups={goGroups} />
        ) : (
          <Suspense fallback={<div className="py-16 text-center text-sm text-slate-500">Memuat...</div>}>
            {screen === 'group' && activeGroup ? (
              <GroupDetailView
                group={activeGroup}
                isDemo={activeIsDemo}
                isAuthenticated={Boolean(authUser)}
                onBack={goHome}
                onRequestAuth={() => setAuthModalOpen(true)}
                onCreateOwnGroup={handleGetStarted}
                onJoinGroup={handleJoinGroup}
                onSaveExpense={handleSaveExpense}
                onDeleteExpense={handleDeleteExpense}
                onSettleTransfer={handleSettleTransfer}
                onAddMember={handleAddMember}
                onUpdateMember={handleUpdateMember}
                onDeleteMember={handleDeleteMember}
                onDeleteGroup={handleDeleteGroup}
              />
            ) : screen === 'dashboard' && authUser ? (
              <DashboardView
                userName={profile?.displayName ?? authUser.displayName ?? 'Teman'}
                groups={groups}
                loading={loadingGroups}
                onCreateGroup={() => setCreateModalOpen(true)}
                onSelectGroup={(code) => openGroupByInviteCode(code)}
                onOpenDemo={(code) => openGroupByInviteCode(code)}
              />
            ) : screen === 'profile' && profile ? (
              <ProfileView
                profile={profile}
                onSave={handleSaveProfile}
                onSignOut={handleSignOut}
              />
            ) : (
              <LandingView
                demos={demos}
                onGetStarted={handleGetStarted}
                onOpenDemo={(code) => openGroupByInviteCode(code)}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* Footer (desktop) */}
      <footer className="hidden lg:block border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between text-xs text-slate-500">
          <span>Patung — Bagi struk cepat &amp; patungan kelompok</span>
          <span>PostgreSQL · Express · React</span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar (height 64px <= 15% mobile viewport cap) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 items-center"
        aria-label="Navigasi utama"
      >
        <button
          type="button"
          onClick={() => goReceipt(false)}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            screen === 'receipt' ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <Camera className="w-5 h-5" />
          <span>Foto Struk</span>
        </button>

        <button
          type="button"
          onClick={goGroups}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            screen === 'landing' || screen === 'dashboard' || screen === 'group'
              ? 'text-teal-700'
              : 'text-slate-500'
          }`}
        >
          <LayoutGrid className="w-5 h-5" />
          <span>Grup</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (authUser) {
              updateUrlGroupParam(null);
              setScreen('profile');
            } else {
              setAuthModalOpen(true);
            }
          }}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            screen === 'profile' ? 'text-teal-700' : 'text-slate-500'
          }`}
        >
          <User className="w-5 h-5" />
          <span>{authUser ? 'Profil' : 'Masuk'}</span>
        </button>
      </nav>

      {/* Modals */}
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={authModalOpen}
            onClose={() => setAuthModalOpen(false)}
            onSuccess={() => {
              if (screen === 'landing') {
                setScreen('dashboard');
              }
              loadProfileAndGroups();
              if (activeGroup && !activeIsDemo) {
                openGroupByInviteCode(activeGroup.inviteCode);
              }
            }}
          />
        </Suspense>
      )}

      {createModalOpen && (
        <Suspense fallback={null}>
          <CreateGroupModal
            isOpen={createModalOpen}
            onClose={() => setCreateModalOpen(false)}
            currentUserName={profile?.displayName ?? authUser?.displayName ?? 'Saya'}
            onCreate={handleCreateGroup}
          />
        </Suspense>
      )}
    </div>
  );
}
