import { useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp } from 'lucide-react';
import type { DebtSummary, TransferEdge } from '../shared/types.ts';
import { formatRupiah } from '../shared/debtSimplifier.ts';
import { AvatarCircle } from './ui/AvatarCircle.tsx';

interface DebtGraphComparisonProps {
  summary: DebtSummary;
  canSettle: boolean;
  onSettle?: (edge: TransferEdge) => Promise<void>;
}

export function DebtGraphComparison({
  summary,
  canSettle,
  onSettle,
}: DebtGraphComparisonProps) {
  const [showSteps, setShowSteps] = useState(false);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);

  async function handleSettle(edge: TransferEdge) {
    if (!onSettle) return;
    const key = `${edge.fromMemberId}-${edge.toMemberId}`;
    setSettlingKey(key);
    try {
      await onSettle(edge);
    } finally {
      setSettlingKey(null);
    }
  }

  if (summary.isAllSettled) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center">
        <div className="w-11 h-11 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-3">
          <Check className="w-5 h-5" />
        </div>
        <h3 className="text-base font-bold text-slate-900">Semua Tagihan Sudah Lunas</h3>
        <p className="mt-1 text-sm text-slate-500">
          Tidak ada saldo utang yang tersisa antar anggota di grup ini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">Rekomendasi Transfer</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {summary.savedTransferCount > 0
                ? `Disederhanakan dari ${summary.rawTransferCount} transaksi menjadi ${summary.simplifiedTransferCount} transaksi · hemat ${summary.savedTransferCount} transfer`
                : `${summary.simplifiedTransferCount} transaksi optimal untuk melunasi semua saldo`}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-teal-700 font-semibold">
            {summary.simplifiedTransferCount} transfer
          </span>
        </div>

        <ul className="divide-y divide-slate-100">
          {summary.simplifiedTransfers.map((edge) => {
            const key = `${edge.fromMemberId}-${edge.toMemberId}`;
            const isSettling = settlingKey === key;
            return (
              <li
                key={key}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarCircle name={edge.fromName} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 flex-wrap">
                      <span className="truncate">{edge.fromName}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{edge.toName}</span>
                    </div>
                    {edge.toPaymentNote ? (
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        Tujuan: {edge.toPaymentNote}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 mt-0.5">
                        Belum ada catatan rekening {edge.toName}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0 shrink-0">
                  <span className="text-base font-mono font-bold tabular-nums text-slate-900">
                    {formatRupiah(edge.amount)}
                  </span>
                  {canSettle && onSettle && (
                    <button
                      type="button"
                      onClick={() => handleSettle(edge)}
                      disabled={isSettling}
                      className="min-h-[40px] px-3.5 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {isSettling ? 'Menyimpan...' : 'Tandai Lunas'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Perbandingan Sebelum vs Sesudah */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="pb-4 sm:pb-0 sm:pr-4 border-b sm:border-b-0 sm:border-r border-slate-100">
            <div className="flex items-baseline justify-between mb-2">
              <h4 className="text-sm font-semibold text-slate-700">Sebelum penyederhanaan</h4>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {summary.rawTransferCount} transaksi
              </span>
            </div>
            {summary.rawTransfers.length === 0 ? (
              <p className="text-xs text-slate-400">Tidak ada utang antar pasangan.</p>
            ) : (
              <ul className="space-y-1.5">
                {summary.rawTransfers.map((tr, idx) => (
                  <li
                    key={`${tr.fromMemberId}-${tr.toMemberId}-${idx}`}
                    className="flex items-center justify-between text-xs text-slate-600"
                  >
                    <span>
                      {tr.fromName} → {tr.toName}
                    </span>
                    <span className="font-mono tabular-nums">{formatRupiah(tr.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h4 className="text-sm font-semibold text-teal-800">Sesudah penyederhanaan</h4>
              <span className="text-xs font-mono tabular-nums text-teal-700 font-medium">
                {summary.simplifiedTransferCount} transaksi
              </span>
            </div>
            <ul className="space-y-1.5">
              {summary.simplifiedTransfers.map((tr, idx) => (
                <li
                  key={`opt-${tr.fromMemberId}-${tr.toMemberId}-${idx}`}
                  className="flex items-center justify-between text-xs text-slate-800 font-medium"
                >
                  <span>
                    {tr.fromName} → {tr.toName}
                  </span>
                  <span className="font-mono tabular-nums">{formatRupiah(tr.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowSteps((prev) => !prev)}
            className="w-full min-h-[40px] flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
          >
            <span>Lihat langkah algoritma penyederhanaan ({summary.steps.length} langkah)</span>
            {showSteps ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showSteps && (
            <ol className="mt-3 space-y-2.5 text-xs text-slate-600">
              {summary.steps.map((step) => (
                <li key={step.stepNumber} className="flex gap-3">
                  <span className="font-mono tabular-nums text-slate-400 shrink-0">
                    {String(step.stepNumber).padStart(2, '0')}.
                  </span>
                  <div>
                    <p className="font-medium text-slate-800">{step.description}</p>
                    <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                      Sisa {step.fromName}: {formatRupiah(step.remainingFrom)} · Sisa {step.toName}:{' '}
                      {formatRupiah(step.remainingTo)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
