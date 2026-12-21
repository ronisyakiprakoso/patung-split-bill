import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from './index.ts';
import { expenses, expenseSplits, groupMembers, groups, users } from './schema.ts';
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

function generateInviteCode(): string {
  return crypto.randomBytes(6).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toLowerCase();
}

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
  isSettlement?: boolean;
  splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }>;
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
  currency: string;
  inviteCode: string;
  ownerId: number;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}
interface MemMember {
  id: number;
  groupId: number;
  userId: number | null;
  name: string;
  role: MemberRole;
  paymentNote: string | null;
  createdAt: Date;
}
interface MemExpense {
  id: number;
  groupId: number;
  paidByMemberId: number;
  title: string;
  category: string;
  amount: number;
  splitMethod: SplitMethod;
  expenseDate: string;
  notes: string | null;
  isSettlement: boolean;
  createdByUserId: number | null;
  createdAt: Date;
}
interface MemSplit {
  id: number;
  expenseId: number;
  memberId: number;
  shareAmount: number;
  percentage: number | null;
}

const mem = {
  nextId: 1,
  users: new Map<number, MemUser>(),
  groups: new Map<number, MemGroup>(),
  members: new Map<number, MemMember>(),
  expenses: new Map<number, MemExpense>(),
  splits: new Map<number, MemSplit>(),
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
    currency: string;
    inviteCode: string;
    ownerId: number;
  },
  memberRows: Array<{
    id: number;
    groupId: number;
    userId: number | null;
    name: string;
    role: string;
    paymentNote: string | null;
  }>,
  expenseRows: Array<{
    id: number;
    groupId: number;
    paidByMemberId: number;
    title: string;
    category: string;
    amount: number;
    splitMethod: string;
    expenseDate: string;
    notes: string | null;
    isSettlement: boolean;
    createdAt: Date;
  }>,
  splitRows: Array<{
    id: number;
    expenseId: number;
    memberId: number;
    shareAmount: number;
    percentage: number | null;
  }>,
  currentUserId: number | null,
): GroupDetail {
  const memberNameMap = new Map<number, string>();
  const formattedMembers: GroupMember[] = memberRows.map((m) => {
    memberNameMap.set(m.id, m.name);
    return {
      id: m.id,
      groupId: m.groupId,
      userId: m.userId,
      name: m.name,
      role: (m.role === 'owner' ? 'owner' : 'member') as MemberRole,
      paymentNote: m.paymentNote,
      isCurrentUser: currentUserId !== null && m.userId === currentUserId,
    };
  });

  const splitsByExpense = new Map<number, typeof splitRows>();
  for (const s of splitRows) {
    const arr = splitsByExpense.get(s.expenseId) ?? [];
    arr.push(s);
    splitsByExpense.set(s.expenseId, arr);
  }

  const formattedExpenses: ExpenseItem[] = expenseRows.map((e) => ({
    id: e.id,
    groupId: e.groupId,
    paidByMemberId: e.paidByMemberId,
    paidByName: memberNameMap.get(e.paidByMemberId) ?? 'Anggota',
    title: e.title,
    category: e.category,
    amount: e.amount,
    splitMethod: e.splitMethod as SplitMethod,
    expenseDate: e.expenseDate,
    notes: e.notes,
    isSettlement: e.isSettlement,
    createdAt: e.createdAt.toISOString(),
    splits: (splitsByExpense.get(e.id) ?? []).map((s) => ({
      id: s.id,
      expenseId: s.expenseId,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage,
    })),
  }));

  const isOwner = currentUserId !== null && groupRow.ownerId === currentUserId;
  const isMember =
    currentUserId !== null &&
    (isOwner || formattedMembers.some((m) => m.userId === currentUserId));

  return {
    id: groupRow.id,
    name: groupRow.name,
    description: groupRow.description,
    category: groupRow.category as GroupCategory,
    currency: groupRow.currency,
    inviteCode: groupRow.inviteCode,
    isOwner,
    canEdit: isMember,
    isMember,
    members: formattedMembers,
    expenses: formattedExpenses,
    summary: computeDebtSummary(formattedMembers, formattedExpenses),
  };
}

export async function upsertUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null,
): Promise<UserProfile> {
  const safeName = (displayName || email.split('@')[0] || 'Pengguna').trim().slice(0, 80);
  const db = getDb();

  if (db) {
    try {
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      if (existing.length > 0) {
        const updated = await db
          .update(users)
          .set({
            email,
            photoUrl: photoUrl ?? existing[0].photoUrl,
          })
          .where(eq(users.uid, uid))
          .returning();
        return updated[0];
      }

      const inserted = await db
        .insert(users)
        .values({
          uid,
          email,
          displayName: safeName,
          photoUrl: photoUrl ?? null,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email },
        })
        .returning();
      return inserted[0];
    } catch (error) {
      console.error('Supabase user upsert error:', error);
      throw new Error('Gagal menyinkronkan profil pengguna.', { cause: error });
    }
  }

  for (const u of mem.users.values()) {
    if (u.uid === uid) {
      u.email = email;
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
    email,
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
  if (db) {
    try {
      const [updated] = await db
        .update(users)
        .set({
          displayName: input.displayName,
          bankName: input.bankName,
          accountNumber: input.accountNumber,
        })
        .where(eq(users.id, userId))
        .returning();
      if (!updated) throw new Error('Pengguna tidak ditemukan.');
      return updated;
    } catch (error) {
      console.error('Supabase updateUserProfile error:', error);
      throw new Error('Gagal memperbarui profil.', { cause: error });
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
  if (db) {
    try {
      const memberships = await db
        .select({ groupId: groupMembers.groupId })
        .from(groupMembers)
        .where(eq(groupMembers.userId, userId));
      const ownedRows = await db
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.ownerId, userId));

      const groupIdSet = new Set<number>([
        ...memberships.map((m) => m.groupId),
        ...ownedRows.map((g) => g.id),
      ]);

      if (groupIdSet.size === 0) return [];
      const ids = Array.from(groupIdSet);

      const groupRows = await db
        .select()
        .from(groups)
        .where(and(inArray(groups.id, ids), eq(groups.isArchived, false)))
        .orderBy(desc(groups.updatedAt));

      const memberRows = await db
        .select()
        .from(groupMembers)
        .where(inArray(groupMembers.groupId, ids));

      const expenseRows = await db
        .select()
        .from(expenses)
        .where(inArray(expenses.groupId, ids));

      const expIds = expenseRows.map((e) => e.id);
      const splitRows = expIds.length
        ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds))
        : [];

      return groupRows.map((g) => {
        const gMembers = memberRows.filter((m) => m.groupId === g.id);
        const gExpenses = expenseRows.filter((e) => e.groupId === g.id);
        const gExpIdSet = new Set(gExpenses.map((e) => e.id));
        const gSplits = splitRows.filter((s) => gExpIdSet.has(s.expenseId));
        const detail = buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, userId);
        const myMember = detail.members.find((m) => m.userId === userId);
        const myBal = myMember
          ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0
          : 0;

        return {
          id: g.id,
          name: g.name,
          description: g.description,
          category: g.category as GroupCategory,
          currency: g.currency,
          inviteCode: g.inviteCode,
          memberCount: detail.members.length,
          expenseCount: detail.expenses.filter((e) => !e.isSettlement).length,
          totalExpense: detail.summary.totalExpense,
          myNetBalance: myBal,
          isOwner: g.ownerId === userId,
          updatedAt: g.updatedAt.toISOString(),
        };
      });
    } catch (error) {
      console.error('Supabase listUserGroups error:', error);
      throw new Error('Gagal memuat daftar grup.', { cause: error });
    }
  }

  const results: GroupSummaryCard[] = [];
  for (const g of mem.groups.values()) {
    if (g.isArchived) continue;
    const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
    const isRelated = g.ownerId === userId || gMembers.some((m) => m.userId === userId);
    if (!isRelated) continue;
    const gExpenses = Array.from(mem.expenses.values()).filter((e) => e.groupId === g.id);
    const gExpIdSet = new Set(gExpenses.map((e) => e.id));
    const gSplits = Array.from(mem.splits.values()).filter((s) => gExpIdSet.has(s.expenseId));
    const detail = buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, userId);
    const myMember = detail.members.find((m) => m.userId === userId);
    const myBal = myMember
      ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0
      : 0;

    results.push({
      id: g.id,
      name: g.name,
      description: g.description,
      category: g.category,
      currency: g.currency,
      inviteCode: g.inviteCode,
      memberCount: detail.members.length,
      expenseCount: detail.expenses.filter((e) => !e.isSettlement).length,
      totalExpense: detail.summary.totalExpense,
      myNetBalance: myBal,
      isOwner: g.ownerId === userId,
      updatedAt: g.updatedAt.toISOString(),
    });
  }

  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createGroup(owner: UserProfile, input: CreateGroupInput): Promise<GroupDetail> {
  const inviteCode = generateInviteCode();
  const ownerNote =
    owner.bankName && owner.accountNumber ? `${owner.bankName} ${owner.accountNumber}` : null;
  const cleanedExtras = Array.from(
    new Set(
      input.memberNames
        .map((n) => n.trim())
        .filter((n) => n.length > 0 && n.toLowerCase() !== owner.displayName.toLowerCase()),
    ),
  );

  const db = getDb();
  if (db) {
    try {
      const createdId = await db.transaction(async (tx) => {
        const [newGroup] = await tx
          .insert(groups)
          .values({
            name: input.name,
            description: input.description ?? null,
            category: input.category,
            currency: 'IDR',
            inviteCode,
            ownerId: owner.id,
          })
          .returning();

        await tx.insert(groupMembers).values([
          {
            groupId: newGroup.id,
            userId: owner.id,
            name: owner.displayName,
            role: 'owner',
            paymentNote: ownerNote,
          },
          ...cleanedExtras.map((memberName) => ({
            groupId: newGroup.id,
            userId: null,
            name: memberName,
            role: 'member' as const,
            paymentNote: null,
          })),
        ]);

        return newGroup.id;
      });

      const detail = await getGroupDetailById(createdId, owner.id);
      if (!detail) throw new Error('Grup gagal dimuat setelah dibuat.');
      return detail;
    } catch (error) {
      console.error('Supabase createGroup error:', error);
      throw new Error('Gagal membuat grup baru.', { cause: error });
    }
  }

  const now = new Date();
  const groupId = nextMemId();
  mem.groups.set(groupId, {
    id: groupId,
    name: input.name,
    description: input.description ?? null,
    category: input.category,
    currency: 'IDR',
    inviteCode,
    ownerId: owner.id,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  });

  const ownerMemberId = nextMemId();
  mem.members.set(ownerMemberId, {
    id: ownerMemberId,
    groupId,
    userId: owner.id,
    name: owner.displayName,
    role: 'owner',
    paymentNote: ownerNote,
    createdAt: now,
  });

  for (const name of cleanedExtras) {
    const mid = nextMemId();
    mem.members.set(mid, {
      id: mid,
      groupId,
      userId: null,
      name,
      role: 'member',
      paymentNote: null,
      createdAt: now,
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
  if (db) {
    try {
      const [g] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
      if (!g) return null;
      const gMembers = await db
        .select()
        .from(groupMembers)
        .where(eq(groupMembers.groupId, g.id));
      const gExpenses = await db
        .select()
        .from(expenses)
        .where(eq(expenses.groupId, g.id))
        .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
      const expIds = gExpenses.map((e) => e.id);
      const gSplits = expIds.length
        ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds))
        : [];
      return buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, currentUserId);
    } catch (error) {
      console.error('Supabase getGroupDetailById error:', error);
      throw new Error('Gagal memuat detail grup.', { cause: error });
    }
  }

  const g = mem.groups.get(groupId);
  if (!g) return null;
  const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
  const gExpenses = Array.from(mem.expenses.values())
    .filter((e) => e.groupId === g.id)
    .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id);
  const gExpIdSet = new Set(gExpenses.map((e) => e.id));
  const gSplits = Array.from(mem.splits.values()).filter((s) => gExpIdSet.has(s.expenseId));
  return buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, currentUserId);
}

export async function getGroupDetailByInviteCode(
  inviteCode: string,
  currentUserId: number | null,
): Promise<GroupDetail | null> {
  const db = getDb();
  if (db) {
    try {
      const [g] = await db
        .select()
        .from(groups)
        .where(eq(groups.inviteCode, inviteCode))
        .limit(1);
      if (!g) return null;
      return await getGroupDetailById(g.id, currentUserId);
    } catch (error) {
      console.error('Supabase getGroupDetailByInviteCode error:', error);
      throw new Error('Gagal memuat grup dari link undangan.', { cause: error });
    }
  }

  for (const g of mem.groups.values()) {
    if (g.inviteCode === inviteCode) {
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
          if (target && target.userId === null) {
            await tx
              .update(groupMembers)
              .set({ userId: user.id, paymentNote: target.paymentNote ?? note })
              .where(eq(groupMembers.id, target.id));
            return;
          }
        }
        await tx.insert(groupMembers).values({
          groupId: detail.id,
          userId: user.id,
          name: user.displayName,
          role: 'member',
          paymentNote: note,
        });
      });
      return await getGroupDetailById(detail.id, user.id);
    } catch (error) {
      console.error('Supabase joinGroup error:', error);
      throw new Error('Gagal bergabung ke grup.', { cause: error });
    }
  }

  if (claimMemberId) {
    const target = mem.members.get(claimMemberId);
    if (target && target.groupId === detail.id && target.userId === null) {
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
    name: user.displayName,
    role: 'member',
    paymentNote: note,
    createdAt: new Date(),
  });
  return getGroupDetailById(detail.id, user.id);
}

export async function addMemberToGroup(
  groupId: number,
  name: string,
  paymentNote: string | null,
): Promise<GroupMember> {
  const db = getDb();
  if (db) {
    try {
      const [inserted] = await db
        .insert(groupMembers)
        .values({
          groupId,
          userId: null,
          name,
          role: 'member',
          paymentNote,
        })
        .returning();
      await db.update(groups).set({ updatedAt: new Date() }).where(eq(groups.id, groupId));
      return {
        id: inserted.id,
        groupId: inserted.groupId,
        userId: inserted.userId,
        name: inserted.name,
        role: inserted.role as MemberRole,
        paymentNote: inserted.paymentNote,
      };
    } catch (error) {
      console.error('Supabase addMember error:', error);
      throw new Error('Gagal menambahkan anggota.', { cause: error });
    }
  }

  const id = nextMemId();
  const created: MemMember = {
    id,
    groupId,
    userId: null,
    name,
    role: 'member',
    paymentNote,
    createdAt: new Date(),
  };
  mem.members.set(id, created);
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return {
    id: created.id,
    groupId: created.groupId,
    userId: created.userId,
    name: created.name,
    role: created.role,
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
  if (db) {
    try {
      const [updated] = await db
        .update(groupMembers)
        .set({ name, paymentNote })
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
        .returning();
      if (!updated) return null;
      return {
        id: updated.id,
        groupId: updated.groupId,
        userId: updated.userId,
        name: updated.name,
        role: updated.role as MemberRole,
        paymentNote: updated.paymentNote,
      };
    } catch (error) {
      console.error('Supabase updateMember error:', error);
      throw new Error('Gagal memperbarui data anggota.', { cause: error });
    }
  }

  const m = mem.members.get(memberId);
  if (!m || m.groupId !== groupId) return null;
  m.name = name;
  m.paymentNote = paymentNote;
  return {
    id: m.id,
    groupId: m.groupId,
    userId: m.userId,
    name: m.name,
    role: m.role,
    paymentNote: m.paymentNote,
  };
}

export async function deleteMemberFromGroup(groupId: number, memberId: number): Promise<'deleted' | 'in_use' | 'not_found' | 'is_owner'> {
  const db = getDb();
  if (db) {
    try {
      const [member] = await db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId)))
        .limit(1);
      if (!member) return 'not_found';
      if (member.role === 'owner') return 'is_owner';

      const [paidRef] = await db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.paidByMemberId, memberId))
        .limit(1);
      const [splitRef] = await db
        .select({ id: expenseSplits.id })
        .from(expenseSplits)
        .where(eq(expenseSplits.memberId, memberId))
        .limit(1);
      if (paidRef || splitRef) return 'in_use';

      await db.delete(groupMembers).where(eq(groupMembers.id, memberId));
      return 'deleted';
    } catch (error) {
      console.error('Supabase deleteMember error:', error);
      throw new Error('Gagal menghapus anggota.', { cause: error });
    }
  }

  const member = mem.members.get(memberId);
  if (!member || member.groupId !== groupId) return 'not_found';
  if (member.role === 'owner') return 'is_owner';
  const usedAsPayer = Array.from(mem.expenses.values()).some((e) => e.paidByMemberId === memberId);
  const usedInSplit = Array.from(mem.splits.values()).some((s) => s.memberId === memberId);
  if (usedAsPayer || usedInSplit) return 'in_use';
  mem.members.delete(memberId);
  return 'deleted';
}

export async function createExpenseInGroup(
  groupId: number,
  userId: number,
  input: UpsertExpenseInput,
): Promise<number> {
  const db = getDb();
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(expenses)
          .values({
            groupId,
            paidByMemberId: input.paidByMemberId,
            title: input.title,
            category: input.category,
            amount: input.amount,
            splitMethod: input.splitMethod,
            expenseDate: input.expenseDate,
            notes: input.notes ?? null,
            isSettlement: Boolean(input.isSettlement),
            createdByUserId: userId,
          })
          .returning();

        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId: inserted.id,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage,
          })),
        );

        await tx.update(groups).set({ updatedAt: new Date() }).where(eq(groups.id, groupId));
        return inserted.id;
      });
    } catch (error) {
      console.error('Supabase createExpense error:', error);
      throw new Error('Gagal menyimpan pengeluaran.', { cause: error });
    }
  }

  const expenseId = nextMemId();
  mem.expenses.set(expenseId, {
    id: expenseId,
    groupId,
    paidByMemberId: input.paidByMemberId,
    title: input.title,
    category: input.category,
    amount: input.amount,
    splitMethod: input.splitMethod,
    expenseDate: input.expenseDate,
    notes: input.notes ?? null,
    isSettlement: Boolean(input.isSettlement),
    createdByUserId: userId,
    createdAt: new Date(),
  });

  for (const s of input.splits) {
    const sid = nextMemId();
    mem.splits.set(sid, {
      id: sid,
      expenseId,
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
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(expenses)
          .set({
            paidByMemberId: input.paidByMemberId,
            title: input.title,
            category: input.category,
            amount: input.amount,
            splitMethod: input.splitMethod,
            expenseDate: input.expenseDate,
            notes: input.notes ?? null,
          })
          .where(and(eq(expenses.id, expenseId), eq(expenses.groupId, groupId)))
          .returning();
        if (!updated) return false;

        await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, expenseId));
        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage,
          })),
        );
        await tx.update(groups).set({ updatedAt: new Date() }).where(eq(groups.id, groupId));
        return true;
      });
    } catch (error) {
      console.error('Supabase updateExpense error:', error);
      throw new Error('Gagal memperbarui pengeluaran.', { cause: error });
    }
  }

  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId) return false;
  exp.paidByMemberId = input.paidByMemberId;
  exp.title = input.title;
  exp.category = input.category;
  exp.amount = input.amount;
  exp.splitMethod = input.splitMethod;
  exp.expenseDate = input.expenseDate;
  exp.notes = input.notes ?? null;

  for (const [sid, s] of mem.splits.entries()) {
    if (s.expenseId === expenseId) mem.splits.delete(sid);
  }
  for (const s of input.splits) {
    const sid = nextMemId();
    mem.splits.set(sid, {
      id: sid,
      expenseId,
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
  if (db) {
    try {
      const deleted = await db
        .delete(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.groupId, groupId)))
        .returning();
      if (deleted.length === 0) return false;
      await db.update(groups).set({ updatedAt: new Date() }).where(eq(groups.id, groupId));
      return true;
    } catch (error) {
      console.error('Supabase deleteExpense error:', error);
      throw new Error('Gagal menghapus pengeluaran.', { cause: error });
    }
  }

  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId) return false;
  mem.expenses.delete(expenseId);
  for (const [sid, s] of mem.splits.entries()) {
    if (s.expenseId === expenseId) mem.splits.delete(sid);
  }
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = new Date();
  return true;
}

export async function deleteGroupById(groupId: number): Promise<boolean> {
  const db = getDb();
  if (db) {
    try {
      const deleted = await db.delete(groups).where(eq(groups.id, groupId)).returning();
      return deleted.length > 0;
    } catch (error) {
      console.error('Supabase deleteGroup error:', error);
      throw new Error('Gagal menghapus grup.', { cause: error });
    }
  }

  if (!mem.groups.has(groupId)) return false;
  mem.groups.delete(groupId);
  for (const [mid, m] of mem.members.entries()) {
    if (m.groupId === groupId) mem.members.delete(mid);
  }
  const expIds = new Set<number>();
  for (const [eid, e] of mem.expenses.entries()) {
    if (e.groupId === groupId) {
      expIds.add(eid);
      mem.expenses.delete(eid);
    }
  }
  for (const [sid, s] of mem.splits.entries()) {
    if (expIds.has(s.expenseId)) mem.splits.delete(sid);
  }
  return true;
}

export { isDatabaseConfigured };
