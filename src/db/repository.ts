import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from './index.ts';
import { getSupabaseAdmin, isSupabaseRestConfigured } from './supabaseClient.ts';
import { DuplicateMemberNameError, mapDbError, RepositoryError } from './errors.ts';
import {
  sbAddMember,
  sbCreateExpense,
  sbCreateGroup,
  sbCreateSettlement,
  sbDeleteExpense,
  sbDeleteGroup,
  sbDeleteMember,
  sbDeleteSettlement,
  sbGetGroupDetailById,
  sbGetGroupDetailByInviteCode,
  sbJoinGroupByInviteCode,
  sbListUserGroups,
  sbUpdateExpense,
  sbUpdateMember,
  sbUpdateUserProfile,
  sbUpsertUser,
} from './supabaseRestAdapter.ts';
import {
  expenses,
  expenseSplits,
  groupMembers,
  settlements,
  splitGroups,
  users,
} from './schema.ts';
import { computeDebtSummary } from '../shared/debtSimplifier.ts';
import type {
  ExpenseItem,
  GroupCategory,
  GroupDetail,
  GroupMember,
  GroupSummaryCard,
  MemberRole,
  SplitMethod,
  UserProfile,
} from '../shared/types.ts';

type DbSplitType = 'equal' | 'exact' | 'percent';

function toDbSplitType(method: SplitMethod): DbSplitType {
  if (method === 'percentage') return 'percent';
  return method;
}

function fromDbSplitType(split: string): SplitMethod {
  if (split === 'percent') return 'percentage';
  if (split === 'exact') return 'exact';
  return 'equal';
}

function generateInviteCode(): string {
  return crypto
    .randomBytes(6)
    .toString('base64url')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8)
    .toLowerCase();
}

function isPgErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ('code' in error && (error as { code?: unknown }).code === code) return true;
  if ('cause' in error) return isPgErrorCode((error as { cause?: unknown }).cause, code);
  return false;
}

export { DuplicateMemberNameError, RepositoryError };

export interface CreateGroupInput {
  name: string;
  description?: string | null;
  category: GroupCategory;
  memberNames: string[];
}

export interface UpsertExpenseInput {
  paidByMemberId: number;
  title: string;
  category: string;
  amount: number;
  splitMethod: SplitMethod;
  expenseDate: string;
  notes?: string | null;
  splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }>;
}

export interface CreateSettlementInput {
  fromMemberId: number;
  toMemberId: number;
  amount: number;
  note?: string | null;
}

// ---------- In-memory preview fallback (used ONLY when DATABASE_URL is unset) ----------
interface MemUser extends UserProfile {
  createdAt: Date;
}
interface MemGroup {
  id: number;
  name: string;
  description: string | null;
  category: GroupCategory;
  inviteCode: string;
  createdBy: number;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
interface MemMember {
  id: number;
  groupId: number;
  userId: number | null;
  displayName: string;
  paymentNote: string | null;
  joinedAt: Date;
  leftAt: Date | null;
}
interface MemExpense {
  id: number;
  groupId: number;
  paidBy: number;
  createdBy: number;
  description: string;
  category: string;
  amount: number;
  split: DbSplitType;
  expenseDate: string;
  notes: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}
interface MemSplit {
  expenseId: number;
  groupId: number;
  memberId: number;
  shareAmount: number;
  percentage: number | null;
}
interface MemSettlement {
  id: number;
  groupId: number;
  fromMember: number;
  toMember: number;
  amount: number;
  note: string | null;
  settledAt: Date;
}

const mem = {
  nextId: 1,
  users: new Map<number, MemUser>(),
  groups: new Map<number, MemGroup>(),
  members: new Map<number, MemMember>(),
  expenses: new Map<number, MemExpense>(),
  splits: [] as MemSplit[],
  settlements: new Map<number, MemSettlement>(),
};

function nextMemId(): number {
  return mem.nextId++;
}

function buildGroupDetailFromRecords(
  groupRow: {
    id: number;
    name: string;
    description: string | null;
    category: string;
    inviteCode: string;
    createdBy: number;
  },
  memberRows: Array<{
    id: number;
    groupId: number;
    userId: number | null;
    displayName: string;
    paymentNote: string | null;
    leftAt: Date | null;
  }>,
  expenseRows: Array<{
    id: number;
    groupId: number;
    paidBy: number;
    description: string;
    category: string;
    amount: number;
    split: string;
    expenseDate: string;
    notes: string | null;
    createdAt: Date;
  }>,
  splitRows: Array<{
    expenseId: number;
    memberId: number;
    shareAmount: number;
    percentage: number | null;
  }>,
  settlementRows: Array<{
    id: number;
    groupId: number;
    fromMember: number;
    toMember: number;
    amount: number;
    note: string | null;
    settledAt: Date;
  }>,
  currentUserId: number | null,
): GroupDetail {
  const memberNameMap = new Map<number, string>();
  const formattedMembers: GroupMember[] = memberRows
    .filter((m) => m.leftAt === null)
    .map((m) => {
      memberNameMap.set(m.id, m.displayName);
      const isCreatorMember = m.userId !== null && Number(m.userId) === Number(groupRow.createdBy);
      return {
        id: Number(m.id),
        groupId: Number(m.groupId),
        userId: m.userId !== null ? Number(m.userId) : null,
        name: m.displayName,
        role: (isCreatorMember ? 'owner' : 'member') as MemberRole,
        paymentNote: m.paymentNote,
        isCurrentUser: currentUserId !== null && Number(m.userId) === Number(currentUserId),
      };
    });

  // Include left members in name lookup for historical expense records
  for (const m of memberRows) {
    if (!memberNameMap.has(Number(m.id))) {
      memberNameMap.set(Number(m.id), m.displayName);
    }
  }

  const splitsByExpense = new Map<number, typeof splitRows>();
  for (const s of splitRows) {
    const key = Number(s.expenseId);
    const arr = splitsByExpense.get(key) ?? [];
    arr.push(s);
    splitsByExpense.set(key, arr);
  }

  const regularExpenses: ExpenseItem[] = expenseRows.map((e) => {
    const expId = Number(e.id);
    const expSplits = splitsByExpense.get(expId) ?? [];
    return {
      id: expId,
      groupId: Number(e.groupId),
      paidByMemberId: Number(e.paidBy),
      paidByName: memberNameMap.get(Number(e.paidBy)) ?? 'Anggota',
      title: e.description,
      category: e.category,
      amount: Number(e.amount),
      splitMethod: fromDbSplitType(e.split),
      expenseDate: String(e.expenseDate).slice(0, 10),
      notes: e.notes,
      isSettlement: false,
      createdAt: e.createdAt.toISOString(),
      splits: expSplits.map((s, idx) => ({
        id: expId * 1000 + idx + 1,
        expenseId: expId,
        memberId: Number(s.memberId),
        shareAmount: Number(s.shareAmount),
        percentage: s.percentage != null ? Number(s.percentage) : null,
      })),
    };
  });

  // Map settlements table rows as negative-id ExpenseItems for unified debt math & UI timeline
  const settlementItems: ExpenseItem[] = settlementRows.map((st) => {
    const stId = Number(st.id);
    const fromId = Number(st.fromMember);
    const toId = Number(st.toMember);
    const fromName = memberNameMap.get(fromId) ?? 'Anggota';
    const toName = memberNameMap.get(toId) ?? 'Anggota';
    const amt = Number(st.amount);
    return {
      id: -stId,
      groupId: Number(st.groupId),
      paidByMemberId: fromId,
      paidByName: fromName,
      title: `Pelunasan ${fromName} → ${toName}`,
      category: 'Pelunasan',
      amount: amt,
      splitMethod: 'exact',
      expenseDate: st.settledAt.toISOString().slice(0, 10),
      notes: st.note,
      isSettlement: true,
      createdAt: st.settledAt.toISOString(),
      splits: [
        {
          id: -stId * 1000 - 1,
          expenseId: -stId,
          memberId: toId,
          shareAmount: amt,
          percentage: null,
        },
      ],
    };
  });

  const combined = [...regularExpenses, ...settlementItems].sort(
    (a, b) =>
      b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt),
  );

  const isOwner = currentUserId !== null && Number(groupRow.createdBy) === Number(currentUserId);
  const isMember =
    currentUserId !== null &&
    (isOwner || formattedMembers.some((m) => m.userId === Number(currentUserId)));

  return {
    id: Number(groupRow.id),
    name: groupRow.name,
    description: groupRow.description,
    category: groupRow.category as GroupCategory,
    currency: 'IDR',
    inviteCode: groupRow.inviteCode,
    isOwner,
    canEdit: isMember,
    isMember,
    members: formattedMembers,
    expenses: combined,
    summary: computeDebtSummary(formattedMembers, combined),
  };
}

export async function upsertUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null,
): Promise<UserProfile> {
  const safeName = (displayName || email.split('@')[0] || 'Pengguna').trim().slice(0, 80);
  const safeEmail = email.trim().toLowerCase();
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpsertUser(sb, uid, email, displayName, photoUrl);
  }

  if (db) {
    try {
      const existingByUid = await db.select().from(users).where(eq(users.googleId, uid)).limit(1);
      if (existingByUid.length > 0) {
        const [updated] = await db
          .update(users)
          .set({
            email: safeEmail,
            photoUrl: photoUrl ?? existingByUid[0].photoUrl,
          })
          .where(eq(users.id, existingByUid[0].id))
          .returning();
        return {
          id: Number(updated.id),
          uid: updated.googleId ?? uid,
          email: updated.email,
          displayName: updated.name,
          photoUrl: updated.photoUrl,
          bankName: updated.bankName,
          accountNumber: updated.accountNumber,
        };
      }

      // Check existing email so users_email_lower_uq never throws on re-linked accounts
      const existingByEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, safeEmail))
        .limit(1);
      if (existingByEmail.length > 0) {
        const [updated] = await db
          .update(users)
          .set({
            googleId: uid,
            photoUrl: photoUrl ?? existingByEmail[0].photoUrl,
          })
          .where(eq(users.id, existingByEmail[0].id))
          .returning();
        return {
          id: Number(updated.id),
          uid: updated.googleId ?? uid,
          email: updated.email,
          displayName: updated.name,
          photoUrl: updated.photoUrl,
          bankName: updated.bankName,
          accountNumber: updated.accountNumber,
        };
      }

      const [inserted] = await db
        .insert(users)
        .values({
          name: safeName,
          email: safeEmail,
          googleId: uid,
          photoUrl: photoUrl ?? null,
        })
        .onConflictDoUpdate({
          target: users.googleId,
          set: { email: safeEmail },
        })
        .returning();

      return {
        id: Number(inserted.id),
        uid: inserted.googleId ?? uid,
        email: inserted.email,
        displayName: inserted.name,
        photoUrl: inserted.photoUrl,
        bankName: inserted.bankName,
        accountNumber: inserted.accountNumber,
      };
    } catch (error) {
      console.error('Supabase user upsert error:', error);
      throw mapDbError(error, 'Gagal menyinkronkan profil pengguna.');
    }
  }

  for (const u of mem.users.values()) {
    if (u.uid === uid) {
      u.email = safeEmail;
      if (photoUrl) u.photoUrl = photoUrl;
      return {
        id: u.id,
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        photoUrl: u.photoUrl,
        bankName: u.bankName,
        accountNumber: u.accountNumber,
      };
    }
  }

  const id = nextMemId();
  const created: MemUser = {
    id,
    uid,
    email: safeEmail,
    displayName: safeName,
    photoUrl: photoUrl ?? null,
    bankName: null,
    accountNumber: null,
    createdAt: new Date(),
  };
  mem.users.set(id, created);
  return {
    id: created.id,
    uid: created.uid,
    email: created.email,
    displayName: created.displayName,
    photoUrl: created.photoUrl,
    bankName: created.bankName,
    accountNumber: created.accountNumber,
  };
}

export async function updateUserProfile(
  userId: number,
  input: { displayName: string; bankName: string | null; accountNumber: string | null },
): Promise<UserProfile> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateUserProfile(sb, userId, input);
  }
  if (db) {
    try {
      const [updated] = await db
        .update(users)
        .set({
          name: input.displayName,
          bankName: input.bankName,
          accountNumber: input.accountNumber,
        })
        .where(eq(users.id, userId))
        .returning();
      if (!updated) throw new Error('Pengguna tidak ditemukan.');
      return {
        id: Number(updated.id),
        uid: updated.googleId ?? '',
        email: updated.email,
        displayName: updated.name,
        photoUrl: updated.photoUrl,
        bankName: updated.bankName,
        accountNumber: updated.accountNumber,
      };
    } catch (error) {
      console.error('Supabase updateUserProfile error:', error);
      throw mapDbError(error, 'Gagal memperbarui profil.');
    }
  }

  const u = mem.users.get(userId);
  if (!u) throw new Error('Pengguna tidak ditemukan.');
  u.displayName = input.displayName;
  u.bankName = input.bankName;
  u.accountNumber = input.accountNumber;
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    photoUrl: u.photoUrl,
    bankName: u.bankName,
    accountNumber: u.accountNumber,
  };
}

export async function listUserGroups(userId: number): Promise<GroupSummaryCard[]> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbListUserGroups(sb, userId);
  }
  if (db) {
    try {
      const memberships = await db
        .select({ groupId: groupMembers.groupId })
        .from(groupMembers)
        .where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)));
      const ownedRows = await db
        .select({ id: splitGroups.id })
        .from(splitGroups)
        .where(and(eq(splitGroups.createdBy, userId), isNull(splitGroups.archivedAt)));

      const groupIdSet = new Set<number>([
        ...memberships.map((m) => Number(m.groupId)),
        ...ownedRows.map((g) => Number(g.id)),
      ]);
      if (groupIdSet.size === 0) return [];
      const ids = Array.from(groupIdSet);

      const groupRows = await db
        .select()
        .from(splitGroups)
        .where(and(inArray(splitGroups.id, ids), isNull(splitGroups.archivedAt)))
        .orderBy(desc(splitGroups.updatedAt));

      const memberRows = await db
        .select()
        .from(groupMembers)
        .where(inArray(groupMembers.groupId, ids));

      const expenseRows = await db
        .select()
        .from(expenses)
        .where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt)));

      const expIds = expenseRows.map((e) => Number(e.id));
      const splitRows = expIds.length
        ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds))
        : [];

      const settlementRows = await db
        .select()
        .from(settlements)
        .where(inArray(settlements.groupId, ids));

      return groupRows.map((g) => {
        const gId = Number(g.id);
        const gMembers = memberRows.filter((m) => Number(m.groupId) === gId);
        const gExpenses = expenseRows.filter((e) => Number(e.groupId) === gId);
        const gExpIdSet = new Set(gExpenses.map((e) => Number(e.id)));
        const gSplits = splitRows.filter((s) => gExpIdSet.has(Number(s.expenseId)));
        const gSettlements = settlementRows.filter((s) => Number(s.groupId) === gId);

        const detail = buildGroupDetailFromRecords(
          g,
          gMembers,
          gExpenses,
          gSplits,
          gSettlements,
          userId,
        );
        const myMember = detail.members.find((m) => m.userId === userId);
        const myBal = myMember
          ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0
          : 0;

        return {
          id: gId,
          name: g.name,
          description: g.description,
          category: g.category as GroupCategory,
          currency: 'IDR',
          inviteCode: g.inviteCode,
          memberCount: detail.members.length,
          expenseCount: gExpenses.length,
          totalExpense: detail.summary.totalExpense,
          myNetBalance: myBal,
          isOwner: Number(g.createdBy) === userId,
          updatedAt: g.updatedAt.toISOString(),
        };
      });
    } catch (error) {
      console.error('Supabase listUserGroups error:', error);
      throw mapDbError(error, 'Gagal memuat daftar grup.');
    }
  }

  const results: GroupSummaryCard[] = [];
  for (const g of mem.groups.values()) {
    if (g.archivedAt !== null) continue;
    const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
    const isRelated =
      g.createdBy === userId || gMembers.some((m) => m.userId === userId && m.leftAt === null);
    if (!isRelated) continue;
    const gExpenses = Array.from(mem.expenses.values()).filter(
      (e) => e.groupId === g.id && e.deletedAt === null,
    );
    const gExpIdSet = new Set(gExpenses.map((e) => e.id));
    const gSplits = mem.splits.filter((s) => gExpIdSet.has(s.expenseId));
    const gSettlements = Array.from(mem.settlements.values()).filter((s) => s.groupId === g.id);
    const detail = buildGroupDetailFromRecords(
      g,
      gMembers,
      gExpenses,
      gSplits,
      gSettlements,
      userId,
    );
    const myMember = detail.members.find((m) => m.userId === userId);
    const myBal = myMember
      ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0
      : 0;

    results.push({
      id: g.id,
      name: g.name,
      description: g.description,
      category: g.category,
      currency: 'IDR',
      inviteCode: g.inviteCode,
      memberCount: detail.members.length,
      expenseCount: gExpenses.length,
      totalExpense: detail.summary.totalExpense,
      myNetBalance: myBal,
      isOwner: g.createdBy === userId,
      updatedAt: g.updatedAt.toISOString(),
    });
  }

  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createGroup(owner: UserProfile, input: CreateGroupInput): Promise<GroupDetail> {
  const inviteCode = generateInviteCode();
  const ownerNote =
    owner.bankName && owner.accountNumber ? `${owner.bankName} ${owner.accountNumber}` : null;

  const seenLower = new Set<string>([owner.displayName.trim().toLowerCase()]);
  const cleanedExtras: string[] = [];
  for (const raw of input.memberNames) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seenLower.has(key)) continue;
    seenLower.add(key);
    cleanedExtras.push(trimmed);
  }

  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbCreateGroup(sb, owner, input);
  }
  if (db) {
    try {
      const createdId = await db.transaction(async (tx) => {
        const [newGroup] = await tx
          .insert(splitGroups)
          .values({
            name: input.name,
            description: input.description ?? null,
            category: input.category,
            inviteCode,
            createdBy: owner.id,
          })
          .returning();

        await tx.insert(groupMembers).values([
          {
            groupId: Number(newGroup.id),
            userId: owner.id,
            displayName: owner.displayName,
            paymentNote: ownerNote,
          },
          ...cleanedExtras.map((displayName) => ({
            groupId: Number(newGroup.id),
            userId: null,
            displayName,
            paymentNote: null,
          })),
        ]);

        return Number(newGroup.id);
      });

      const detail = await getGroupDetailById(createdId, owner.id);
      if (!detail) throw new Error('Grup gagal dimuat setelah dibuat.');
      return detail;
    } catch (error) {
      console.error('Supabase createGroup error:', error);
      throw mapDbError(error, 'Gagal membuat grup baru.');
    }
  }

  const now = new Date();
  const groupId = nextMemId();
  mem.groups.set(groupId, {
    id: groupId,
    name: input.name,
    description: input.description ?? null,
    category: input.category,
    inviteCode,
    createdBy: owner.id,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  const ownerMemberId = nextMemId();
  mem.members.set(ownerMemberId, {
    id: ownerMemberId,
    groupId,
    userId: owner.id,
    displayName: owner.displayName,
    paymentNote: ownerNote,
    joinedAt: now,
    leftAt: null,
  });

  for (const displayName of cleanedExtras) {
    const mid = nextMemId();
    mem.members.set(mid, {
      id: mid,
      groupId,
      userId: null,
      displayName,
      paymentNote: null,
      joinedAt: now,
      leftAt: null,
    });
  }

  const detail = await getGroupDetailById(groupId, owner.id);
  if (!detail) throw new Error('Grup gagal dimuat setelah dibuat.');
  return detail;
}

export async function getGroupDetailById(
  groupId: number,
  currentUserId: number | null,
): Promise<GroupDetail | null> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbGetGroupDetailById(sb, groupId, currentUserId);
  }
  if (db) {
    try {
      const [g] = await db
        .select()
        .from(splitGroups)
        .where(and(eq(splitGroups.id, groupId), isNull(splitGroups.archivedAt)))
        .limit(1);
      if (!g) return null;

      const gMembers = await db
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.groupId, Number(g.id)));
      const gExpenses = await db
        .select()
        .from(expenses)
        .where(and(eq(expenses.groupId, Number(g.id)), isNull(expenses.deletedAt)))
        .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
      const expIds = gExpenses.map((e) => Number(e.id));
      const gSplits = expIds.length
        ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds))
        : [];
      const gSettlements = await db
        .select()
        .from(settlements)
        .where(eq(settlements.groupId, Number(g.id)))
        .orderBy(desc(settlements.settledAt));

      return buildGroupDetailFromRecords(
        g,
        gMembers,
        gExpenses,
        gSplits,
        gSettlements,
        currentUserId,
      );
    } catch (error) {
      console.error('Supabase getGroupDetailById error:', error);
      throw mapDbError(error, 'Gagal memuat detail grup.');
    }
  }

  const g = mem.groups.get(groupId);
  if (!g || g.archivedAt !== null) return null;
  const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
  const gExpenses = Array.from(mem.expenses.values())
    .filter((e) => e.groupId === g.id && e.deletedAt === null)
    .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id);
  const gExpIdSet = new Set(gExpenses.map((e) => e.id));
  const gSplits = mem.splits.filter((s) => gExpIdSet.has(s.expenseId));
  const gSettlements = Array.from(mem.settlements.values())
    .filter((s) => s.groupId === g.id)
    .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime());

  return buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, gSettlements, currentUserId);
}

export async function getGroupDetailByInviteCode(
  inviteCode: string,
  currentUserId: number | null,
): Promise<GroupDetail | null> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbGetGroupDetailByInviteCode(sb, inviteCode, currentUserId);
  }
  if (db) {
    try {
      const [g] = await db
        .select({ id: splitGroups.id })
        .from(splitGroups)
        .where(and(eq(splitGroups.inviteCode, inviteCode), isNull(splitGroups.archivedAt)))
        .limit(1);
      if (!g) return null;
      return await getGroupDetailById(Number(g.id), currentUserId);
    } catch (error) {
      console.error('Supabase getGroupDetailByInviteCode error:', error);
      throw mapDbError(error, 'Gagal memuat grup dari link undangan.');
    }
  }

  for (const g of mem.groups.values()) {
    if (g.inviteCode === inviteCode && g.archivedAt === null) {
      return getGroupDetailById(g.id, currentUserId);
    }
  }
  return null;
}

export async function joinGroupByInviteCode(
  inviteCode: string,
  user: UserProfile,
  claimMemberId?: number,
): Promise<GroupDetail | null> {
  const dbEarly = getDb();
  if (!dbEarly) {
    const sb = getSupabaseAdmin();
    if (sb) return sbJoinGroupByInviteCode(sb, inviteCode, user, claimMemberId);
  }
  const detail = await getGroupDetailByInviteCode(inviteCode, user.id);
  if (!detail) return null;
  if (detail.isMember) return detail;

  const db = getDb();
  const note = user.bankName && user.accountNumber ? `${user.bankName} ${user.accountNumber}` : null;

  if (db) {
    try {
      await db.transaction(async (tx) => {
        if (claimMemberId) {
          const [target] = await tx
            .select()
            .from(groupMembers)
            .where(and(eq(groupMembers.id, claimMemberId), eq(groupMembers.groupId, detail.id)))
            .limit(1);
          if (target && target.userId === null && target.leftAt === null) {
            await tx
              .update(groupMembers)
              .set({ userId: user.id, paymentNote: target.paymentNote ?? note })
              .where(eq(groupMembers.id, Number(target.id)));
            return;
          }
        }
        // Avoid duplicate display name collision against group_members_name_uq
        const lowerExisting = new Set(detail.members.map((m) => m.name.toLowerCase()));
        let uniqueName = user.displayName;
        if (lowerExisting.has(uniqueName.toLowerCase())) {
          uniqueName = `${user.displayName} (${user.email.split('@')[0].slice(0, 6)})`;
        }
        await tx.insert(groupMembers).values({
          groupId: detail.id,
          userId: user.id,
          displayName: uniqueName,
          paymentNote: note,
        });
      });
      return await getGroupDetailById(detail.id, user.id);
    } catch (error) {
      console.error('Supabase joinGroup error:', error);
      throw mapDbError(error, 'Gagal bergabung ke grup.');
    }
  }

  if (claimMemberId) {
    const target = mem.members.get(claimMemberId);
    if (target && target.groupId === detail.id && target.userId === null && target.leftAt === null) {
      target.userId = user.id;
      if (!target.paymentNote && note) target.paymentNote = note;
      return getGroupDetailById(detail.id, user.id);
    }
  }
  const mid = nextMemId();
  mem.members.set(mid, {
    id: mid,
    groupId: detail.id,
    userId: user.id,
    displayName: user.displayName,
    paymentNote: note,
    joinedAt: new Date(),
    leftAt: null,
  });
  return getGroupDetailById(detail.id, user.id);
}

export async function addMemberToGroup(
  groupId: number,
  name: string,
  paymentNote: string | null,
): Promise<GroupMember> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbAddMember(sb, groupId, name, paymentNote, DuplicateMemberNameError);
  }
  if (db) {
    try {
      const [inserted] = await db
        .insert(groupMembers)
        .values({
          groupId,
          userId: null,
          displayName: name,
          paymentNote,
        })
        .returning();
      await db.update(splitGroups).set({ updatedAt: new Date() }).where(eq(splitGroups.id, groupId));
      return {
        id: Number(inserted.id),
        groupId: Number(inserted.groupId),
        userId: inserted.userId !== null ? Number(inserted.userId) : null,
        name: inserted.displayName,
        role: 'member',
        paymentNote: inserted.paymentNote,
      };
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new DuplicateMemberNameError();
      }
      console.error('Supabase addMember error:', error);
      throw mapDbError(error, 'Gagal menambahkan anggota.');
    }
  }

  const dup = Array.from(mem.members.values()).some(
    (m) => m.groupId === groupId && m.displayName.toLowerCase() === name.toLowerCase(),
  );
  if (dup) throw new DuplicateMemberNameError();

  const id = nextMemId();
  const created: MemMember = {
    id,
    groupId,
    userId: null,
    displayName: name,
    paymentNote,
    joinedAt: new Date(),
    leftAt: null,
  };
  mem.members.set(id, created);
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return {
    id: created.id,
    groupId: created.groupId,
    userId: created.userId,
    name: created.displayName,
    role: 'member',
    paymentNote: created.paymentNote,
  };
}

export async function updateMemberInGroup(
  groupId: number,
  memberId: number,
  name: string,
  paymentNote: string | null,
): Promise<GroupMember | null> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateMember(sb, groupId, memberId, name, paymentNote, DuplicateMemberNameError);
  }
  if (db) {
    try {
      const [updated] = await db
        .update(groupMembers)
        .set({ displayName: name, paymentNote })
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
        .returning();
      if (!updated) return null;
      return {
        id: Number(updated.id),
        groupId: Number(updated.groupId),
        userId: updated.userId !== null ? Number(updated.userId) : null,
        name: updated.displayName,
        role: 'member',
        paymentNote: updated.paymentNote,
      };
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new DuplicateMemberNameError();
      }
      console.error('Supabase updateMember error:', error);
      throw mapDbError(error, 'Gagal memperbarui data anggota.');
    }
  }

  const m = mem.members.get(memberId);
  if (!m || m.groupId !== groupId) return null;
  const dup = Array.from(mem.members.values()).some(
    (other) =>
      other.groupId === groupId &&
      other.id !== memberId &&
      other.displayName.toLowerCase() === name.toLowerCase(),
  );
  if (dup) throw new DuplicateMemberNameError();
  m.displayName = name;
  m.paymentNote = paymentNote;
  return {
    id: m.id,
    groupId: m.groupId,
    userId: m.userId,
    name: m.displayName,
    role: 'member',
    paymentNote: m.paymentNote,
  };
}

export async function deleteMemberFromGroup(
  groupId: number,
  memberId: number,
): Promise<'deleted' | 'in_use' | 'not_found' | 'is_owner'> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteMember(sb, groupId, memberId);
  }
  if (db) {
    try {
      const [groupRow] = await db
        .select({ createdBy: splitGroups.createdBy })
        .from(splitGroups)
        .where(eq(splitGroups.id, groupId))
        .limit(1);
      const [member] = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
        .limit(1);
      if (!member) return 'not_found';
      if (groupRow && member.userId !== null && Number(member.userId) === Number(groupRow.createdBy)) {
        return 'is_owner';
      }

      const [paidRef] = await db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.paidBy, memberId))
        .limit(1);
      const [splitRef] = await db
        .select({ memberId: expenseSplits.memberId })
        .from(expenseSplits)
        .where(eq(expenseSplits.memberId, memberId))
        .limit(1);
      const [settleRef] = await db
        .select({ id: settlements.id })
        .from(settlements)
        .where(or(eq(settlements.fromMember, memberId), eq(settlements.toMember, memberId)))
        .limit(1);
      if (paidRef || splitRef || settleRef) return 'in_use';

      await db.delete(groupMembers).where(eq(groupMembers.id, memberId));
      return 'deleted';
    } catch (error) {
      console.error('Supabase deleteMember error:', error);
      throw new Error('Gagal menghapus anggota.', { cause: error });
    }
  }

  const g = mem.groups.get(groupId);
  const member = mem.members.get(memberId);
  if (!member || member.groupId !== groupId) return 'not_found';
  if (g && member.userId === g.createdBy) return 'is_owner';
  const usedAsPayer = Array.from(mem.expenses.values()).some((e) => e.paidBy === memberId);
  const usedInSplit = mem.splits.some((s) => s.memberId === memberId);
  const usedInSettlement = Array.from(mem.settlements.values()).some(
    (s) => s.fromMember === memberId || s.toMember === memberId,
  );
  if (usedAsPayer || usedInSplit || usedInSettlement) return 'in_use';
  mem.members.delete(memberId);
  return 'deleted';
}

export async function createExpenseInGroup(
  groupId: number,
  userId: number,
  input: UpsertExpenseInput,
): Promise<number> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbCreateExpense(sb, groupId, userId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(expenses)
          .values({
            groupId,
            paidBy: input.paidByMemberId,
            createdBy: userId,
            description: input.title,
            category: input.category,
            amount: input.amount,
            split: toDbSplitType(input.splitMethod),
            expenseDate: input.expenseDate,
            notes: input.notes ?? null,
          })
          .returning();

        // Composite FK (expense_id, group_id) + (member_id, group_id);
        // trigger check_split_total() runs DEFERRABLE at COMMIT.
        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId: Number(inserted.id),
            groupId,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage,
          })),
        );

        await tx
          .update(splitGroups)
          .set({ updatedAt: new Date() })
          .where(eq(splitGroups.id, groupId));
        return Number(inserted.id);
      });
    } catch (error) {
      console.error('Supabase createExpense error:', error);
      throw mapDbError(error, 'Gagal menyimpan pengeluaran.');
    }
  }

  const expenseId = nextMemId();
  mem.expenses.set(expenseId, {
    id: expenseId,
    groupId,
    paidBy: input.paidByMemberId,
    createdBy: userId,
    description: input.title,
    category: input.category,
    amount: input.amount,
    split: toDbSplitType(input.splitMethod),
    expenseDate: input.expenseDate,
    notes: input.notes ?? null,
    deletedAt: null,
    createdAt: new Date(),
  });

  for (const s of input.splits) {
    mem.splits.push({
      expenseId,
      groupId,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage,
    });
  }

  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return expenseId;
}

export async function updateExpenseInGroup(
  groupId: number,
  expenseId: number,
  input: UpsertExpenseInput,
): Promise<boolean> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateExpense(sb, groupId, expenseId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(expenses)
          .set({
            paidBy: input.paidByMemberId,
            description: input.title,
            category: input.category,
            amount: input.amount,
            split: toDbSplitType(input.splitMethod),
            expenseDate: input.expenseDate,
            notes: input.notes ?? null,
          })
          .where(
            and(
              eq(expenses.id, expenseId),
              eq(expenses.groupId, groupId),
              isNull(expenses.deletedAt),
            ),
          )
          .returning();
        if (!updated) return false;

        await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, expenseId));
        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId,
            groupId,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage,
          })),
        );
        await tx
          .update(splitGroups)
          .set({ updatedAt: new Date() })
          .where(eq(splitGroups.id, groupId));
        return true;
      });
    } catch (error) {
      console.error('Supabase updateExpense error:', error);
      throw mapDbError(error, 'Gagal memperbarui pengeluaran.');
    }
  }

  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId || exp.deletedAt !== null) return false;
  exp.paidBy = input.paidByMemberId;
  exp.description = input.title;
  exp.category = input.category;
  exp.amount = input.amount;
  exp.split = toDbSplitType(input.splitMethod);
  exp.expenseDate = input.expenseDate;
  exp.notes = input.notes ?? null;

  mem.splits = mem.splits.filter((s) => s.expenseId !== expenseId);
  for (const s of input.splits) {
    mem.splits.push({
      expenseId,
      groupId,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage,
    });
  }
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return true;
}

export async function deleteExpenseFromGroup(groupId: number, expenseId: number): Promise<boolean> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteExpense(sb, groupId, expenseId);
  }
  if (db) {
    try {
      // Soft delete keeps audit trail intact
      const updated = await db
        .update(expenses)
        .set({ deletedAt: new Date() })
        .where(
          and(
            eq(expenses.id, expenseId),
            eq(expenses.groupId, groupId),
            isNull(expenses.deletedAt),
          ),
        )
        .returning();
      if (updated.length === 0) return false;
      await db
        .update(splitGroups)
        .set({ updatedAt: new Date() })
        .where(eq(splitGroups.id, groupId));
      return true;
    } catch (error) {
      console.error('Supabase deleteExpense error:', error);
      throw new Error('Gagal menghapus pengeluaran.', { cause: error });
    }
  }

  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId || exp.deletedAt !== null) return false;
  exp.deletedAt = new Date();
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return true;
}

export async function createSettlementInGroup(
  groupId: number,
  input: CreateSettlementInput,
): Promise<number> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbCreateSettlement(sb, groupId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(settlements)
          .values({
            groupId,
            fromMember: input.fromMemberId,
            toMember: input.toMemberId,
            amount: input.amount,
            note: input.note ?? null,
          })
          .returning();
        await tx
          .update(splitGroups)
          .set({ updatedAt: new Date() })
          .where(eq(splitGroups.id, groupId));
        return Number(inserted.id);
      });
    } catch (error) {
      console.error('Supabase createSettlement error:', error);
      throw mapDbError(error, 'Gagal mencatat pelunasan.');
    }
  }

  const id = nextMemId();
  mem.settlements.set(id, {
    id,
    groupId,
    fromMember: input.fromMemberId,
    toMember: input.toMemberId,
    amount: input.amount,
    note: input.note ?? null,
    settledAt: new Date(),
  });
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return id;
}

export async function deleteSettlementFromGroup(
  groupId: number,
  settlementId: number,
): Promise<boolean> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteSettlement(sb, groupId, settlementId);
  }
  if (db) {
    try {
      const deleted = await db
        .delete(settlements)
        .where(and(eq(settlements.id, settlementId), eq(settlements.groupId, groupId)))
        .returning();
      if (deleted.length === 0) return false;
      await db
        .update(splitGroups)
        .set({ updatedAt: new Date() })
        .where(eq(splitGroups.id, groupId));
      return true;
    } catch (error) {
      console.error('Supabase deleteSettlement error:', error);
      throw new Error('Gagal menghapus pelunasan.', { cause: error });
    }
  }

  const st = mem.settlements.get(settlementId);
  if (!st || st.groupId !== groupId) return false;
  mem.settlements.delete(settlementId);
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return true;
}

export async function deleteGroupById(groupId: number): Promise<boolean> {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteGroup(sb, groupId);
  }
  if (db) {
    try {
      // Soft-archive group so history stays preserved
      const archived = await db
        .update(splitGroups)
        .set({ archivedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(splitGroups.id, groupId), isNull(splitGroups.archivedAt)))
        .returning();
      return archived.length > 0;
    } catch (error) {
      console.error('Supabase deleteGroup error:', error);
      throw new Error('Gagal menghapus grup.', { cause: error });
    }
  }

  const g = mem.groups.get(groupId);
  if (!g || g.archivedAt !== null) return false;
  g.archivedAt = new Date();
  return true;
}

export function getStorageMode(): 'supabase-postgres' | 'supabase-rest' | 'memory-preview' {
  if (isDatabaseConfigured()) return 'supabase-postgres';
  if (isSupabaseRestConfigured()) return 'supabase-rest';
  return 'memory-preview';
}

export { isDatabaseConfigured, isSupabaseRestConfigured };
