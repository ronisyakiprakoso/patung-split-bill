import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  addMemberToGroup,
  createExpenseInGroup,
  createGroup,
  createSettlementInGroup,
  deleteExpenseFromGroup,
  deleteGroupById,
  deleteMemberFromGroup,
  deleteSettlementFromGroup,
  DuplicateMemberNameError,
  getGroupDetailById,
  getGroupDetailByInviteCode,
  getStorageMode,
  joinGroupByInviteCode,
  listUserGroups,
  RepositoryError,
  updateExpenseInGroup,
  updateMemberInGroup,
  updateUserProfile,
  upsertUser,
} from './src/db/repository.ts';
import { getDemoGroupByInviteCode, listDemoGroups } from './src/db/demoData.ts';
import {
  calculateEqualShares,
  calculatePercentageShares,
} from './src/shared/debtSimplifier.ts';
import { scanReceiptImage } from './src/lib/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10mb' }));

// Validation schemas
const categoryEnum = z.enum(['makan', 'kos', 'iuran', 'liburan', 'lainnya']);
const splitMethodEnum = z.enum(['equal', 'percentage', 'exact']);

const profileSchema = z.object({
  displayName: z.string().trim().min(1, 'Nama tampilan wajib diisi.').max(80),
  bankName: z.string().trim().max(50).nullable().optional(),
  accountNumber: z.string().trim().max(50).nullable().optional(),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Nama grup minimal 2 karakter.').max(80),
  description: z.string().trim().max(240).nullable().optional(),
  category: categoryEnum.default('makan'),
  memberNames: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
});

const memberSchema = z.object({
  name: z.string().trim().min(1, 'Nama anggota wajib diisi.').max(60),
  paymentNote: z.string().trim().max(120).nullable().optional(),
});

const expenseSchema = z.object({
  paidByMemberId: z.number().int(),
  title: z.string().trim().min(2, 'Judul pengeluaran minimal 2 karakter.').max(120),
  category: z.string().trim().min(1).max(40).default('Umum'),
  amount: z.number().int().min(100, 'Nominal minimal Rp 100.').max(1_000_000_000),
  splitMethod: splitMethodEnum,
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal tidak valid.'),
  notes: z.string().trim().max(300).nullable().optional(),
  splits: z
    .array(
      z.object({
        memberId: z.number().int(),
        shareAmount: z.number().int().min(0).optional(),
        percentage: z.number().min(0).max(100).optional(),
      }),
    )
    .min(1, 'Pilih minimal satu anggota untuk dibagi.'),
});

const settlementSchema = z.object({
  fromMemberId: z.number().int(),
  toMemberId: z.number().int(),
  amount: z.number().int().min(1, 'Nominal pelunasan harus lebih dari 0.').max(1_000_000_000),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(200).nullable().optional(),
});

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function resolveCurrentUser(req: AuthRequest) {
  const decoded = req.user;
  if (!decoded) return null;
  return upsertUser(
    decoded.uid,
    decoded.email ?? '',
    decoded.name ?? null,
    decoded.picture ?? null,
  );
}

function computeValidatedSplits(
  input: z.infer<typeof expenseSchema>,
  validMemberIds: Set<number>,
):
  | { ok: true; splits: Array<{ memberId: number; shareAmount: number; percentage: number | null }> }
  | { ok: false; error: string } {
  if (!validMemberIds.has(input.paidByMemberId)) {
    return { ok: false, error: 'Pembayar bukan anggota grup ini.' };
  }

  const seen = new Set<number>();
  for (const s of input.splits) {
    if (!validMemberIds.has(s.memberId)) {
      return { ok: false, error: 'Salah satu peserta patungan bukan anggota grup.' };
    }
    if (seen.has(s.memberId)) {
      return { ok: false, error: 'Anggota tidak boleh duplikat dalam pembagian.' };
    }
    seen.add(s.memberId);
  }

  if (input.splitMethod === 'equal') {
    const shares = calculateEqualShares(
      input.amount,
      input.splits.map((s) => s.memberId),
    );
    return { ok: true, splits: shares };
  }

  if (input.splitMethod === 'percentage') {
    const pctEntries = input.splits.map((s) => ({
      memberId: s.memberId,
      percentage: Number(s.percentage ?? 0),
    }));
    const pctSum = pctEntries.reduce((sum, e) => sum + e.percentage, 0);
    if (Math.abs(pctSum - 100) > 0.05) {
      return { ok: false, error: `Total persentase harus 100% (saat ini ${pctSum.toFixed(1)}%).` };
    }
    const shares = calculatePercentageShares(input.amount, pctEntries);
    return { ok: true, splits: shares };
  }

  // exact
  const exactSplits = input.splits.map((s) => ({
    memberId: s.memberId,
    shareAmount: Math.round(Number(s.shareAmount ?? 0)),
    percentage: null,
  }));
  const sumExact = exactSplits.reduce((sum, s) => sum + s.shareAmount, 0);
  if (sumExact !== input.amount) {
    return {
      ok: false,
      error: `Total nominal pembagian (Rp ${sumExact.toLocaleString('id-ID')}) tidak sama dengan total tagihan (Rp ${input.amount.toLocaleString('id-ID')}).`,
    };
  }
  return { ok: true, splits: exactSplits };
}

function sendRouteError(res: express.Response, error: unknown, fallback: string) {
  if (error instanceof RepositoryError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: fallback });
}

// ---------- Public Endpoints ----------
app.get('/api/meta', (_req, res) => {
  res.json({
    storage: getStorageMode(),
  });
});

const scanReceiptSchema = z.object({
  imageBase64: z.string().min(100, 'Data foto struk tidak valid.').max(12_000_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
});

app.post('/api/receipts/scan', async (req, res) => {
  try {
    const parsed = scanReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Format foto tidak didukung.' });
      return;
    }
    const cleanBase64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const result = await scanReceiptImage(cleanBase64, parsed.data.mimeType);
    res.json({ receipt: result });
  } catch (error) {
    console.error('POST /api/receipts/scan failed:', error);
    const msg = error instanceof Error ? error.message : 'Gagal membaca foto struk.';
    if (msg.includes('GEMINI_API_KEY')) {
      res.status(503).json({
        error: 'Layanan pemindai struk belum aktif karena kunci API belum terpasang di server.',
      });
      return;
    }
    res.status(500).json({
      error: 'Gagal membaca foto struk. Pastikan foto cukup jelas lalu coba lagi.',
    });
  }
});

app.get('/api/public/demos', (_req, res) => {
  res.json({ demos: listDemoGroups() });
});

app.get('/api/public/groups/:inviteCode', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const inviteCode = String(req.params.inviteCode || '').trim().toLowerCase();
    if (!/^[a-z0-9-]{3,32}$/.test(inviteCode)) {
      res.status(400).json({ error: 'Kode undangan tidak valid.' });
      return;
    }

    const demo = getDemoGroupByInviteCode(inviteCode);
    if (demo) {
      res.json({ group: demo, isDemo: true });
      return;
    }

    const currentUser = req.user ? await resolveCurrentUser(req) : null;
    const group = await getGroupDetailByInviteCode(inviteCode, currentUser?.id ?? null);
    if (!group) {
      res.status(404).json({ error: 'Grup dengan link undangan tersebut tidak ditemukan.' });
      return;
    }
    res.json({ group, isDemo: false });
  } catch (error) {
    console.error('GET /api/public/groups/:inviteCode failed:', error);
    sendRouteError(res, error, 'Gagal memuat grup. Silakan coba lagi.');
  }
});

// ---------- Authenticated Profile Routes ----------
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    res.json({ user });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    sendRouteError(res, error, 'Gagal memuat profil.');
  }
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' });
      return;
    }
    const current = await resolveCurrentUser(req);
    if (!current) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const updated = await updateUserProfile(current.id, {
      displayName: parsed.data.displayName,
      bankName: parsed.data.bankName || null,
      accountNumber: parsed.data.accountNumber || null,
    });
    res.json({ user: updated });
  } catch (error) {
    console.error('PATCH /api/me failed:', error);
    sendRouteError(res, error, 'Gagal memperbarui profil.');
  }
});

// ---------- Authenticated Group Routes ----------
app.get('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const groups = await listUserGroups(user.id);
    res.json({ groups });
  } catch (error) {
    console.error('GET /api/groups failed:', error);
    sendRouteError(res, error, 'Gagal memuat daftar grup.');
  }
});

app.post('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data grup tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await createGroup(user, parsed.data);
    res.status(201).json({ group });
  } catch (error) {
    console.error('POST /api/groups failed:', error);
    sendRouteError(res, error, 'Gagal membuat grup.');
  }
});

app.post('/api/public/groups/:inviteCode/join', requireAuth, async (req: AuthRequest, res) => {
  try {
    const inviteCode = String(req.params.inviteCode || '').trim().toLowerCase();
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const claimMemberId =
      typeof req.body?.claimMemberId === 'number' ? req.body.claimMemberId : undefined;
    const group = await joinGroupByInviteCode(inviteCode, user, claimMemberId);
    if (!group) {
      res.status(404).json({ error: 'Grup tidak ditemukan.' });
      return;
    }
    res.json({ group });
  } catch (error) {
    console.error('POST /api/public/groups/:inviteCode/join failed:', error);
    sendRouteError(res, error, 'Gagal bergabung ke grup.');
  }
});

app.get('/api/groups/:groupId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: 'ID grup tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group) {
      res.status(404).json({ error: 'Grup tidak ditemukan.' });
      return;
    }
    if (!group.isMember) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke grup ini.' });
      return;
    }
    res.json({ group });
  } catch (error) {
    console.error('GET /api/groups/:groupId failed:', error);
    sendRouteError(res, error, 'Gagal memuat grup.');
  }
});

app.delete('/api/groups/:groupId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: 'ID grup tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group) {
      res.status(404).json({ error: 'Grup tidak ditemukan.' });
      return;
    }
    if (!group.isOwner) {
      res.status(403).json({ error: 'Hanya pembuat grup yang dapat menghapus grup.' });
      return;
    }
    await deleteGroupById(groupId);
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/groups/:groupId failed:', error);
    sendRouteError(res, error, 'Gagal menghapus grup.');
  }
});

// ---------- Member Routes ----------
app.post('/api/groups/:groupId/members', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: 'ID grup tidak valid.' });
      return;
    }
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data anggota tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah grup ini.' });
      return;
    }
    const member = await addMemberToGroup(groupId, parsed.data.name, parsed.data.paymentNote || null);
    const updated = await getGroupDetailById(groupId, user.id);
    res.status(201).json({ member, group: updated });
  } catch (error) {
    if (error instanceof DuplicateMemberNameError) {
      res.status(409).json({ error: error.message });
      return;
    }
    console.error('POST /api/groups/:groupId/members failed:', error);
    sendRouteError(res, error, 'Gagal menambah anggota.');
  }
});

app.patch('/api/groups/:groupId/members/:memberId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!groupId || !memberId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data anggota tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah grup ini.' });
      return;
    }
    await updateMemberInGroup(groupId, memberId, parsed.data.name, parsed.data.paymentNote || null);
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    if (error instanceof DuplicateMemberNameError) {
      res.status(409).json({ error: error.message });
      return;
    }
    console.error('PATCH /api/groups/:groupId/members/:memberId failed:', error);
    sendRouteError(res, error, 'Gagal memperbarui anggota.');
  }
});

app.delete('/api/groups/:groupId/members/:memberId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!groupId || !memberId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.isOwner) {
      res.status(403).json({ error: 'Hanya pembuat grup yang dapat menghapus anggota.' });
      return;
    }
    const status = await deleteMemberFromGroup(groupId, memberId);
    if (status === 'is_owner') {
      res.status(400).json({ error: 'Pembuat grup tidak dapat dihapus.' });
      return;
    }
    if (status === 'in_use') {
      res.status(409).json({
        error: 'Anggota sudah tercatat di pengeluaran. Hapus atau ubah transaksi terkait terlebih dahulu.',
      });
      return;
    }
    if (status === 'not_found') {
      res.status(404).json({ error: 'Anggota tidak ditemukan.' });
      return;
    }
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error('DELETE /api/groups/:groupId/members/:memberId failed:', error);
    sendRouteError(res, error, 'Gagal menghapus anggota.');
  }
});

// ---------- Expense & Settlement Routes ----------
app.post('/api/groups/:groupId/expenses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: 'ID grup tidak valid.' });
      return;
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengeluaran tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menambah pengeluaran di grup ini.' });
      return;
    }
    const validMemberIds = new Set(group.members.map((m) => m.id));
    const validated = computeValidatedSplits(parsed.data, validMemberIds);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    await createExpenseInGroup(groupId, user.id, {
      paidByMemberId: parsed.data.paidByMemberId,
      title: parsed.data.title,
      category: parsed.data.category,
      amount: parsed.data.amount,
      splitMethod: parsed.data.splitMethod,
      expenseDate: parsed.data.expenseDate,
      notes: parsed.data.notes ?? null,
      splits: validated.splits,
    });

    const updated = await getGroupDetailById(groupId, user.id);
    res.status(201).json({ group: updated });
  } catch (error) {
    console.error('POST /api/groups/:groupId/expenses failed:', error);
    sendRouteError(res, error, 'Gagal menyimpan pengeluaran.');
  }
});

app.put('/api/groups/:groupId/expenses/:expenseId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const expenseId = parsePositiveInt(req.params.expenseId);
    if (!groupId || !expenseId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pengeluaran tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah pengeluaran.' });
      return;
    }
    const validMemberIds = new Set(group.members.map((m) => m.id));
    const validated = computeValidatedSplits(parsed.data, validMemberIds);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const ok = await updateExpenseInGroup(groupId, expenseId, {
      paidByMemberId: parsed.data.paidByMemberId,
      title: parsed.data.title,
      category: parsed.data.category,
      amount: parsed.data.amount,
      splitMethod: parsed.data.splitMethod,
      expenseDate: parsed.data.expenseDate,
      notes: parsed.data.notes ?? null,
      splits: validated.splits,
    });
    if (!ok) {
      res.status(404).json({ error: 'Pengeluaran tidak ditemukan.' });
      return;
    }
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error('PUT /api/groups/:groupId/expenses/:expenseId failed:', error);
    sendRouteError(res, error, 'Gagal memperbarui pengeluaran.');
  }
});

app.delete('/api/groups/:groupId/expenses/:expenseId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const expenseId = parsePositiveInt(req.params.expenseId);
    if (!groupId || !expenseId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus pengeluaran.' });
      return;
    }
    await deleteExpenseFromGroup(groupId, expenseId);
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error('DELETE /api/groups/:groupId/expenses/:expenseId failed:', error);
    sendRouteError(res, error, 'Gagal menghapus pengeluaran.');
  }
});

app.post('/api/groups/:groupId/settlements', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: 'ID grup tidak valid.' });
      return;
    }
    const parsed = settlementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data pelunasan tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mencatat pelunasan.' });
      return;
    }
    const fromMember = group.members.find((m) => m.id === parsed.data.fromMemberId);
    const toMember = group.members.find((m) => m.id === parsed.data.toMemberId);
    if (!fromMember || !toMember || fromMember.id === toMember.id) {
      res.status(400).json({ error: 'Pengirim dan penerima pelunasan tidak valid.' });
      return;
    }

    await createSettlementInGroup(groupId, {
      fromMemberId: fromMember.id,
      toMemberId: toMember.id,
      amount: parsed.data.amount,
      note: parsed.data.notes ?? 'Pembayaran utang sudah ditransfer',
    });

    const updated = await getGroupDetailById(groupId, user.id);
    res.status(201).json({ group: updated });
  } catch (error) {
    console.error('POST /api/groups/:groupId/settlements failed:', error);
    sendRouteError(res, error, 'Gagal mencatat pelunasan.');
  }
});

app.delete('/api/groups/:groupId/settlements/:settlementId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const settlementId = parsePositiveInt(req.params.settlementId);
    if (!groupId || !settlementId) {
      res.status(400).json({ error: 'Parameter tidak valid.' });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: 'Anda tidak memiliki izin menghapus pelunasan.' });
      return;
    }
    await deleteSettlementFromGroup(groupId, settlementId);
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error('DELETE /api/groups/:groupId/settlements/:settlementId failed:', error);
    sendRouteError(res, error, 'Gagal menghapus pelunasan.');
  }
});

// Unknown API routes -> JSON 404
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Patung server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
