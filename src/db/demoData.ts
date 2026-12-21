import { computeDebtSummary } from '../shared/debtSimplifier.ts';
import type { ExpenseItem, GroupCategory, GroupDetail, GroupMember } from '../shared/types.ts';

interface DemoSeed {
  id: number;
  name: string;
  description: string;
  category: GroupCategory;
  inviteCode: string;
  members: Array<{
    id: number;
    name: string;
    role: 'owner' | 'member';
    paymentNote: string;
  }>;
  expenses: Array<{
    id: number;
    paidByMemberId: number;
    title: string;
    category: string;
    amount: number;
    splitMethod: 'equal' | 'percentage' | 'exact';
    expenseDate: string;
    notes: string | null;
    splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }>;
  }>;
}

const DEMO_SEEDS: DemoSeed[] = [
  {
    id: -101,
    name: 'Kos Melati Lantai 2',
    description: 'Patungan listrik, WiFi, galon, dan kebutuhan bulanan kamar lantai 2.',
    category: 'kos',
    inviteCode: 'demo-kos',
    members: [
      { id: -1, name: 'Budi', role: 'owner', paymentNote: 'BCA 8420193847 a/n Budi Santoso' },
      { id: -2, name: 'Sari', role: 'member', paymentNote: 'GoPay 0812-3456-7890' },
      { id: -3, name: 'Dimas', role: 'member', paymentNote: 'Mandiri 132009182736' },
      { id: -4, name: 'Rina', role: 'member', paymentNote: 'OVO 0857-9988-7766' },
    ],
    expenses: [
      {
        id: -1001,
        paidByMemberId: -1,
        title: 'Token Listrik PLN',
        category: 'Utilitas',
        amount: 200000,
        splitMethod: 'equal',
        expenseDate: '2026-12-03',
        notes: 'Untuk 1 bulan lantai 2',
        splits: [
          { memberId: -1, shareAmount: 50000, percentage: 25 },
          { memberId: -2, shareAmount: 50000, percentage: 25 },
          { memberId: -3, shareAmount: 50000, percentage: 25 },
          { memberId: -4, shareAmount: 50000, percentage: 25 },
        ],
      },
      {
        id: -1002,
        paidByMemberId: -2,
        title: 'WiFi IndiHome Desember',
        category: 'Utilitas',
        amount: 320000,
        splitMethod: 'percentage',
        expenseDate: '2026-12-05',
        notes: 'Dimas pakai paket kerja remote (40%), sisanya 20%',
        splits: [
          { memberId: -1, shareAmount: 64000, percentage: 20 },
          { memberId: -2, shareAmount: 64000, percentage: 20 },
          { memberId: -3, shareAmount: 128000, percentage: 40 },
          { memberId: -4, shareAmount: 64000, percentage: 20 },
        ],
      },
      {
        id: -1003,
        paidByMemberId: -3,
        title: 'Galon Aqua & Gas Elpiji',
        category: 'Kebutuhan Dapur',
        amount: 150000,
        splitMethod: 'exact',
        expenseDate: '2026-12-09',
        notes: 'Gas 3 tabung + isi ulang 5 galon',
        splits: [
          { memberId: -1, shareAmount: 60000, percentage: null },
          { memberId: -2, shareAmount: 20000, percentage: null },
          { memberId: -3, shareAmount: 35000, percentage: null },
          { memberId: -4, shareAmount: 35000, percentage: null },
        ],
      },
      {
        id: -1004,
        paidByMemberId: -4,
        title: 'Iuran Kebersihan & Keamanan',
        category: 'Iuran',
        amount: 120000,
        splitMethod: 'equal',
        expenseDate: '2026-12-12',
        notes: 'Disetor ke pak RT',
        splits: [
          { memberId: -1, shareAmount: 30000, percentage: 25 },
          { memberId: -2, shareAmount: 30000, percentage: 25 },
          { memberId: -3, shareAmount: 30000, percentage: 25 },
          { memberId: -4, shareAmount: 30000, percentage: 25 },
        ],
      },
      {
        id: -1005,
        paidByMemberId: -1,
        title: 'Sabun Cuci & Kantong Sampah',
        category: 'Kebutuhan Dapur',
        amount: 90000,
        splitMethod: 'equal',
        expenseDate: '2026-12-15',
        notes: 'Belanja di minimarket depan gang',
        splits: [
          { memberId: -1, shareAmount: 30000, percentage: 33.33 },
          { memberId: -2, shareAmount: 30000, percentage: 33.33 },
          { memberId: -4, shareAmount: 30000, percentage: 33.34 },
        ],
      },
    ],
  },
  {
    id: -102,
    name: 'Bukber & Makan Tim Produk',
    description: 'Catatan makan siang bareng, kopi sore, dan patungan kue ulang tahun.',
    category: 'makan',
    inviteCode: 'demo-makan',
    members: [
      { id: -11, name: 'Nadia', role: 'owner', paymentNote: 'BCA 5270123456 a/n Nadia Putri' },
      { id: -12, name: 'Fajar', role: 'member', paymentNote: 'SeaBank 901234567890' },
      { id: -13, name: 'Tika', role: 'member', paymentNote: 'DANA 0813-2233-4455' },
    ],
    expenses: [
      {
        id: -2001,
        paidByMemberId: -11,
        title: 'Ramen & Minum',
        category: 'Makan Malam',
        amount: 270000,
        splitMethod: 'exact',
        expenseDate: '2026-12-11',
        notes: 'Sudah termasuk pajak 10%',
        splits: [
          { memberId: -11, shareAmount: 85000, percentage: null },
          { memberId: -12, shareAmount: 105000, percentage: null },
          { memberId: -13, shareAmount: 80000, percentage: null },
        ],
      },
      {
        id: -2002,
        paidByMemberId: -12,
        title: 'Kopi Susu Gula Aren',
        category: 'Minuman',
        amount: 96000,
        splitMethod: 'equal',
        expenseDate: '2026-12-14',
        notes: '3 cup ukuran regular',
        splits: [
          { memberId: -11, shareAmount: 32000, percentage: 33.33 },
          { memberId: -12, shareAmount: 32000, percentage: 33.33 },
          { memberId: -13, shareAmount: 32000, percentage: 33.34 },
        ],
      },
      {
        id: -2003,
        paidByMemberId: -13,
        title: 'Martabak Manis Spesial',
        category: 'Camilan',
        amount: 120000,
        splitMethod: 'equal',
        expenseDate: '2026-12-16',
        notes: 'Cokelat keju kacang',
        splits: [
          { memberId: -11, shareAmount: 40000, percentage: 33.33 },
          { memberId: -12, shareAmount: 40000, percentage: 33.33 },
          { memberId: -13, shareAmount: 40000, percentage: 33.34 },
        ],
      },
    ],
  },
  {
    id: -103,
    name: 'Roadtrip Bandung Akhir Pekan',
    description: 'Bensin, tol, penginapan, dan kuliner selama 2 hari di Lembang.',
    category: 'liburan',
    inviteCode: 'demo-trip',
    members: [
      { id: -21, name: 'Arif', role: 'owner', paymentNote: 'BNI 0821345678 a/n Arif Hakim' },
      { id: -22, name: 'Laras', role: 'member', paymentNote: 'BCA 1298765432 a/n Larasati' },
      { id: -23, name: 'Yoga', role: 'member', paymentNote: 'GoPay 0811-5566-7788' },
      { id: -24, name: 'Maya', role: 'member', paymentNote: 'Mandiri 114009876543' },
    ],
    expenses: [
      {
        id: -3001,
        paidByMemberId: -21,
        title: 'Sewa Villa 1 Malam',
        category: 'Penginapan',
        amount: 1200000,
        splitMethod: 'equal',
        expenseDate: '2026-12-06',
        notes: 'Villa dekat Farmhouse Lembang',
        splits: [
          { memberId: -21, shareAmount: 300000, percentage: 25 },
          { memberId: -22, shareAmount: 300000, percentage: 25 },
          { memberId: -23, shareAmount: 300000, percentage: 25 },
          { memberId: -24, shareAmount: 300000, percentage: 25 },
        ],
      },
      {
        id: -3002,
        paidByMemberId: -22,
        title: 'Bensin & E-Toll PP',
        category: 'Transportasi',
        amount: 480000,
        splitMethod: 'equal',
        expenseDate: '2026-12-06',
        notes: 'Berangkat & pulang Jakarta-Bandung',
        splits: [
          { memberId: -21, shareAmount: 120000, percentage: 25 },
          { memberId: -22, shareAmount: 120000, percentage: 25 },
          { memberId: -23, shareAmount: 120000, percentage: 25 },
          { memberId: -24, shareAmount: 120000, percentage: 25 },
        ],
      },
      {
        id: -3003,
        paidByMemberId: -23,
        title: 'BBQ & Jagung Bakar',
        category: 'Makan Malam',
        amount: 360000,
        splitMethod: 'equal',
        expenseDate: '2026-12-07',
        notes: 'Bahan beli di pasar Lembang',
        splits: [
          { memberId: -21, shareAmount: 90000, percentage: 25 },
          { memberId: -22, shareAmount: 90000, percentage: 25 },
          { memberId: -23, shareAmount: 90000, percentage: 25 },
          { memberId: -24, shareAmount: 90000, percentage: 25 },
        ],
      },
      {
        id: -3004,
        paidByMemberId: -24,
        title: 'Oleh-oleh Kartika Sari',
        category: 'Belanja',
        amount: 200000,
        splitMethod: 'percentage',
        expenseDate: '2026-12-07',
        notes: 'Porsi berbeda sesuai titipan masing-masing',
        splits: [
          { memberId: -21, shareAmount: 40000, percentage: 20 },
          { memberId: -22, shareAmount: 60000, percentage: 30 },
          { memberId: -23, shareAmount: 40000, percentage: 20 },
          { memberId: -24, shareAmount: 60000, percentage: 30 },
        ],
      },
    ],
  },
];

export function listDemoGroups() {
  return DEMO_SEEDS.map((seed) => {
    const detail = buildDemoDetail(seed);
    return {
      inviteCode: seed.inviteCode,
      name: seed.name,
      description: seed.description,
      category: seed.category,
      memberCount: seed.members.length,
      expenseCount: seed.expenses.length,
      totalExpense: detail.summary.totalExpense,
      rawTransferCount: detail.summary.rawTransferCount,
      simplifiedTransferCount: detail.summary.simplifiedTransferCount,
      savedTransferCount: detail.summary.savedTransferCount,
    };
  });
}

function buildDemoDetail(seed: DemoSeed): GroupDetail {
  const memberById = new Map<number, string>();
  const members: GroupMember[] = seed.members.map((m) => {
    memberById.set(m.id, m.name);
    return {
      id: m.id,
      groupId: seed.id,
      userId: null,
      name: m.name,
      role: m.role,
      paymentNote: m.paymentNote,
      isCurrentUser: false,
    };
  });

  const expenses: ExpenseItem[] = seed.expenses.map((e, idx) => ({
    id: e.id,
    groupId: seed.id,
    paidByMemberId: e.paidByMemberId,
    paidByName: memberById.get(e.paidByMemberId) ?? 'Anggota',
    title: e.title,
    category: e.category,
    amount: e.amount,
    splitMethod: e.splitMethod,
    expenseDate: e.expenseDate,
    notes: e.notes,
    isSettlement: false,
    createdAt: `2026-12-${String(10 + idx).padStart(2, '0')}T10:00:00.000Z`,
    splits: e.splits.map((s, sIdx) => ({
      id: e.id * 10 - sIdx,
      expenseId: e.id,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage,
    })),
  }));

  return {
    id: seed.id,
    name: seed.name,
    description: seed.description,
    category: seed.category,
    currency: 'IDR',
    inviteCode: seed.inviteCode,
    isOwner: false,
    canEdit: false,
    isMember: false,
    members,
    expenses,
    summary: computeDebtSummary(members, expenses),
  };
}

export function getDemoGroupByInviteCode(inviteCode: string): GroupDetail | null {
  const seed = DEMO_SEEDS.find((item) => item.inviteCode === inviteCode);
  return seed ? buildDemoDetail(seed) : null;
}
