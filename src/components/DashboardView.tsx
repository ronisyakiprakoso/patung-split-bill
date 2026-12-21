import { useMemo, useState } from 'react';
import { Plus, ChevronRight, ArrowRight } from 'lucide-react';
import type { GroupCategory, GroupSummaryCard } from '../shared/types.ts';
import { formatRupiah } from '../shared/debtSimplifier.ts';

const CATEGORY_LABELS: Record<GroupCategory, string> = {
  makan: 'Makan Bareng',
  kos: 'Kos & Kontrakan',
  iuran: 'Iuran Kelompok',
  liburan: 'Liburan',
  lainnya: 'Lainnya',
};

interface DashboardViewProps {
  userName: string;
  groups: GroupSummaryCard[];
  loading: boolean;
  onCreateGroup: () => void;
  onSelectGroup: (inviteCode: string) => void;
  onOpenDemo: (inviteCode: string) => void;
}

export function DashboardView({
  userName,
  groups,
  loading,
  onCreateGroup,
  onSelectGroup,
  onOpenDemo,
}: DashboardViewProps) {
  const [filter, setFilter] = useState<'all' | GroupCategory>('all');

  const totals = useMemo(() => {
    let receive = 0;
    let owe = 0;
    for (const g of groups) {
      if (g.myNetBalance > 0) receive += g.myNetBalance;
      if (g.myNetBalance < 0) owe += Math.abs(g.myNetBalance);
    }
    return { receive, owe, net: receive - owe };
  }, [groups]);

  const filtered = useMemo(() => {
    if (filter === 'all') return groups;
    return groups.filter((g) => g.category === filter);
  }, [groups, filter]);

  return (
    <div className="space-y-6 pb-24 lg:pb-12 pt-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Halo, {userName.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Ringkasan semua grup patungan dan posisi saldo Anda.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateGroup}
          className="min-h-[44px] px-5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 active:scale-[0.99] transition-all flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Grup Baru</span>
        </button>
      </div>

      {/* Ringkasan Saldo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Total yang diterima</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-teal-700">
            {formatRupiah(totals.receive)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Piutang dari teman</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Total harus dibayar</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-700">
            {formatRupiah(totals.owe)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Utang ke teman</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Posisi bersih</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(totals.net)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totals.net > 0 ? 'Menerima' : totals.net < 0 ? 'Harus bayar' : 'Lunas'} ·{' '}
            {groups.length} grup aktif
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { key: 'all', label: 'Semua' },
            { key: 'makan', label: 'Makan' },
            { key: 'kos', label: 'Kos' },
            { key: 'iuran', label: 'Iuran' },
            { key: 'liburan', label: 'Liburan' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={`min-h-[40px] px-4 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
              filter === item.key
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <h2 className="text-lg font-bold text-slate-900">
            {groups.length === 0
              ? 'Belum ada grup patungan'
              : 'Tidak ada grup di kategori ini'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
            Buat grup pertama Anda untuk mencatat pengeluaran bersama, atau buka contoh grup untuk
            melihat cara kerjanya.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onCreateGroup}
              className="min-h-[44px] px-5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors"
            >
              Buat Grup Baru
            </button>
            <button
              type="button"
              onClick={() => onOpenDemo('demo-kos')}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5"
            >
              <span>Lihat Contoh Kos Melati</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => onSelectGroup(g.inviteCode)}
              className="text-left bg-white border border-slate-200 rounded-2xl p-5 hover:border-teal-400 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">
                    {CATEGORY_LABELS[g.category] ?? g.category} · {g.memberCount} anggota ·{' '}
                    {g.expenseCount} pengeluaran
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-slate-900 truncate">{g.name}</h3>
                  {g.description && (
                    <p className="mt-1 text-sm text-slate-600 line-clamp-1">{g.description}</p>
                  )}
                </div>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0 mt-1" />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">Total grup</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-slate-900">
                    {formatRupiah(g.totalExpense)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">
                    {g.myNetBalance > 0
                      ? 'Menerima'
                      : g.myNetBalance < 0
                        ? 'Harus bayar'
                        : 'Lunas'}
                  </p>
                  <p
                    className={`text-sm font-mono font-bold tabular-nums ${
                      g.myNetBalance > 0
                        ? 'text-teal-700'
                        : g.myNetBalance < 0
                          ? 'text-rose-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {formatRupiah(Math.abs(g.myNetBalance))}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
