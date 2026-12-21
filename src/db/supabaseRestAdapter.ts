import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { computeDebtSummary } from '../shared/debtSimplifier.ts';
import { mapDbError } from './errors.ts';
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
  return method === 'percentage' ? 'percent' : method;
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

function buildDetail(
  g: {
    id: number;
    name: string;
    description: string | null;
    category: string;
    invite_code: string;
    created_by: number;
  },
  memberRows: Array<{
    id: number;
    group_id: number;
    user_id: number | null;
    display_name: string;
    payment_note: string | null;
    left_at: string | null;
  }>,
  expenseRows: Array<{
    id: number;
    group_id: number;
    paid_by: number;
    description: string;
    category: string;
    amount: number;
    split: string;
    expense_date: string;
    notes: string | null;
    created_at: string;
  }>,
  splitRows: Array<{
    expense_id: number;
    member_id: number;
    share_amount: number;
    percentage: number | null;
  }>,
  settlementRows: Array<{
    id: number;
    group_id: number;
    from_member: number;
    to_member: number;
    amount: number;
    note: string | null;
    settled_at: string;
  }>,
  currentUserId: number | null,
): GroupDetail {
  const nameMap = new Map<number, string>();
  const formattedMembers: GroupMember[] = memberRows
    .filter((m) => m.left_at === null)
    .map((m) => {
      nameMap.set(Number(m.id), m.display_name);
      const isCreatorMember = m.user_id !== null && Number(m.user_id) === Number(g.created_by);
      return {
        id: Number(m.id),
        groupId: Number(m.group_id),
        userId: m.user_id !== null ? Number(m.user_id) : null,
        name: m.display_name,
        role: (isCreatorMember ? 'owner' : 'member') as MemberRole,
        paymentNote: m.payment_note,
        isCurrentUser: currentUserId !== null && Number(m.user_id) === Number(currentUserId),
      };
    });

  for (const m of memberRows) {
    if (!nameMap.has(Number(m.id))) nameMap.set(Number(m.id), m.display_name);
  }

  const splitsByExp = new Map<number, typeof splitRows>();
  for (const s of splitRows) {
    const key = Number(s.expense_id);
    const list = splitsByExp.get(key) ?? [];
    list.push(s);
    splitsByExp.set(key, list);
  }

  const expItems: ExpenseItem[] = expenseRows.map((e) => {
    const expId = Number(e.id);
    const expSplits = splitsByExp.get(expId) ?? [];
    return {
      id: expId,
      groupId: Number(e.group_id),
      paidByMemberId: Number(e.paid_by),
      paidByName: nameMap.get(Number(e.paid_by)) ?? 'Anggota',
      title: e.description,
      category: e.category,
      amount: Number(e.amount),
      splitMethod: fromDbSplitType(e.split),
      expenseDate: String(e.expense_date).slice(0, 10),
      notes: e.notes,
      isSettlement: false,
      createdAt: e.created_at,
      splits: expSplits.map((s, idx) => ({
        id: expId * 1000 + idx + 1,
        expenseId: expId,
        memberId: Number(s.member_id),
        shareAmount: Number(s.share_amount),
        percentage: s.percentage != null ? Number(s.percentage) : null,
      })),
    };
  });

  const settleItems: ExpenseItem[] = settlementRows.map((st) => {
    const stId = Number(st.id);
    const fromId = Number(st.from_member);
    const toId = Number(st.to_member);
    const fromName = nameMap.get(fromId) ?? 'Anggota';
    const toName = nameMap.get(toId) ?? 'Anggota';
    const amt = Number(st.amount);
    return {
      id: -stId,
      groupId: Number(st.group_id),
      paidByMemberId: fromId,
      paidByName: fromName,
      title: `Pelunasan ${fromName} → ${toName}`,
      category: 'Pelunasan',
      amount: amt,
      splitMethod: 'exact',
      expenseDate: String(st.settled_at).slice(0, 10),
      notes: st.note,
      isSettlement: true,
      createdAt: st.settled_at,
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

  const combined = [...expItems, ...settleItems].sort(
    (a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt),
  );

  const isOwner = currentUserId !== null && Number(g.created_by) === Number(currentUserId);
  const isMember =
    currentUserId !== null &&
    (isOwner || formattedMembers.some((m) => m.userId === Number(currentUserId)));

  return {
    id: Number(g.id),
    name: g.name,
    description: g.description,
    category: g.category as GroupCategory,
    currency: 'IDR',
    inviteCode: g.invite_code,
    isOwner,
    canEdit: isMember,
    isMember,
    members: formattedMembers,
    expenses: combined,
    summary: computeDebtSummary(formattedMembers, combined),
  };
}

export async function sbUpsertUser(
  sb: SupabaseClient,
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null,
): Promise<UserProfile> {
  const safeName = (displayName || email.split('@')[0] || 'Pengguna').trim().slice(0, 80);
  const safeEmail = email.trim().toLowerCase();

  const { data: existing, error: selErr } = await sb
    .from('users')
    .select('*')
    .eq('google_id', uid)
    .maybeSingle();
  if (selErr) {
    console.error('Supabase REST select user failed:', selErr);
    throw mapDbError(selErr, 'Gagal membaca profil pengguna.');
  }

  if (existing) {
    const { data: updated, error: updErr } = await sb
      .from('users')
      .update({ email: safeEmail, photo_url: photoUrl ?? existing.photo_url })
      .eq('id', existing.id)
      .select()
      .single();
    if (updErr || !updated) {
      console.error('Supabase REST update user failed:', updErr);
      throw mapDbError(updErr, 'Gagal memperbarui profil pengguna.');
    }
    return {
      id: Number(updated.id),
      uid: updated.google_id ?? uid,
      email: updated.email,
      displayName: updated.name,
      photoUrl: updated.photo_url,
      bankName: updated.bank_name,
      accountNumber: updated.account_number,
    };
  }

  const { data: existingByEmail } = await sb
    .from('users')
    .select('*')
    .ilike('email', safeEmail)
    .maybeSingle();

  if (existingByEmail) {
    const { data: updated, error: updErr } = await sb
      .from('users')
      .update({ google_id: uid, photo_url: photoUrl ?? existingByEmail.photo_url })
      .eq('id', existingByEmail.id)
      .select()
      .single();
    if (updErr || !updated) {
      console.error('Supabase REST relink user failed:', updErr);
      throw mapDbError(updErr, 'Gagal menyinkronkan profil pengguna.');
    }
    return {
      id: Number(updated.id),
      uid: updated.google_id ?? uid,
      email: updated.email,
      displayName: updated.name,
      photoUrl: updated.photo_url,
      bankName: updated.bank_name,
      accountNumber: updated.account_number,
    };
  }

  const { data: inserted, error: insErr } = await sb
    .from('users')
    .insert({
      name: safeName,
      email: safeEmail,
      google_id: uid,
      photo_url: photoUrl ?? null,
    })
    .select()
    .single();
  if (insErr || !inserted) {
    console.error('Supabase REST insert user failed:', insErr);
    throw mapDbError(insErr, 'Gagal membuat profil pengguna.');
  }
  return {
    id: Number(inserted.id),
    uid: inserted.google_id ?? uid,
    email: inserted.email,
    displayName: inserted.name,
    photoUrl: inserted.photo_url,
    bankName: inserted.bank_name,
    accountNumber: inserted.account_number,
  };
}

export async function sbUpdateUserProfile(
  sb: SupabaseClient,
  userId: number,
  input: { displayName: string; bankName: string | null; accountNumber: string | null },
): Promise<UserProfile> {
  const { data, error } = await sb
    .from('users')
    .update({
      name: input.displayName,
      bank_name: input.bankName,
      account_number: input.accountNumber,
    })
    .eq('id', userId)
    .select()
    .single();
  if (error || !data) {
    console.error('Supabase REST updateUserProfile failed:', error);
    throw new Error('Gagal memperbarui profil.', { cause: error });
  }
  return {
    id: Number(data.id),
    uid: data.google_id ?? '',
    email: data.email,
    displayName: data.name,
    photoUrl: data.photo_url,
    bankName: data.bank_name,
    accountNumber: data.account_number,
  };
}

export async function sbListUserGroups(
  sb: SupabaseClient,
  userId: number,
): Promise<GroupSummaryCard[]> {
  const [{ data: memRows, error: mErr }, { data: ownRows, error: oErr }] = await Promise.all([
    sb.from('group_members').select('group_id').eq('user_id', userId).is('left_at', null),
    sb.from('split_groups').select('id').eq('created_by', userId).is('archived_at', null),
  ]);
  if (mErr || oErr) {
    console.error('Supabase REST list memberships failed:', mErr ?? oErr);
    throw new Error('Gagal memuat daftar grup.', { cause: mErr ?? oErr });
  }

  const ids = Array.from(
    new Set<number>([
      ...(memRows ?? []).map((r) => Number(r.group_id)),
      ...(ownRows ?? []).map((r) => Number(r.id)),
    ]),
  );
  if (ids.length === 0) return [];

  const [{ data: gRows }, { data: allMembers }, { data: allExpenses }, { data: allSettlements }] =
    await Promise.all([
      sb
        .from('split_groups')
        .select('*')
        .in('id', ids)
        .is('archived_at', null)
        .order('updated_at', { ascending: false }),
      sb.from('group_members').select('*').in('group_id', ids),
      sb.from('expenses').select('*').in('group_id', ids).is('deleted_at', null),
      sb.from('settlements').select('*').in('group_id', ids),
    ]);

  const expIds = (allExpenses ?? []).map((e) => Number(e.id));
  const { data: allSplits } = expIds.length
    ? await sb.from('expense_splits').select('*').in('expense_id', expIds)
    : { data: [] };

  return (gRows ?? []).map((g) => {
    const gId = Number(g.id);
    const gm = (allMembers ?? []).filter((m) => Number(m.group_id) === gId);
    const ge = (allExpenses ?? []).filter((e) => Number(e.group_id) === gId);
    const expSet = new Set(ge.map((e) => Number(e.id)));
    const gs = (allSplits ?? []).filter((s) => expSet.has(Number(s.expense_id)));
    const gst = (allSettlements ?? []).filter((st) => Number(st.group_id) === gId);
    const detail = buildDetail(g, gm, ge, gs, gst, userId);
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
      inviteCode: g.invite_code,
      memberCount: detail.members.length,
      expenseCount: ge.length,
      totalExpense: detail.summary.totalExpense,
      myNetBalance: myBal,
      isOwner: Number(g.created_by) === userId,
      updatedAt: g.updated_at,
    };
  });
}

export async function sbGetGroupDetailById(
  sb: SupabaseClient,
  groupId: number,
  currentUserId: number | null,
): Promise<GroupDetail | null> {
  const { data: g, error } = await sb
    .from('split_groups')
    .select('*')
    .eq('id', groupId)
    .is('archived_at', null)
    .maybeSingle();
  if (error) {
    console.error('Supabase REST getGroupDetail failed:', error);
    throw mapDbError(error, 'Gagal memuat detail grup.');
  }
  if (!g) return null;

  const [{ data: gm }, { data: ge }, { data: gst }] = await Promise.all([
    sb.from('group_members').select('*').eq('group_id', groupId),
    sb
      .from('expenses')
      .select('*')
      .eq('group_id', groupId)
      .is('deleted_at', null)
      .order('expense_date', { ascending: false }),
    sb
      .from('settlements')
      .select('*')
      .eq('group_id', groupId)
      .order('settled_at', { ascending: false }),
  ]);

  const expIds = (ge ?? []).map((e) => Number(e.id));
  const { data: gs } = expIds.length
    ? await sb.from('expense_splits').select('*').in('expense_id', expIds)
    : { data: [] };

  return buildDetail(g, gm ?? [], ge ?? [], gs ?? [], gst ?? [], currentUserId);
}

export async function sbGetGroupDetailByInviteCode(
  sb: SupabaseClient,
  inviteCode: string,
  currentUserId: number | null,
): Promise<GroupDetail | null> {
  const { data: g, error } = await sb
    .from('split_groups')
    .select('id')
    .eq('invite_code', inviteCode)
    .is('archived_at', null)
    .maybeSingle();
  if (error) {
    console.error('Supabase REST getGroupByInviteCode failed:', error);
    throw mapDbError(error, 'Gagal memuat grup dari link undangan.');
  }
  if (!g) return null;
  return sbGetGroupDetailById(sb, Number(g.id), currentUserId);
}

export async function sbCreateGroup(
  sb: SupabaseClient,
  owner: UserProfile,
  input: { name: string; description?: string | null; category: GroupCategory; memberNames: string[] },
): Promise<GroupDetail> {
  const inviteCode = generateInviteCode();
  const ownerNote =
    owner.bankName && owner.accountNumber ? `${owner.bankName} ${owner.accountNumber}` : null;

  const { data: newGroup, error: gErr } = await sb
    .from('split_groups')
    .insert({
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      invite_code: inviteCode,
      created_by: owner.id,
    })
    .select()
    .single();
  if (gErr || !newGroup) {
    console.error('Supabase REST createGroup failed:', gErr);
    throw mapDbError(gErr, 'Gagal membuat grup baru.');
  }

  const seen = new Set<string>([owner.displayName.trim().toLowerCase()]);
  const extras: string[] = [];
  for (const raw of input.memberNames) {
    const t = raw.trim();
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    extras.push(t);
  }

  const { error: mErr } = await sb.from('group_members').insert([
    {
      group_id: Number(newGroup.id),
      user_id: owner.id,
      display_name: owner.displayName,
      payment_note: ownerNote,
    },
    ...extras.map((displayName) => ({
      group_id: Number(newGroup.id),
      user_id: null,
      display_name: displayName,
      payment_note: null,
    })),
  ]);
  if (mErr) {
    console.error('Supabase REST insert initial members failed:', mErr);
    await sb.from('split_groups').delete().eq('id', newGroup.id);
    throw mapDbError(mErr, 'Gagal menambahkan anggota awal grup.');
  }

  const detail = await sbGetGroupDetailById(sb, Number(newGroup.id), owner.id);
  if (!detail) throw new Error('Grup gagal dimuat.');
  return detail;
}

export async function sbJoinGroupByInviteCode(
  sb: SupabaseClient,
  inviteCode: string,
  user: UserProfile,
  claimMemberId?: number,
): Promise<GroupDetail | null> {
  const detail = await sbGetGroupDetailByInviteCode(sb, inviteCode, user.id);
  if (!detail) return null;
  if (detail.isMember) return detail;

  const note = user.bankName && user.accountNumber ? `${user.bankName} ${user.accountNumber}` : null;

  if (claimMemberId) {
    const target = detail.members.find((m) => m.id === claimMemberId && m.userId === null);
    if (target) {
      await sb
        .from('group_members')
        .update({ user_id: user.id, payment_note: target.paymentNote ?? note })
        .eq('id', target.id);
      return sbGetGroupDetailById(sb, detail.id, user.id);
    }
  }

  const lowerExisting = new Set(detail.members.map((m) => m.name.toLowerCase()));
  let uniqueName = user.displayName;
  if (lowerExisting.has(uniqueName.toLowerCase())) {
    uniqueName = `${user.displayName} (${user.email.split('@')[0].slice(0, 6)})`;
  }
  await sb.from('group_members').insert({
    group_id: detail.id,
    user_id: user.id,
    display_name: uniqueName,
    payment_note: note,
  });

  return sbGetGroupDetailById(sb, detail.id, user.id);
}

export async function sbAddMember(
  sb: SupabaseClient,
  groupId: number,
  name: string,
  paymentNote: string | null,
  DuplicateErrorCtor: new () => Error,
): Promise<GroupMember> {
  const { data, error } = await sb
    .from('group_members')
    .insert({ group_id: groupId, user_id: null, display_name: name, payment_note: paymentNote })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') throw new DuplicateErrorCtor();
    console.error('Supabase REST addMember failed:', error);
    throw new Error('Gagal menambahkan anggota.', { cause: error });
  }
  await sb.from('split_groups').update({ updated_at: new Date().toISOString() }).eq('id', groupId);
  return {
    id: Number(data.id),
    groupId: Number(data.group_id),
    userId: null,
    name: data.display_name,
    role: 'member',
    paymentNote: data.payment_note,
  };
}

export async function sbUpdateMember(
  sb: SupabaseClient,
  groupId: number,
  memberId: number,
  name: string,
  paymentNote: string | null,
  DuplicateErrorCtor: new () => Error,
): Promise<GroupMember | null> {
  const { data, error } = await sb
    .from('group_members')
    .update({ display_name: name, payment_note: paymentNote })
    .eq('id', memberId)
    .eq('group_id', groupId)
    .select()
    .maybeSingle();
  if (error) {
    if (error.code === '23505') throw new DuplicateErrorCtor();
    console.error('Supabase REST updateMember failed:', error);
    throw new Error('Gagal memperbarui anggota.', { cause: error });
  }
  if (!data) return null;
  return {
    id: Number(data.id),
    groupId: Number(data.group_id),
    userId: data.user_id !== null ? Number(data.user_id) : null,
    name: data.display_name,
    role: 'member',
    paymentNote: data.payment_note,
  };
}

export async function sbDeleteMember(
  sb: SupabaseClient,
  groupId: number,
  memberId: number,
): Promise<'deleted' | 'in_use' | 'not_found' | 'is_owner'> {
  const [{ data: groupRow }, { data: member }] = await Promise.all([
    sb.from('split_groups').select('created_by').eq('id', groupId).maybeSingle(),
    sb.from('group_members').select('*').eq('id', memberId).eq('group_id', groupId).maybeSingle(),
  ]);
  if (!member) return 'not_found';
  if (groupRow && member.user_id !== null && Number(member.user_id) === Number(groupRow.created_by)) {
    return 'is_owner';
  }
  const [{ data: eRef }, { data: sRef }, { data: stRef }] = await Promise.all([
    sb.from('expenses').select('id').eq('paid_by', memberId).limit(1),
    sb.from('expense_splits').select('member_id').eq('member_id', memberId).limit(1),
    sb
      .from('settlements')
      .select('id')
      .or(`from_member.eq.${memberId},to_member.eq.${memberId}`)
      .limit(1),
  ]);
  if ((eRef && eRef.length > 0) || (sRef && sRef.length > 0) || (stRef && stRef.length > 0)) {
    return 'in_use';
  }
  await sb.from('group_members').delete().eq('id', memberId);
  return 'deleted';
}

export async function sbCreateExpense(
  sb: SupabaseClient,
  groupId: number,
  userId: number,
  input: {
    paidByMemberId: number;
    title: string;
    category: string;
    amount: number;
    splitMethod: SplitMethod;
    expenseDate: string;
    notes?: string | null;
    splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }>;
  },
): Promise<number> {
  const { data, error } = await sb.rpc('create_expense_with_splits', {
    p_group_id: groupId,
    p_paid_by: input.paidByMemberId,
    p_created_by: userId,
    p_description: input.title,
    p_category: input.category,
    p_amount: input.amount,
    p_split: toDbSplitType(input.splitMethod),
    p_expense_date: input.expenseDate,
    p_notes: input.notes ?? null,
    p_splits: input.splits.map((s) => ({
      member_id: s.memberId,
      share_amount: s.shareAmount,
      percentage: s.percentage,
    })),
  });
  if (error) {
    console.error('Supabase REST rpc create_expense_with_splits failed:', error);
    throw mapDbError(error, 'Gagal menyimpan pengeluaran.');
  }
  return Number(data);
}

export async function sbUpdateExpense(
  sb: SupabaseClient,
  groupId: number,
  expenseId: number,
  input: {
    paidByMemberId: number;
    title: string;
    category: string;
    amount: number;
    splitMethod: SplitMethod;
    expenseDate: string;
    notes?: string | null;
    splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }>;
  },
): Promise<boolean> {
  const { data, error } = await sb.rpc('update_expense_with_splits', {
    p_group_id: groupId,
    p_expense_id: expenseId,
    p_paid_by: input.paidByMemberId,
    p_description: input.title,
    p_category: input.category,
    p_amount: input.amount,
    p_split: toDbSplitType(input.splitMethod),
    p_expense_date: input.expenseDate,
    p_notes: input.notes ?? null,
    p_splits: input.splits.map((s) => ({
      member_id: s.memberId,
      share_amount: s.shareAmount,
      percentage: s.percentage,
    })),
  });
  if (error) {
    console.error('Supabase REST rpc update_expense_with_splits failed:', error);
    throw mapDbError(error, 'Gagal memperbarui pengeluaran.');
  }
  return Boolean(data);
}

export async function sbDeleteExpense(
  sb: SupabaseClient,
  groupId: number,
  expenseId: number,
): Promise<boolean> {
  const { data, error } = await sb
    .from('expenses')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', expenseId)
    .eq('group_id', groupId)
    .is('deleted_at', null)
    .select('id');
  if (error) {
    console.error('Supabase REST deleteExpense failed:', error);
    throw new Error('Gagal menghapus pengeluaran.', { cause: error });
  }
  if (!data || data.length === 0) return false;
  await sb.from('split_groups').update({ updated_at: new Date().toISOString() }).eq('id', groupId);
  return true;
}

export async function sbCreateSettlement(
  sb: SupabaseClient,
  groupId: number,
  input: { fromMemberId: number; toMemberId: number; amount: number; note?: string | null },
): Promise<number> {
  const { data, error } = await sb
    .from('settlements')
    .insert({
      group_id: groupId,
      from_member: input.fromMemberId,
      to_member: input.toMemberId,
      amount: input.amount,
      note: input.note ?? null,
    })
    .select('id')
    .single();
  if (error || !data) {
    console.error('Supabase REST createSettlement failed:', error);
    throw new Error('Gagal mencatat pelunasan.', { cause: error });
  }
  await sb.from('split_groups').update({ updated_at: new Date().toISOString() }).eq('id', groupId);
  return Number(data.id);
}

export async function sbDeleteSettlement(
  sb: SupabaseClient,
  groupId: number,
  settlementId: number,
): Promise<boolean> {
  const { data, error } = await sb
    .from('settlements')
    .delete()
    .eq('id', settlementId)
    .eq('group_id', groupId)
    .select('id');
  if (error) {
    console.error('Supabase REST deleteSettlement failed:', error);
    throw new Error('Gagal menghapus pelunasan.', { cause: error });
  }
  return Boolean(data && data.length > 0);
}

export async function sbDeleteGroup(sb: SupabaseClient, groupId: number): Promise<boolean> {
  const { data, error } = await sb
    .from('split_groups')
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', groupId)
    .is('archived_at', null)
    .select('id');
  if (error) {
    console.error('Supabase REST deleteGroup failed:', error);
    throw new Error('Gagal menghapus grup.', { cause: error });
  }
  return Boolean(data && data.length > 0);
}
