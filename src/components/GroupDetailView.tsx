import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ExpenseItem,
  GroupDetail,
  SplitMethod,
  TransferEdge,
} from '../shared/types.ts';
import {
  buildWhatsAppShareText,
  buildWhatsAppUrl,
  formatDateId,
  formatRupiah,
} from '../shared/debtSimplifier.ts';
import { AvatarCircle } from './ui/AvatarCircle.tsx';
import { DebtGraphComparison } from './DebtGraphComparison.tsx';
import { ExpenseModal } from './ExpenseModal.tsx';

const SPLIT_LABELS: Record<SplitMethod, string> = {
  equal: 'Bagi rata',
  percentage: 'Persentase',
  exact: 'Nominal',
};

interface GroupDetailViewProps {
  group: GroupDetail;
  isDemo: boolean;
  isAuthenticated: boolean;
  onBack: () => void;
  onRequestAuth: () => void;
  onCreateOwnGroup: () => void;
  onJoinGroup: (claimMemberId?: number) => Promise<void>;
  onSaveExpense: (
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
  ) => Promise<void>;
  onDeleteExpense: (expenseId: number) => Promise<void>;
  onSettleTransfer: (edge: TransferEdge) => Promise<void>;
  onAddMember: (name: string, paymentNote: string | null) => Promise<void>;
  onUpdateMember: (memberId: number, name: string, paymentNote: string | null) => Promise<void>;
  onDeleteMember: (memberId: number) => Promise<void>;
  onDeleteGroup: () => Promise<void>;
}

export function GroupDetailView({
  group,
  isDemo,
  isAuthenticated,
  onBack,
  onRequestAuth,
  onCreateOwnGroup,
  onJoinGroup,
  onSaveExpense,
  onDeleteExpense,
  onSettleTransfer,
  onAddMember,
  onUpdateMember,
  onDeleteMember,
  onDeleteGroup,
}: GroupDetailViewProps) {
  const [activeTab, setActiveTab] = useState<'ringkasan' | 'pengeluaran' | 'anggota'>('ringkasan');
  const [copied, setCopied] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberNote, setNewMemberNote] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<number | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberNote, setEditMemberNote] = useState('');
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<number | null>(null);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedClaimId, setSelectedClaimId] = useState<string>('');

  const inviteUrl = useMemo(() => {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?group=${encodeURIComponent(group.inviteCode)}`;
  }, [group.inviteCode]);

  const whatsAppUrl = useMemo(() => {
    const text = buildWhatsAppShareText(group.name, inviteUrl, group.summary);
    return buildWhatsAppUrl(text);
  }, [group.name, inviteUrl, group.summary]);

  const unclaimedMembers = useMemo(
    () => group.members.filter((m) => m.userId === null),
    [group.members],
  );

  const memberNameMap = useMemo(() => {
    return new Map(group.members.map((m) => [m.id, m.name]));
  }, [group.members]);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError('Gagal menyalin link. Salin secara manual dari bilah alamat.');
    }
  }

  async function handleAddMemberSubmit(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    if (!newMemberName.trim()) return;
    setBusy(true);
    try {
      await onAddMember(newMemberName.trim(), newMemberNote.trim() || null);
      setNewMemberName('');
      setNewMemberNote('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menambah anggota.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateMemberSubmit(memberId: number) {
    setActionError(null);
    if (!editMemberName.trim()) return;
    setBusy(true);
    try {
      await onUpdateMember(memberId, editMemberName.trim(), editMemberNote.trim() || null);
      setEditingMemberId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal memperbarui anggota.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(memberId: number) {
    setActionError(null);
    setBusy(true);
    try {
      await onDeleteMember(memberId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menghapus anggota.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    setActionError(null);
    if (!isAuthenticated) {
      onRequestAuth();
      return;
    }
    setBusy(true);
    try {
      const claimId = selectedClaimId ? Number(selectedClaimId) : undefined;
      await onJoinGroup(claimId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal bergabung ke grup.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-5 pb-28 lg:pb-14 space-y-5">
      {/* Header Grup */}
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={onBack}
          className="self-start min-h-[40px] -ml-2 px-2 rounded-xl text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1.5 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali</span>
        </button>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">
                {isDemo ? 'Contoh Grup (Baca Saja)' : `Kode: ${group.inviteCode}`} ·{' '}
                {group.members.length} anggota ·{' '}
                {group.expenses.filter((e) => !e.isSettlement).length} pengeluaran
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight break-words">
                {group.name}
              </h1>
              {group.description && (
                <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">{group.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyLink}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 text-teal-600" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Link Tersalin' : 'Salin Link'}</span>
              </button>

              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Bagikan WhatsApp</span>
              </a>

              {group.canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingExpense(null);
                    setExpenseModalOpen(true);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Catat Pengeluaran</span>
                </button>
              )}
            </div>
          </div>

          {/* 3 Ringkasan Cepat */}
          <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-slate-500">Total pengeluaran</p>
              <p className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900">
                {formatRupiah(group.summary.totalExpense)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Transfer optimal</p>
              <p className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-teal-700">
                {group.summary.simplifiedTransferCount}x
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Penghematan</p>
              <p className="mt-1 text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900">
                {group.summary.savedTransferCount > 0
                  ? `Hemat ${group.summary.savedTransferCount}x`
                  : 'Optimal'}
              </p>
            </div>
          </div>
        </div>

        {/* Banner Demo / Join */}
        {isDemo && (
          <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Anda sedang melihat contoh grup interaktif</p>
              <p className="text-xs text-slate-300 mt-0.5">
                Coba lihat cara transfer disederhanakan atau bagikan hasilnya ke WhatsApp.
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateOwnGroup}
              className="min-h-[42px] px-4 rounded-xl bg-teal-500 text-slate-950 text-sm font-semibold hover:bg-teal-400 transition-colors whitespace-nowrap shrink-0"
            >
              Buat Grup Sendiri
            </button>
          </div>
        )}

        {!isDemo && !group.isMember && (
          <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-teal-950">
                Ingin ikut mencatat pengeluaran di grup ini?
              </p>
              <p className="text-xs text-teal-800 mt-0.5">
                Saat ini Anda dapat melihat semua rincian tanpa mendaftar. Gabung untuk menambah
                catatan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAuthenticated && unclaimedMembers.length > 0 && (
                <select
                  value={selectedClaimId}
                  onChange={(e) => setSelectedClaimId(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl border border-teal-300 bg-white text-xs font-medium text-slate-800"
                >
                  <option value="">Gabung sebagai anggota baru</option>
                  {unclaimedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      Saya adalah {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={handleJoin}
                disabled={busy}
                className="min-h-[42px] px-4 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isAuthenticated ? 'Gabung Grup' : 'Masuk untuk Gabung'}</span>
              </button>
            </div>
          </div>
        )}

        {actionError && (
          <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3" role="alert">
            {actionError}
          </p>
        )}
      </div>

      {/* Tab Navigation */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl max-w-md">
        {(
          [
            { key: 'ringkasan', label: 'Ringkasan' },
            { key: 'pengeluaran', label: 'Pengeluaran' },
            { key: 'anggota', label: 'Anggota' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'ringkasan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7">
            <DebtGraphComparison
              summary={group.summary}
              canSettle={group.canEdit}
              onSettle={async (edge) => {
                setActionError(null);
                try {
                  await onSettleTransfer(edge);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : 'Gagal mencatat pelunasan.');
                }
              }}
            />
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Saldo Tiap Anggota</h3>
              <p className="text-xs text-slate-500 mt-0.5">Total dibayar dikurangi porsi masing-masing</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {group.summary.balances.map((b) => (
                <li key={b.memberId} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarCircle name={b.name} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{b.name}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Bayar {formatRupiah(b.totalPaid)} · Porsi {formatRupiah(b.totalOwed)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-mono font-bold tabular-nums ${
                        b.netBalance > 0
                          ? 'text-teal-700'
                          : b.netBalance < 0
                            ? 'text-rose-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {b.netBalance > 0 ? '+' : ''}
                      {formatRupiah(b.netBalance)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {b.netBalance > 0
                        ? 'Menerima'
                        : b.netBalance < 0
                          ? 'Harus bayar'
                          : 'Lunas'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {activeTab === 'pengeluaran' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Riwayat Pengeluaran</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {group.expenses.length} catatan transaksi di grup ini
              </p>
            </div>
            {group.canEdit && (
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            )}
          </div>

          {group.expenses.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-slate-900">Belum ada pengeluaran tercatat</p>
              <p className="text-xs text-slate-500 mt-1">
                Catat pembelian pertama agar perhitungan pembagian langsung muncul.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {group.expenses.map((exp) => (
                <li key={exp.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                        <span>{formatDateId(exp.expenseDate)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{exp.isSettlement ? 'Pelunasan' : exp.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{SPLIT_LABELS[exp.splitMethod] ?? exp.splitMethod}</span>
                      </div>
                      <p className="mt-1 text-base font-bold text-slate-900">{exp.title}</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Dibayar oleh <strong className="font-semibold">{exp.paidByName}</strong>
                        {exp.notes ? ` · ${exp.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <span
                        className={`text-base font-mono font-bold tabular-nums ${
                          exp.isSettlement ? 'text-teal-700' : 'text-slate-900'
                        }`}
                      >
                        {formatRupiah(exp.amount)}
                      </span>
                      {group.canEdit && (
                        <div className="flex items-center gap-1">
                          {!exp.isSettlement && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExpense(exp);
                                setExpenseModalOpen(true);
                              }}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                              aria-label={`Ubah ${exp.title}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpenseId(exp.id)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            aria-label={`Hapus ${exp.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Detail porsi per orang */}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    {exp.splits.map((s) => (
                      <span key={s.id} className="font-mono tabular-nums">
                        {memberNameMap.get(s.memberId) ?? 'Anggota'}: {formatRupiah(s.shareAmount)}
                        {exp.splitMethod === 'percentage' && s.percentage != null
                          ? ` (${s.percentage}%)`
                          : ''}
                      </span>
                    ))}
                  </div>

                  {confirmDeleteExpenseId === exp.id && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-rose-900 font-medium">
                        Hapus catatan "{exp.title}"?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExpenseId(null)}
                          className="min-h-[34px] px-3 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteExpense(exp.id);
                            setConfirmDeleteExpenseId(null);
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-rose-600 text-white font-semibold"
                        >
                          Ya, Hapus
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === 'anggota' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Daftar Anggota</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tambahkan nomor rekening atau e-wallet agar muncul di rekomendasi transfer
              </p>
            </div>
            <ul className="divide-y divide-slate-100">
              {group.members.map((m) => {
                const isEditing = editingMemberId === m.id;
                return (
                  <li key={m.id} className="px-5 py-4">
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={editMemberName}
                            onChange={(e) => setEditMemberName(e.target.value)}
                            placeholder="Nama anggota"
                            className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                          />
                          <input
                            type="text"
                            value={editMemberNote}
                            onChange={(e) => setEditMemberNote(e.target.value)}
                            placeholder="Contoh: BCA 1234567890"
                            className="min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleUpdateMemberSubmit(m.id)}
                            disabled={busy}
                            className="min-h-[38px] px-4 rounded-xl bg-teal-600 text-white text-xs font-semibold"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMemberId(null)}
                            className="min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <AvatarCircle name={m.name} size="md" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {m.name}
                              {m.isCurrentUser ? ' (Anda)' : ''}
                            </p>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {m.role === 'owner' ? 'Pembuat grup' : 'Anggota'} ·{' '}
                              {m.paymentNote ?? 'Belum ada catatan rekening'}
                            </p>
                          </div>
                        </div>

                        {group.canEdit && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemberId(m.id);
                                setEditMemberName(m.name);
                                setEditMemberNote(m.paymentNote ?? '');
                              }}
                              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"
                              aria-label={`Ubah ${m.name}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {group.isOwner && m.role !== 'owner' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(m.id)}
                                disabled={busy}
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                aria-label={`Hapus ${m.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="lg:col-span-5 space-y-5">
            {group.canEdit && (
              <form
                onSubmit={handleAddMemberSubmit}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <h3 className="text-base font-bold text-slate-900">Tambah Anggota Baru</h3>
                <div>
                  <label htmlFor="new-member-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Nama panggilan
                  </label>
                  <input
                    id="new-member-name"
                    type="text"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="Contoh: Dika"
                    required
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="new-member-note" className="block text-xs font-medium text-slate-700 mb-1">
                    Info rekening / e-wallet (opsional)
                  </label>
                  <input
                    id="new-member-note"
                    type="text"
                    value={newMemberNote}
                    onChange={(e) => setNewMemberNote(e.target.value)}
                    placeholder="Contoh: GoPay 0812-xxxx-xxxx"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60"
                >
                  {busy ? 'Menambahkan...' : 'Tambahkan Anggota'}
                </button>
              </form>
            )}

            {group.isOwner && !isDemo && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Hapus Grup</h3>
                <p className="text-xs text-slate-500">
                  Menghapus grup akan menghapus seluruh riwayat pengeluaran dan pembagiannya secara
                  permanen.
                </p>
                {confirmDeleteGroup ? (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGroup(false)}
                      className="flex-1 min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={onDeleteGroup}
                      className="flex-1 min-h-[40px] rounded-xl bg-rose-600 text-white text-xs font-semibold"
                    >
                      Ya, Hapus Grup
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGroup(true)}
                    className="min-h-[40px] px-4 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 transition-colors"
                  >
                    Hapus Grup Ini
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ExpenseModal
        isOpen={expenseModalOpen}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
        members={group.members}
        initialExpense={editingExpense}
        onSave={async (payload) => {
          await onSaveExpense(editingExpense?.id ?? null, payload);
        }}
      />
    </div>
  );
}
