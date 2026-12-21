export type GroupCategory = 'makan' | 'kos' | 'iuran' | 'liburan' | 'lainnya';
export type SplitMethod = 'equal' | 'percentage' | 'exact';
export type MemberRole = 'owner' | 'member';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string | null;
  bankName: string | null;
  accountNumber: string | null;
}

export interface GroupMember {
  id: number;
  groupId: number;
  userId: number | null;
  name: string;
  role: MemberRole;
  paymentNote: string | null;
  isCurrentUser?: boolean;
}

export interface ExpenseSplit {
  id: number;
  expenseId: number;
  memberId: number;
  shareAmount: number;
  percentage: number | null;
}

export interface ExpenseItem {
  id: number;
  groupId: number;
  paidByMemberId: number;
  paidByName: string;
  title: string;
  category: string;
  amount: number;
  splitMethod: SplitMethod;
  expenseDate: string;
  notes: string | null;
  isSettlement: boolean;
  createdAt: string;
  splits: ExpenseSplit[];
}

export interface MemberBalance {
  memberId: number;
  name: string;
  totalPaid: number;
  totalOwed: number;
  netBalance: number; // >0 menerima (piutang), <0 harus bayar (utang), 0 lunas
}

export interface TransferEdge {
  fromMemberId: number;
  fromName: string;
  toMemberId: number;
  toName: string;
  amount: number;
  toPaymentNote?: string | null;
}

export interface SimplificationStep {
  stepNumber: number;
  description: string;
  fromName: string;
  toName: string;
  amount: number;
  remainingFrom: number;
  remainingTo: number;
}

export interface DebtSummary {
  totalExpense: number;
  totalSettlements: number;
  balances: MemberBalance[];
  rawTransfers: TransferEdge[];
  simplifiedTransfers: TransferEdge[];
  rawTransferCount: number;
  simplifiedTransferCount: number;
  savedTransferCount: number;
  steps: SimplificationStep[];
  isAllSettled: boolean;
  hasCircularSavings: boolean;
}

export interface GroupSummaryCard {
  id: number;
  name: string;
  description: string | null;
  category: GroupCategory;
  currency: string;
  inviteCode: string;
  memberCount: number;
  expenseCount: number;
  totalExpense: number;
  myNetBalance: number;
  isOwner: boolean;
  updatedAt: string;
}

export interface GroupDetail {
  id: number;
  name: string;
  description: string | null;
  category: GroupCategory;
  currency: string;
  inviteCode: string;
  isOwner: boolean;
  canEdit: boolean;
  isMember: boolean;
  members: GroupMember[];
  expenses: ExpenseItem[];
  summary: DebtSummary;
}

export interface ReceiptItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ScannedReceipt {
  merchantName: string;
  receiptDate: string | null;
  items: ReceiptItem[];
  subtotal: number;
  tax: number;
  serviceCharge: number;
  discount: number;
  total: number;
  imagePreviewUrl?: string | null;
}
