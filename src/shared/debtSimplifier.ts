import type {
  DebtSummary,
  ExpenseItem,
  GroupMember,
  MemberBalance,
  SimplificationStep,
  TransferEdge,
} from './types.ts';

export function formatRupiah(amount: number): string {
  const abs = Math.round(Math.abs(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatDateId(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Pembagian rata dengan distribusi sisa integer Rupiah secara deterministik
 * sehingga SUM(shareAmount) === amount selalu terpenuhi.
 */
export function calculateEqualShares(
  totalAmount: number,
  memberIds: number[],
): Array<{ memberId: number; shareAmount: number; percentage: number }> {
  const count = memberIds.length;
  if (count === 0) return [];
  const base = Math.floor(totalAmount / count);
  const remainder = totalAmount - base * count;
  const pct = Number((100 / count).toFixed(2));

  return memberIds.map((memberId, index) => ({
    memberId,
    shareAmount: base + (index < remainder ? 1 : 0),
    percentage: pct,
  }));
}

/**
 * Pembagian persentase dengan metode Largest Remainder (Hamilton)
 * agar tidak ada selisih pembulatan 1 Rupiah.
 */
export function calculatePercentageShares(
  totalAmount: number,
  entries: Array<{ memberId: number; percentage: number }>,
): Array<{ memberId: number; shareAmount: number; percentage: number }> {
  if (entries.length === 0) return [];
  const totalPct = entries.reduce((sum, e) => sum + e.percentage, 0);
  if (totalPct <= 0) return [];

  const exactValues = entries.map((entry, idx) => {
    const raw = (totalAmount * entry.percentage) / 100;
    const floored = Math.floor(raw);
    return {
      idx,
      memberId: entry.memberId,
      percentage: entry.percentage,
      floored,
      fraction: raw - floored,
    };
  });

  const flooredSum = exactValues.reduce((sum, e) => sum + e.floored, 0);
  let remaining = totalAmount - flooredSum;

  const sortedByFraction = [...exactValues].sort((a, b) => {
    if (b.fraction !== a.fraction) return b.fraction - a.fraction;
    return a.idx - b.idx;
  });

  for (let i = 0; i < sortedByFraction.length && remaining > 0; i++) {
    sortedByFraction[i].floored += 1;
    remaining -= 1;
  }

  return exactValues.map((e) => ({
    memberId: e.memberId,
    shareAmount: e.floored,
    percentage: e.percentage,
  }));
}

type SimplifiableMember = Pick<GroupMember, 'id' | 'name' | 'paymentNote'>;
type SimplifiableExpense = Pick<ExpenseItem, 'paidByMemberId' | 'amount' | 'isSettlement'> & {
  splits: Array<{ memberId: number; shareAmount: number }>;
};

/**
 * Algoritma inti penyederhanaan utang (Minimum Cash Flow Greedy Matching):
 * 1. Hitung total dibayar, total porsi, dan saldo bersih tiap anggota.
 * 2. Bangun daftar transfer mentah (sebelum penyederhanaan) per pasangan.
 * 3. Cocokkan kreditur terbesar dengan debitur terbesar berulang kali
 *    untuk meminimalkan jumlah transaksi transfer yang diperlukan.
 */
export function computeDebtSummary(
  members: SimplifiableMember[],
  expenses: SimplifiableExpense[],
): DebtSummary {
  const memberMap = new Map<number, SimplifiableMember>();
  const paidMap = new Map<number, number>();
  const owedMap = new Map<number, number>();

  for (const m of members) {
    memberMap.set(m.id, m);
    paidMap.set(m.id, 0);
    owedMap.set(m.id, 0);
  }

  // Raw directed debts matrix: key = "fromId->toId"
  const rawPairMatrix = new Map<string, number>();

  let totalExpense = 0;
  let totalSettlements = 0;

  for (const exp of expenses) {
    if (exp.isSettlement) {
      totalSettlements += exp.amount;
    } else {
      totalExpense += exp.amount;
    }

    const payerId = exp.paidByMemberId;
    if (paidMap.has(payerId)) {
      paidMap.set(payerId, (paidMap.get(payerId) ?? 0) + exp.amount);
    }

    for (const split of exp.splits) {
      if (owedMap.has(split.memberId)) {
        owedMap.set(split.memberId, (owedMap.get(split.memberId) ?? 0) + split.shareAmount);
      }

      if (split.memberId !== payerId && split.shareAmount > 0) {
        const key = `${split.memberId}->${payerId}`;
        rawPairMatrix.set(key, (rawPairMatrix.get(key) ?? 0) + split.shareAmount);
      }
    }
  }

  // Netting hanya antar pasangan langsung (sebelum penyederhanaan siklus)
  const rawTransfers: TransferEdge[] = [];
  const processedPairs = new Set<string>();

  for (const [key, forwardAmt] of rawPairMatrix.entries()) {
    const [fromStr, toStr] = key.split('->');
    const fromId = Number(fromStr);
    const toId = Number(toStr);
    const pairKey = fromId < toId ? `${fromId}:${toId}` : `${toId}:${fromId}`;
    if (processedPairs.has(pairKey)) continue;
    processedPairs.add(pairKey);

    const reverseAmt = rawPairMatrix.get(`${toId}->${fromId}`) ?? 0;
    const net = forwardAmt - reverseAmt;
    if (net > 0) {
      const fromM = memberMap.get(fromId);
      const toM = memberMap.get(toId);
      if (fromM && toM) {
        rawTransfers.push({
          fromMemberId: fromId,
          fromName: fromM.name,
          toMemberId: toId,
          toName: toM.name,
          amount: net,
          toPaymentNote: toM.paymentNote ?? null,
        });
      }
    } else if (net < 0) {
      const fromM = memberMap.get(toId);
      const toM = memberMap.get(fromId);
      if (fromM && toM) {
        rawTransfers.push({
          fromMemberId: toId,
          fromName: fromM.name,
          toMemberId: fromId,
          toName: toM.name,
          amount: Math.abs(net),
          toPaymentNote: toM.paymentNote ?? null,
        });
      }
    }
  }

  rawTransfers.sort((a, b) => b.amount - a.amount);

  // Saldo bersih setiap anggota
  const balances: MemberBalance[] = members.map((m) => {
    const totalPaid = paidMap.get(m.id) ?? 0;
    const totalOwed = owedMap.get(m.id) ?? 0;
    return {
      memberId: m.id,
      name: m.name,
      totalPaid,
      totalOwed,
      netBalance: totalPaid - totalOwed,
    };
  });

  // Pisahkan menjadi kreditur (net > 0) dan debitur (net < 0)
  const creditors = balances
    .filter((b) => b.netBalance > 0)
    .map((b) => ({ memberId: b.memberId, name: b.name, amount: b.netBalance }));

  const debtors = balances
    .filter((b) => b.netBalance < 0)
    .map((b) => ({ memberId: b.memberId, name: b.name, amount: Math.abs(b.netBalance) }));

  const simplifiedTransfers: TransferEdge[] = [];
  const steps: SimplificationStep[] = [];
  let stepNumber = 1;

  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort((a, b) => b.amount - a.amount || a.memberId - b.memberId);
    debtors.sort((a, b) => b.amount - a.amount || a.memberId - b.memberId);

    const topCreditor = creditors[0];
    const topDebtor = debtors[0];
    const settleAmount = Math.min(topCreditor.amount, topDebtor.amount);

    if (settleAmount <= 0) break;

    const toMember = memberMap.get(topCreditor.memberId);
    simplifiedTransfers.push({
      fromMemberId: topDebtor.memberId,
      fromName: topDebtor.name,
      toMemberId: topCreditor.memberId,
      toName: topCreditor.name,
      amount: settleAmount,
      toPaymentNote: toMember?.paymentNote ?? null,
    });

    topCreditor.amount -= settleAmount;
    topDebtor.amount -= settleAmount;

    steps.push({
      stepNumber: stepNumber++,
      description: `${topDebtor.name} transfer ${formatRupiah(settleAmount)} ke ${topCreditor.name}`,
      fromName: topDebtor.name,
      toName: topCreditor.name,
      amount: settleAmount,
      remainingFrom: topDebtor.amount,
      remainingTo: topCreditor.amount,
    });

    if (topCreditor.amount <= 0) creditors.shift();
    if (topDebtor.amount <= 0) debtors.shift();
  }

  const rawTransferCount = rawTransfers.length;
  const simplifiedTransferCount = simplifiedTransfers.length;
  const savedTransferCount = Math.max(0, rawTransferCount - simplifiedTransferCount);

  return {
    totalExpense,
    totalSettlements,
    balances: balances.sort((a, b) => b.netBalance - a.netBalance),
    rawTransfers,
    simplifiedTransfers,
    rawTransferCount,
    simplifiedTransferCount,
    savedTransferCount,
    steps,
    isAllSettled: simplifiedTransferCount === 0,
    hasCircularSavings: savedTransferCount > 0,
  };
}

export function buildWhatsAppShareText(
  groupName: string,
  inviteUrl: string,
  summary: DebtSummary,
): string {
  const lines: string[] = [];
  lines.push(`*Ringkasan Patungan: ${groupName}*`);
  lines.push(`Total pengeluaran: ${formatRupiah(summary.totalExpense)}`);
  lines.push('');

  if (summary.isAllSettled) {
    lines.push('Status: Semua tagihan sudah lunas!');
  } else {
    lines.push(`*Daftar Transfer (${summary.simplifiedTransferCount} transaksi):*`);
    if (summary.savedTransferCount > 0) {
      lines.push(
        `_Disederhanakan dari ${summary.rawTransferCount} transaksi (hemat ${summary.savedTransferCount} transfer)_`,
      );
    }
    lines.push('');
    for (const tr of summary.simplifiedTransfers) {
      const note = tr.toPaymentNote ? ` (${tr.toPaymentNote})` : '';
      lines.push(`• ${tr.fromName} → ${tr.toName}: *${formatRupiah(tr.amount)}*${note}`);
    }
  }

  lines.push('');
  lines.push(`Cek rincian lengkap tanpa daftar:`);
  lines.push(inviteUrl);

  return lines.join('\n');
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
