import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ExpenseItem, GroupMember, SplitMethod } from '../shared/types.ts';
import {
  calculateEqualShares,
  calculatePercentageShares,
  formatRupiah,
} from '../shared/debtSimplifier.ts';

interface ExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: GroupMember[];
  initialExpense?: ExpenseItem | null;
  onSave: (payload: {
    paidByMemberId: number;
    title: string;
    category: string;
    amount: number;
    splitMethod: SplitMethod;
    expenseDate: string;
    notes: string | null;
    splits: Array<{ memberId: number; shareAmount?: number; percentage?: number }>;
  }) => Promise<void>;
}

const EXPENSE_CATEGORIES = [
  'Makan & Minum',
  'Utilitas',
  'Transportasi',
  'Penginapan',
  'Belanja',
  'Iuran',
  'Umum',
];

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function ExpenseModal({
  isOpen,
  onClose,
  members,
  initialExpense,
  onSave,
}: ExpenseModalProps) {
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState('Makan & Minum');
  const [paidByMemberId, setPaidByMemberId] = useState<number>(members[0]?.id ?? 0);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>('equal');
  const [expenseDate, setExpenseDate] = useState(getTodayIso());
  const [notes, setNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [pctMap, setPctMap] = useState<Record<number, string>>({});
  const [exactMap, setExactMap] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialExpense) {
      setTitle(initialExpense.title);
      setAmountInput(String(initialExpense.amount));
      setCategory(initialExpense.category || 'Umum');
      setPaidByMemberId(initialExpense.paidByMemberId);
      setSplitMethod(initialExpense.splitMethod);
      setExpenseDate(initialExpense.expenseDate);
      setNotes(initialExpense.notes ?? '');

      const splitIds = initialExpense.splits.map((s) => s.memberId);
      setSelectedIds(splitIds.length ? splitIds : members.map((m) => m.id));

      const nextPct: Record<number, string> = {};
      const nextExact: Record<number, string> = {};
      for (const m of members) {
        const sp = initialExpense.splits.find((s) => s.memberId === m.id);
        nextPct[m.id] = sp?.percentage != null ? String(sp.percentage) : '0';
        nextExact[m.id] = sp ? String(sp.shareAmount) : '0';
      }
      setPctMap(nextPct);
      setExactMap(nextExact);
    } else {
      setTitle('');
      setAmountInput('');
      setCategory('Makan & Minum');
      const currentMember = members.find((m) => m.isCurrentUser) ?? members[0];
      setPaidByMemberId(currentMember?.id ?? 0);
      setSplitMethod('equal');
      setExpenseDate(getTodayIso());
      setNotes('');
      setSelectedIds(members.map((m) => m.id));

      const evenPct = members.length > 0 ? (100 / members.length).toFixed(2) : '0';
      const nextPct: Record<number, string> = {};
      const nextExact: Record<number, string> = {};
      for (const m of members) {
        nextPct[m.id] = evenPct;
        nextExact[m.id] = '0';
      }
      setPctMap(nextPct);
      setExactMap(nextExact);
    }
  }, [isOpen, initialExpense, members]);

  const numericAmount = useMemo(() => {
    const cleaned = amountInput.replace(/[^\d]/g, '');
    return cleaned ? Number(cleaned) : 0;
  }, [amountInput]);

  const equalPreview = useMemo(() => {
    if (numericAmount <= 0 || selectedIds.length === 0) return new Map<number, number>();
    const res = calculateEqualShares(numericAmount, selectedIds);
    return new Map(res.map((r) => [r.memberId, r.shareAmount]));
  }, [numericAmount, selectedIds]);

  const pctTotal = useMemo(() => {
    return members.reduce((sum, m) => sum + (Number(pctMap[m.id] || 0) || 0), 0);
  }, [members, pctMap]);

  const pctPreview = useMemo(() => {
    if (numericAmount <= 0 || Math.abs(pctTotal - 100) > 0.05) return new Map<number, number>();
    const active = members
      .map((m) => ({ memberId: m.id, percentage: Number(pctMap[m.id] || 0) || 0 }))
      .filter((e) => e.percentage > 0);
    const res = calculatePercentageShares(numericAmount, active);
    return new Map(res.map((r) => [r.memberId, r.shareAmount]));
  }, [numericAmount, members, pctMap, pctTotal]);

  const exactTotal = useMemo(() => {
    return members.reduce((sum, m) => {
      const cleaned = (exactMap[m.id] ?? '').replace(/[^\d]/g, '');
      return sum + (cleaned ? Number(cleaned) : 0);
    }, 0);
  }, [members, exactMap]);

  if (!isOpen) return null;

  function toggleMember(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function distributeEvenlyPct() {
    if (members.length === 0) return;
    const base = Math.floor((100 / members.length) * 100) / 100;
    const next: Record<number, string> = {};
    let running = 0;
    members.forEach((m, idx) => {
      if (idx === members.length - 1) {
        next[m.id] = (100 - running).toFixed(2).replace(/\.00$/, '');
      } else {
        running += base;
        next[m.id] = String(base);
      }
    });
    setPctMap(next);
  }

  function distributeEvenlyExact() {
    if (members.length === 0 || numericAmount <= 0) return;
    const shares = calculateEqualShares(
      numericAmount,
      members.map((m) => m.id),
    );
    const next: Record<number, string> = {};
    for (const s of shares) {
      next[s.memberId] = String(s.shareAmount);
    }
    setExactMap(next);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (title.trim().length < 2) {
      setError('Judul pengeluaran minimal 2 karakter.');
      return;
    }
    if (numericAmount < 100) {
      setError('Nominal minimal Rp 100.');
      return;
    }
    if (!paidByMemberId) {
      setError('Pilih siapa yang membayar terlebih dahulu.');
      return;
    }

    let splits: Array<{ memberId: number; shareAmount?: number; percentage?: number }> = [];

    if (splitMethod === 'equal') {
      if (selectedIds.length === 0) {
        setError('Pilih minimal satu peserta untuk dibagi rata.');
        return;
      }
      splits = selectedIds.map((memberId) => ({ memberId }));
    } else if (splitMethod === 'percentage') {
      if (Math.abs(pctTotal - 100) > 0.05) {
        setError(`Total persentase harus 100% (saat ini ${pctTotal.toFixed(1)}%).`);
        return;
      }
      splits = members
        .map((m) => ({
          memberId: m.id,
          percentage: Number(pctMap[m.id] || 0) || 0,
        }))
        .filter((e) => e.percentage > 0);
    } else {
      if (exactTotal !== numericAmount) {
        const diff = numericAmount - exactTotal;
        setError(
          diff > 0
            ? `Pembagian masih kurang ${formatRupiah(diff)} dari total tagihan.`
            : `Pembagian kelebihan ${formatRupiah(Math.abs(diff))} dari total tagihan.`,
        );
        return;
      }
      splits = members
        .map((m) => {
          const cleaned = (exactMap[m.id] ?? '').replace(/[^\d]/g, '');
          return { memberId: m.id, shareAmount: cleaned ? Number(cleaned) : 0 };
        })
        .filter((s) => s.shareAmount > 0);
    }

    setSubmitting(true);
    try {
      await onSave({
        paidByMemberId,
        title: title.trim(),
        category,
        amount: numericAmount,
        splitMethod,
        expenseDate,
        notes: notes.trim() || null,
        splits,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.');
    } finally {
      setSubmitting(false);
    }
  }

  const exactDiff = numericAmount - exactTotal;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div className="w-full sm:max-w-xl max-h-[94vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="sm:hidden pt-3">
          <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto" />
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 id="expense-modal-title" className="text-lg font-bold text-slate-900">
            {initialExpense ? 'Ubah Pengeluaran' : 'Catat Pengeluaran'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="exp-title" className="block text-sm font-medium text-slate-700 mb-1.5">
                Keperluan
              </label>
              <input
                id="exp-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Makan siang nasi padang, Token listrik"
                required
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="exp-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                Total tagihan (Rp)
              </label>
              <input
                id="exp-amount"
                type="text"
                inputMode="numeric"
                value={amountInput ? Number(amountInput.replace(/[^\d]/g, '') || 0).toLocaleString('id-ID') : ''}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="150.000"
                required
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                Tanggal
              </label>
              <input
                id="exp-date"
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            <div>
              <label htmlFor="exp-payer" className="block text-sm font-medium text-slate-700 mb-1.5">
                Dibayar oleh
              </label>
              <select
                id="exp-payer"
                value={paidByMemberId}
                onChange={(e) => setPaidByMemberId(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-category" className="block text-sm font-medium text-slate-700 mb-1.5">
                Kategori
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-slate-700">Metode pembagian</span>
              {splitMethod === 'percentage' && (
                <button
                  type="button"
                  onClick={distributeEvenlyPct}
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  Ratakan persentase
                </button>
              )}
              {splitMethod === 'exact' && (
                <button
                  type="button"
                  onClick={distributeEvenlyExact}
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  Ratakan nominal
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl mb-3">
              {[
                { key: 'equal' as SplitMethod, label: 'Bagi Rata' },
                { key: 'percentage' as SplitMethod, label: 'Persentase' },
                { key: 'exact' as SplitMethod, label: 'Nominal' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSplitMethod(tab.key)}
                  className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    splitMethod === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {members.map((m) => {
                if (splitMethod === 'equal') {
                  const checked = selectedIds.includes(m.id);
                  const preview = equalPreview.get(m.id) ?? 0;
                  return (
                    <label
                      key={m.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-slate-50 transition-colors"
                    >
                      <span className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMember(m.id)}
                          className="w-4 h-4 accent-teal-600 rounded"
                        />
                        <span className="text-sm font-medium text-slate-900">{m.name}</span>
                      </span>
                      <span className="text-sm font-mono tabular-nums text-slate-600">
                        {checked && numericAmount > 0 ? formatRupiah(preview) : '—'}
                      </span>
                    </label>
                  );
                }

                if (splitMethod === 'percentage') {
                  const preview = pctPreview.get(m.id);
                  return (
                    <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{m.name}</p>
                        {preview !== undefined && (
                          <p className="text-xs font-mono tabular-nums text-slate-500">
                            {formatRupiah(preview)}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          value={pctMap[m.id] ?? '0'}
                          onChange={(e) =>
                            setPctMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          aria-label={`Persentase ${m.name}`}
                          className="w-20 min-h-[40px] px-2.5 text-right rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                        />
                        <span className="text-sm text-slate-500 w-4">%</span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-sm font-medium text-slate-900 truncate">{m.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs text-slate-500">Rp</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={
                          exactMap[m.id]
                            ? Number(exactMap[m.id].replace(/[^\d]/g, '') || 0).toLocaleString('id-ID')
                            : ''
                        }
                        onChange={(e) =>
                          setExactMap((prev) => ({
                            ...prev,
                            [m.id]: e.target.value.replace(/[^\d]/g, ''),
                          }))
                        }
                        placeholder="0"
                        aria-label={`Nominal ${m.name}`}
                        className="w-28 min-h-[40px] px-2.5 text-right rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  </div>
                );
              })}

              {splitMethod === 'percentage' && (
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 text-xs">
                  <span className="text-slate-600">Total persentase</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      Math.abs(pctTotal - 100) <= 0.05 ? 'text-teal-700' : 'text-rose-700'
                    }`}
                  >
                    {pctTotal.toFixed(1)}% / 100%
                  </span>
                </div>
              )}

              {splitMethod === 'exact' && (
                <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 text-xs">
                  <span className="text-slate-600">Selisih nominal</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      exactDiff === 0 && numericAmount > 0 ? 'text-teal-700' : 'text-rose-700'
                    }`}
                  >
                    {exactDiff === 0
                      ? 'Pas (Rp 0)'
                      : exactDiff > 0
                        ? `Kurang ${formatRupiah(exactDiff)}`
                        : `Lebih ${formatRupiah(Math.abs(exactDiff))}`}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="exp-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
              Catatan (opsional)
            </label>
            <input
              id="exp-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Misalnya: Sudah termasuk pajak dan ongkir"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          {error && (
            <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : initialExpense ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
