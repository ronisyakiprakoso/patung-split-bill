var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/server/app.ts
import express from "express";
import { z } from "zod";

// src/db/supabaseClient.ts
import { createClient } from "@supabase/supabase-js";
var cachedClient = null;
var cachedKey = "";
function isValidSupabaseUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function isSupabaseRestConfigured() {
  const url = process.env["SUPABASE_URL"]?.trim();
  const secret = process.env["SUPABASE_SECRET_KEY"]?.trim() || process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  return isValidSupabaseUrl(url) && Boolean(secret);
}
function getSupabaseAdmin() {
  const url = process.env["SUPABASE_URL"]?.trim();
  const secret = process.env["SUPABASE_SECRET_KEY"]?.trim() || process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim();
  if (!isValidSupabaseUrl(url) || !secret) return null;
  const cacheSignature = `${url}:${secret.slice(0, 8)}`;
  if (!cachedClient || cachedKey !== cacheSignature) {
    cachedClient = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
    cachedKey = cacheSignature;
  }
  return cachedClient;
}

// src/middleware/auth.ts
async function verifySupabaseToken(token) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error("SUPABASE_URL atau SUPABASE_SECRET_KEY belum terpasang di server.");
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }
  const meta = data.user.user_metadata;
  const name = typeof meta?.["full_name"] === "string" && meta["full_name"].trim() || typeof meta?.["name"] === "string" && meta["name"].trim() || null;
  const picture = typeof meta?.["avatar_url"] === "string" && meta["avatar_url"].trim() || typeof meta?.["picture"] === "string" && meta["picture"].trim() || null;
  return {
    uid: data.user.id,
    email: data.user.email ?? "",
    name,
    picture
  };
}
var requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Sesi tidak ditemukan. Silakan masuk terlebih dahulu." });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Token otentikasi kosong." });
    return;
  }
  try {
    const verified = await verifySupabaseToken(token);
    if (!verified) {
      res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan masuk ulang." });
      return;
    }
    req.user = verified;
    next();
  } catch (error) {
    console.error("Error verifying Supabase access token:", error);
    const msg = error instanceof Error ? error.message : "";
    if (msg.includes("SUPABASE_")) {
      res.status(503).json({
        error: "Autentikasi Supabase belum dikonfigurasi di server."
      });
      return;
    }
    res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan masuk ulang." });
  }
};
var optionalAuth = async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    next();
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const verified = await verifySupabaseToken(token);
    req.user = verified ?? void 0;
  } catch {
    req.user = void 0;
  }
  next();
};

// src/db/repository.ts
import crypto2 from "node:crypto";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";

// src/db/index.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  expenseSplits: () => expenseSplits,
  expenseSplitsRelations: () => expenseSplitsRelations,
  expenses: () => expenses,
  expensesRelations: () => expensesRelations,
  groupMembers: () => groupMembers,
  groupMembersRelations: () => groupMembersRelations,
  settlements: () => settlements,
  settlementsRelations: () => settlementsRelations,
  splitGroups: () => splitGroups,
  splitGroupsRelations: () => splitGroupsRelations,
  splitTypeEnum: () => splitTypeEnum,
  users: () => users,
  usersRelations: () => usersRelations
});
import { relations } from "drizzle-orm";
import {
  bigint,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique
} from "drizzle-orm/pg-core";
var splitTypeEnum = pgEnum("split_type", ["equal", "exact", "percent"]);
var users = pgTable("users", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash"),
  googleId: text("google_id").unique(),
  photoUrl: text("photo_url"),
  bankName: text("bank_name"),
  accountNumber: text("account_number"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var splitGroups = pgTable(
  "split_groups",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category").notNull().default("makan"),
    inviteCode: text("invite_code").notNull().unique(),
    createdBy: bigint("created_by", { mode: "number" }).references(() => users.id).notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [index("split_groups_created_by_idx").on(table.createdBy)]
);
var groupMembers = pgTable(
  "group_members",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint("group_id", { mode: "number" }).references(() => splitGroups.id, { onDelete: "cascade" }).notNull(),
    userId: bigint("user_id", { mode: "number" }).references(() => users.id, {
      onDelete: "set null"
    }),
    displayName: text("display_name").notNull(),
    paymentNote: text("payment_note"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    leftAt: timestamp("left_at", { withTimezone: true })
  },
  (table) => [
    unique("group_members_id_group_id_uq").on(table.id, table.groupId),
    index("group_members_user_idx").on(table.userId)
  ]
);
var expenses = pgTable(
  "expenses",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint("group_id", { mode: "number" }).references(() => splitGroups.id, { onDelete: "cascade" }).notNull(),
    paidBy: bigint("paid_by", { mode: "number" }).notNull(),
    createdBy: bigint("created_by", { mode: "number" }).references(() => users.id).notNull(),
    description: text("description").notNull(),
    category: text("category").notNull().default("Umum"),
    amount: bigint("amount", { mode: "number" }).notNull(),
    split: splitTypeEnum("split").notNull().default("equal"),
    expenseDate: date("expense_date").notNull(),
    notes: text("notes"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    unique("expenses_id_group_id_uq").on(table.id, table.groupId),
    foreignKey({
      columns: [table.paidBy, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: "expenses_paid_by_group_fk"
    }),
    index("expenses_paid_by_idx").on(table.paidBy)
  ]
);
var expenseSplits = pgTable(
  "expense_splits",
  {
    expenseId: bigint("expense_id", { mode: "number" }).notNull(),
    groupId: bigint("group_id", { mode: "number" }).notNull(),
    memberId: bigint("member_id", { mode: "number" }).notNull(),
    shareAmount: bigint("share_amount", { mode: "number" }).notNull(),
    percentage: real("percentage")
  },
  (table) => [
    primaryKey({ columns: [table.expenseId, table.memberId] }),
    foreignKey({
      columns: [table.expenseId, table.groupId],
      foreignColumns: [expenses.id, expenses.groupId],
      name: "expense_splits_expense_group_fk"
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.memberId, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: "expense_splits_member_group_fk"
    }),
    index("expense_splits_member_idx").on(table.memberId)
  ]
);
var settlements = pgTable(
  "settlements",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint("group_id", { mode: "number" }).references(() => splitGroups.id, { onDelete: "cascade" }).notNull(),
    fromMember: bigint("from_member", { mode: "number" }).notNull(),
    toMember: bigint("to_member", { mode: "number" }).notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    note: text("note"),
    settledAt: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    foreignKey({
      columns: [table.fromMember, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: "settlements_from_member_group_fk"
    }),
    foreignKey({
      columns: [table.toMember, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: "settlements_to_member_group_fk"
    }),
    index("settlements_group_idx").on(table.groupId)
  ]
);
var usersRelations = relations(users, ({ many }) => ({
  createdGroups: many(splitGroups),
  memberships: many(groupMembers),
  createdExpenses: many(expenses)
}));
var splitGroupsRelations = relations(splitGroups, ({ one, many }) => ({
  creator: one(users, {
    fields: [splitGroups.createdBy],
    references: [users.id]
  }),
  members: many(groupMembers),
  expenses: many(expenses),
  settlements: many(settlements)
}));
var groupMembersRelations = relations(groupMembers, ({ one, many }) => ({
  group: one(splitGroups, {
    fields: [groupMembers.groupId],
    references: [splitGroups.id]
  }),
  user: one(users, {
    fields: [groupMembers.userId],
    references: [users.id]
  }),
  paidExpenses: many(expenses),
  splits: many(expenseSplits)
}));
var expensesRelations = relations(expenses, ({ one, many }) => ({
  group: one(splitGroups, {
    fields: [expenses.groupId],
    references: [splitGroups.id]
  }),
  payer: one(groupMembers, {
    fields: [expenses.paidBy],
    references: [groupMembers.id]
  }),
  creator: one(users, {
    fields: [expenses.createdBy],
    references: [users.id]
  }),
  splits: many(expenseSplits)
}));
var expenseSplitsRelations = relations(expenseSplits, ({ one }) => ({
  expense: one(expenses, {
    fields: [expenseSplits.expenseId],
    references: [expenses.id]
  }),
  member: one(groupMembers, {
    fields: [expenseSplits.memberId],
    references: [groupMembers.id]
  })
}));
var settlementsRelations = relations(settlements, ({ one }) => ({
  group: one(splitGroups, {
    fields: [settlements.groupId],
    references: [splitGroups.id]
  }),
  from: one(groupMembers, {
    fields: [settlements.fromMember],
    references: [groupMembers.id]
  }),
  to: one(groupMembers, {
    fields: [settlements.toMember],
    references: [groupMembers.id]
  })
}));

// src/db/index.ts
function isValidPostgresUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:";
  } catch {
    return false;
  }
}
function getDatabaseConfigIssue() {
  const url = process.env["DATABASE_URL"]?.trim();
  if (!url) return "missing";
  if (!isValidPostgresUrl(url)) return "invalid_url";
  return null;
}
function isDatabaseConfigured() {
  return getDatabaseConfigIssue() === null;
}
function shouldUseSsl(connectionString) {
  const lower = connectionString.toLowerCase();
  if (lower.includes("localhost") || lower.includes("127.0.0.1")) {
    return false;
  }
  return true;
}
function getDb() {
  const connectionString = process.env["DATABASE_URL"]?.trim();
  if (!isValidPostgresUrl(connectionString)) {
    return null;
  }
  if (!global._postgresPool || global._postgresPoolUrl !== connectionString) {
    global._postgresPool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: 10,
      connectionTimeoutMillis: 15e3
    });
    global._postgresPoolUrl = connectionString;
    global._postgresPool.on("error", (err) => {
      console.error("Unexpected error on idle PostgreSQL pool client:", err);
    });
  }
  return drizzle(global._postgresPool, { schema: schema_exports });
}

// src/db/errors.ts
var RepositoryError = class extends Error {
  constructor(message, status = 500, options) {
    super(message, options);
    this.name = "RepositoryError";
    this.status = status;
  }
};
var DuplicateMemberNameError = class extends RepositoryError {
  constructor() {
    super("Nama anggota tersebut sudah ada di grup ini.", 409);
    this.name = "DuplicateMemberNameError";
  }
};
function extractPgCode(error, depth = 0) {
  if (depth > 4 || typeof error !== "object" || error === null) return null;
  if ("code" in error && typeof error.code === "string") {
    const c = error.code.trim();
    if (c) return c;
  }
  if ("cause" in error) {
    return extractPgCode(error.cause, depth + 1);
  }
  return null;
}
function extractMessage(error, depth = 0) {
  if (depth > 4 || typeof error !== "object" || error === null) return "";
  if ("message" in error && typeof error.message === "string") {
    const msg = error.message;
    if (msg) return msg;
  }
  if ("cause" in error) {
    return extractMessage(error.cause, depth + 1);
  }
  return "";
}
function extractDetails(error) {
  if (typeof error !== "object" || error === null) return "";
  if ("details" in error && typeof error.details === "string") {
    return error.details;
  }
  return "";
}
function mapDbError(error, fallbackMessage) {
  if (error instanceof RepositoryError) return error;
  const code = extractPgCode(error);
  const rawMsg = extractMessage(error).toLowerCase();
  const details = extractDetails(error).toLowerCase();
  const combined = `${rawMsg} ${details}`;
  if (code === "42P01" || code === "PGRST205") {
    return new RepositoryError(
      "Tabel belum tersedia di database Supabase. Silakan jalankan file supabase/schema.sql di Supabase SQL Editor.",
      500,
      { cause: error }
    );
  }
  if (code === "42703" || code === "PGRST204") {
    return new RepositoryError(
      "Kolom tabel di Supabase belum sesuai dengan versi aplikasi. Silakan jalankan ulang file supabase/schema.sql di Supabase SQL Editor.",
      500,
      { cause: error }
    );
  }
  if (code === "42883" || code === "PGRST202") {
    return new RepositoryError(
      "Fungsi RPC database belum tersedia di Supabase. Silakan jalankan ulang bagian terbaru file supabase/schema.sql di Supabase SQL Editor.",
      500,
      { cause: error }
    );
  }
  if (code === "42501" || combined.includes("permission denied") || combined.includes("row-level security")) {
    return new RepositoryError(
      "Izin akses tabel di Supabase ditolak (RLS/permission). Pastikan Anda memakai SUPABASE_SECRET_KEY (bukan publishable key) di server.",
      403,
      { cause: error }
    );
  }
  if (code === "28P01" || combined.includes("password authentication failed")) {
    return new RepositoryError(
      "Password koneksi database Supabase tidak valid. Periksa kembali nilai DATABASE_URL Anda.",
      500,
      { cause: error }
    );
  }
  if (code === "PGRST301" || code === "PGRST302" || combined.includes("invalid api key") || combined.includes("no api key") || combined.includes("secret api key") || combined.includes("forbidden") || combined.includes("jwt") || combined.includes("unauthorized")) {
    return new RepositoryError(
      "Kunci API Supabase tidak valid atau ditolak. Periksa kembali nilai SUPABASE_URL dan SUPABASE_SECRET_KEY di pengaturan server.",
      500,
      { cause: error }
    );
  }
  if (code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || combined.includes("timeout") || combined.includes("connection refused") || combined.includes("getaddrinfo") || combined.includes("fetch failed")) {
    return new RepositoryError(
      "Tidak dapat terhubung ke server Supabase. Periksa koneksi jaringan atau konfigurasi SUPABASE_URL / DATABASE_URL.",
      503,
      { cause: error }
    );
  }
  if (code === "23514" || code === "check_violation") {
    return new RepositoryError(
      "Data tidak memenuhi aturan validasi database. Periksa nominal dan rincian pembagian.",
      400,
      { cause: error }
    );
  }
  if (code === "23505") {
    return new RepositoryError(
      "Data yang sama sudah tercatat di database.",
      409,
      { cause: error }
    );
  }
  if (combined.includes("ssl")) {
    return new RepositoryError(
      "Koneksi SSL ke database Supabase gagal. Pastikan URI koneksi Supabase sudah benar.",
      500,
      { cause: error }
    );
  }
  const codeSuffix = code ? ` (kode: ${code})` : "";
  return new RepositoryError(`${fallbackMessage}${codeSuffix}`, 500, { cause: error });
}

// src/db/supabaseRestAdapter.ts
import crypto from "node:crypto";

// src/shared/debtSimplifier.ts
function formatRupiah(amount) {
  const abs = Math.round(Math.abs(amount));
  const formatted = new Intl.NumberFormat("id-ID").format(abs);
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}
function calculateEqualShares(totalAmount, memberIds) {
  const count = memberIds.length;
  if (count === 0) return [];
  const base = Math.floor(totalAmount / count);
  const remainder = totalAmount - base * count;
  const pct = Number((100 / count).toFixed(2));
  return memberIds.map((memberId, index2) => ({
    memberId,
    shareAmount: base + (index2 < remainder ? 1 : 0),
    percentage: pct
  }));
}
function calculatePercentageShares(totalAmount, entries) {
  if (entries.length === 0) return [];
  const totalPct = entries.reduce((sum, e) => sum + e.percentage, 0);
  if (totalPct <= 0) return [];
  const exactValues = entries.map((entry, idx) => {
    const raw = totalAmount * entry.percentage / 100;
    const floored = Math.floor(raw);
    return {
      idx,
      memberId: entry.memberId,
      percentage: entry.percentage,
      floored,
      fraction: raw - floored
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
    percentage: e.percentage
  }));
}
function computeDebtSummary(members, expenses2) {
  const memberMap = /* @__PURE__ */ new Map();
  const paidMap = /* @__PURE__ */ new Map();
  const owedMap = /* @__PURE__ */ new Map();
  for (const m of members) {
    memberMap.set(m.id, m);
    paidMap.set(m.id, 0);
    owedMap.set(m.id, 0);
  }
  const rawPairMatrix = /* @__PURE__ */ new Map();
  let totalExpense = 0;
  let totalSettlements = 0;
  for (const exp of expenses2) {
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
  const rawTransfers = [];
  const processedPairs = /* @__PURE__ */ new Set();
  for (const [key, forwardAmt] of rawPairMatrix.entries()) {
    const [fromStr, toStr] = key.split("->");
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
          toPaymentNote: toM.paymentNote ?? null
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
          toPaymentNote: toM.paymentNote ?? null
        });
      }
    }
  }
  rawTransfers.sort((a, b) => b.amount - a.amount);
  const balances = members.map((m) => {
    const totalPaid = paidMap.get(m.id) ?? 0;
    const totalOwed = owedMap.get(m.id) ?? 0;
    return {
      memberId: m.id,
      name: m.name,
      totalPaid,
      totalOwed,
      netBalance: totalPaid - totalOwed
    };
  });
  const creditors = balances.filter((b) => b.netBalance > 0).map((b) => ({ memberId: b.memberId, name: b.name, amount: b.netBalance }));
  const debtors = balances.filter((b) => b.netBalance < 0).map((b) => ({ memberId: b.memberId, name: b.name, amount: Math.abs(b.netBalance) }));
  const simplifiedTransfers = [];
  const steps = [];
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
      toPaymentNote: toMember?.paymentNote ?? null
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
      remainingTo: topCreditor.amount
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
    hasCircularSavings: savedTransferCount > 0
  };
}

// src/db/supabaseRestAdapter.ts
function toDbSplitType(method) {
  return method === "percentage" ? "percent" : method;
}
function fromDbSplitType(split) {
  if (split === "percent") return "percentage";
  if (split === "exact") return "exact";
  return "equal";
}
function generateInviteCode() {
  return crypto.randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase();
}
function buildDetail(g, memberRows, expenseRows, splitRows, settlementRows, currentUserId) {
  const nameMap = /* @__PURE__ */ new Map();
  const formattedMembers = memberRows.filter((m) => m.left_at === null).map((m) => {
    nameMap.set(Number(m.id), m.display_name);
    const isCreatorMember = m.user_id !== null && Number(m.user_id) === Number(g.created_by);
    return {
      id: Number(m.id),
      groupId: Number(m.group_id),
      userId: m.user_id !== null ? Number(m.user_id) : null,
      name: m.display_name,
      role: isCreatorMember ? "owner" : "member",
      paymentNote: m.payment_note,
      isCurrentUser: currentUserId !== null && Number(m.user_id) === Number(currentUserId)
    };
  });
  for (const m of memberRows) {
    if (!nameMap.has(Number(m.id))) nameMap.set(Number(m.id), m.display_name);
  }
  const splitsByExp = /* @__PURE__ */ new Map();
  for (const s of splitRows) {
    const key = Number(s.expense_id);
    const list = splitsByExp.get(key) ?? [];
    list.push(s);
    splitsByExp.set(key, list);
  }
  const expItems = expenseRows.map((e) => {
    const expId = Number(e.id);
    const expSplits = splitsByExp.get(expId) ?? [];
    return {
      id: expId,
      groupId: Number(e.group_id),
      paidByMemberId: Number(e.paid_by),
      paidByName: nameMap.get(Number(e.paid_by)) ?? "Anggota",
      title: e.description,
      category: e.category,
      amount: Number(e.amount),
      splitMethod: fromDbSplitType(e.split),
      expenseDate: String(e.expense_date).slice(0, 10),
      notes: e.notes,
      isSettlement: false,
      createdAt: e.created_at,
      splits: expSplits.map((s, idx) => ({
        id: expId * 1e3 + idx + 1,
        expenseId: expId,
        memberId: Number(s.member_id),
        shareAmount: Number(s.share_amount),
        percentage: s.percentage != null ? Number(s.percentage) : null
      }))
    };
  });
  const settleItems = settlementRows.map((st) => {
    const stId = Number(st.id);
    const fromId = Number(st.from_member);
    const toId = Number(st.to_member);
    const fromName = nameMap.get(fromId) ?? "Anggota";
    const toName = nameMap.get(toId) ?? "Anggota";
    const amt = Number(st.amount);
    return {
      id: -stId,
      groupId: Number(st.group_id),
      paidByMemberId: fromId,
      paidByName: fromName,
      title: `Pelunasan ${fromName} \u2192 ${toName}`,
      category: "Pelunasan",
      amount: amt,
      splitMethod: "exact",
      expenseDate: String(st.settled_at).slice(0, 10),
      notes: st.note,
      isSettlement: true,
      createdAt: st.settled_at,
      splits: [
        {
          id: -stId * 1e3 - 1,
          expenseId: -stId,
          memberId: toId,
          shareAmount: amt,
          percentage: null
        }
      ]
    };
  });
  const combined = [...expItems, ...settleItems].sort(
    (a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)
  );
  const isOwner = currentUserId !== null && Number(g.created_by) === Number(currentUserId);
  const isMember = currentUserId !== null && (isOwner || formattedMembers.some((m) => m.userId === Number(currentUserId)));
  return {
    id: Number(g.id),
    name: g.name,
    description: g.description,
    category: g.category,
    currency: "IDR",
    inviteCode: g.invite_code,
    isOwner,
    canEdit: isMember,
    isMember,
    members: formattedMembers,
    expenses: combined,
    summary: computeDebtSummary(formattedMembers, combined)
  };
}
async function sbUpsertUser(sb, uid, email, displayName, photoUrl) {
  const safeName = (displayName || email.split("@")[0] || "Pengguna").trim().slice(0, 80);
  const safeEmail = email.trim().toLowerCase();
  const { data: existing, error: selErr } = await sb.from("users").select("*").eq("google_id", uid).maybeSingle();
  if (selErr) {
    console.error("Supabase REST select user failed:", selErr);
    throw mapDbError(selErr, "Gagal membaca profil pengguna.");
  }
  if (existing) {
    const { data: updated, error: updErr } = await sb.from("users").update({ email: safeEmail, photo_url: photoUrl ?? existing.photo_url }).eq("id", existing.id).select().single();
    if (updErr || !updated) {
      console.error("Supabase REST update user failed:", updErr);
      throw mapDbError(updErr, "Gagal memperbarui profil pengguna.");
    }
    return {
      id: Number(updated.id),
      uid: updated.google_id ?? uid,
      email: updated.email,
      displayName: updated.name,
      photoUrl: updated.photo_url,
      bankName: updated.bank_name,
      accountNumber: updated.account_number
    };
  }
  const { data: existingByEmail } = await sb.from("users").select("*").ilike("email", safeEmail).maybeSingle();
  if (existingByEmail) {
    const { data: updated, error: updErr } = await sb.from("users").update({ google_id: uid, photo_url: photoUrl ?? existingByEmail.photo_url }).eq("id", existingByEmail.id).select().single();
    if (updErr || !updated) {
      console.error("Supabase REST relink user failed:", updErr);
      throw mapDbError(updErr, "Gagal menyinkronkan profil pengguna.");
    }
    return {
      id: Number(updated.id),
      uid: updated.google_id ?? uid,
      email: updated.email,
      displayName: updated.name,
      photoUrl: updated.photo_url,
      bankName: updated.bank_name,
      accountNumber: updated.account_number
    };
  }
  const { data: inserted, error: insErr } = await sb.from("users").insert({
    name: safeName,
    email: safeEmail,
    google_id: uid,
    photo_url: photoUrl ?? null
  }).select().single();
  if (insErr || !inserted) {
    console.error("Supabase REST insert user failed:", insErr);
    throw mapDbError(insErr, "Gagal membuat profil pengguna.");
  }
  return {
    id: Number(inserted.id),
    uid: inserted.google_id ?? uid,
    email: inserted.email,
    displayName: inserted.name,
    photoUrl: inserted.photo_url,
    bankName: inserted.bank_name,
    accountNumber: inserted.account_number
  };
}
async function sbUpdateUserProfile(sb, userId, input) {
  const { data, error } = await sb.from("users").update({
    name: input.displayName,
    bank_name: input.bankName,
    account_number: input.accountNumber
  }).eq("id", userId).select().single();
  if (error || !data) {
    console.error("Supabase REST updateUserProfile failed:", error);
    throw new Error("Gagal memperbarui profil.", { cause: error });
  }
  return {
    id: Number(data.id),
    uid: data.google_id ?? "",
    email: data.email,
    displayName: data.name,
    photoUrl: data.photo_url,
    bankName: data.bank_name,
    accountNumber: data.account_number
  };
}
async function sbListUserGroups(sb, userId) {
  const [{ data: memRows, error: mErr }, { data: ownRows, error: oErr }] = await Promise.all([
    sb.from("group_members").select("group_id").eq("user_id", userId).is("left_at", null),
    sb.from("split_groups").select("id").eq("created_by", userId).is("archived_at", null)
  ]);
  if (mErr || oErr) {
    console.error("Supabase REST list memberships failed:", mErr ?? oErr);
    throw new Error("Gagal memuat daftar grup.", { cause: mErr ?? oErr });
  }
  const ids = Array.from(
    /* @__PURE__ */ new Set([
      ...(memRows ?? []).map((r) => Number(r.group_id)),
      ...(ownRows ?? []).map((r) => Number(r.id))
    ])
  );
  if (ids.length === 0) return [];
  const [{ data: gRows }, { data: allMembers }, { data: allExpenses }, { data: allSettlements }] = await Promise.all([
    sb.from("split_groups").select("*").in("id", ids).is("archived_at", null).order("updated_at", { ascending: false }),
    sb.from("group_members").select("*").in("group_id", ids),
    sb.from("expenses").select("*").in("group_id", ids).is("deleted_at", null),
    sb.from("settlements").select("*").in("group_id", ids)
  ]);
  const expIds = (allExpenses ?? []).map((e) => Number(e.id));
  const { data: allSplits } = expIds.length ? await sb.from("expense_splits").select("*").in("expense_id", expIds) : { data: [] };
  return (gRows ?? []).map((g) => {
    const gId = Number(g.id);
    const gm = (allMembers ?? []).filter((m) => Number(m.group_id) === gId);
    const ge = (allExpenses ?? []).filter((e) => Number(e.group_id) === gId);
    const expSet = new Set(ge.map((e) => Number(e.id)));
    const gs = (allSplits ?? []).filter((s) => expSet.has(Number(s.expense_id)));
    const gst = (allSettlements ?? []).filter((st) => Number(st.group_id) === gId);
    const detail = buildDetail(g, gm, ge, gs, gst, userId);
    const myMember = detail.members.find((m) => m.userId === userId);
    const myBal = myMember ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0 : 0;
    return {
      id: gId,
      name: g.name,
      description: g.description,
      category: g.category,
      currency: "IDR",
      inviteCode: g.invite_code,
      memberCount: detail.members.length,
      expenseCount: ge.length,
      totalExpense: detail.summary.totalExpense,
      myNetBalance: myBal,
      isOwner: Number(g.created_by) === userId,
      updatedAt: g.updated_at
    };
  });
}
async function sbGetGroupDetailById(sb, groupId, currentUserId) {
  const { data: g, error } = await sb.from("split_groups").select("*").eq("id", groupId).is("archived_at", null).maybeSingle();
  if (error) {
    console.error("Supabase REST getGroupDetail failed:", error);
    throw mapDbError(error, "Gagal memuat detail grup.");
  }
  if (!g) return null;
  const [{ data: gm }, { data: ge }, { data: gst }] = await Promise.all([
    sb.from("group_members").select("*").eq("group_id", groupId),
    sb.from("expenses").select("*").eq("group_id", groupId).is("deleted_at", null).order("expense_date", { ascending: false }),
    sb.from("settlements").select("*").eq("group_id", groupId).order("settled_at", { ascending: false })
  ]);
  const expIds = (ge ?? []).map((e) => Number(e.id));
  const { data: gs } = expIds.length ? await sb.from("expense_splits").select("*").in("expense_id", expIds) : { data: [] };
  return buildDetail(g, gm ?? [], ge ?? [], gs ?? [], gst ?? [], currentUserId);
}
async function sbGetGroupDetailByInviteCode(sb, inviteCode, currentUserId) {
  const { data: g, error } = await sb.from("split_groups").select("id").eq("invite_code", inviteCode).is("archived_at", null).maybeSingle();
  if (error) {
    console.error("Supabase REST getGroupByInviteCode failed:", error);
    throw mapDbError(error, "Gagal memuat grup dari link undangan.");
  }
  if (!g) return null;
  return sbGetGroupDetailById(sb, Number(g.id), currentUserId);
}
async function sbCreateGroup(sb, owner, input) {
  const inviteCode = generateInviteCode();
  const ownerNote = owner.bankName && owner.accountNumber ? `${owner.bankName} ${owner.accountNumber}` : null;
  const { data: newGroup, error: gErr } = await sb.from("split_groups").insert({
    name: input.name,
    description: input.description ?? null,
    category: input.category,
    invite_code: inviteCode,
    created_by: owner.id
  }).select().single();
  if (gErr || !newGroup) {
    console.error("Supabase REST createGroup failed:", gErr);
    throw mapDbError(gErr, "Gagal membuat grup baru.");
  }
  const seen = /* @__PURE__ */ new Set([owner.displayName.trim().toLowerCase()]);
  const extras = [];
  for (const raw of input.memberNames) {
    const t = raw.trim();
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    extras.push(t);
  }
  const { error: mErr } = await sb.from("group_members").insert([
    {
      group_id: Number(newGroup.id),
      user_id: owner.id,
      display_name: owner.displayName,
      payment_note: ownerNote
    },
    ...extras.map((displayName) => ({
      group_id: Number(newGroup.id),
      user_id: null,
      display_name: displayName,
      payment_note: null
    }))
  ]);
  if (mErr) {
    console.error("Supabase REST insert initial members failed:", mErr);
    await sb.from("split_groups").delete().eq("id", newGroup.id);
    throw mapDbError(mErr, "Gagal menambahkan anggota awal grup.");
  }
  const detail = await sbGetGroupDetailById(sb, Number(newGroup.id), owner.id);
  if (!detail) throw new Error("Grup gagal dimuat.");
  return detail;
}
async function sbJoinGroupByInviteCode(sb, inviteCode, user, claimMemberId) {
  const detail = await sbGetGroupDetailByInviteCode(sb, inviteCode, user.id);
  if (!detail) return null;
  if (detail.isMember) return detail;
  const note = user.bankName && user.accountNumber ? `${user.bankName} ${user.accountNumber}` : null;
  if (claimMemberId) {
    const target = detail.members.find((m) => m.id === claimMemberId && m.userId === null);
    if (target) {
      await sb.from("group_members").update({ user_id: user.id, payment_note: target.paymentNote ?? note }).eq("id", target.id);
      return sbGetGroupDetailById(sb, detail.id, user.id);
    }
  }
  const lowerExisting = new Set(detail.members.map((m) => m.name.toLowerCase()));
  let uniqueName = user.displayName;
  if (lowerExisting.has(uniqueName.toLowerCase())) {
    uniqueName = `${user.displayName} (${user.email.split("@")[0].slice(0, 6)})`;
  }
  await sb.from("group_members").insert({
    group_id: detail.id,
    user_id: user.id,
    display_name: uniqueName,
    payment_note: note
  });
  return sbGetGroupDetailById(sb, detail.id, user.id);
}
async function sbAddMember(sb, groupId, name, paymentNote, DuplicateErrorCtor) {
  const { data, error } = await sb.from("group_members").insert({ group_id: groupId, user_id: null, display_name: name, payment_note: paymentNote }).select().single();
  if (error) {
    if (error.code === "23505") throw new DuplicateErrorCtor();
    console.error("Supabase REST addMember failed:", error);
    throw new Error("Gagal menambahkan anggota.", { cause: error });
  }
  await sb.from("split_groups").update({ updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", groupId);
  return {
    id: Number(data.id),
    groupId: Number(data.group_id),
    userId: null,
    name: data.display_name,
    role: "member",
    paymentNote: data.payment_note
  };
}
async function sbUpdateMember(sb, groupId, memberId, name, paymentNote, DuplicateErrorCtor) {
  const { data, error } = await sb.from("group_members").update({ display_name: name, payment_note: paymentNote }).eq("id", memberId).eq("group_id", groupId).select().maybeSingle();
  if (error) {
    if (error.code === "23505") throw new DuplicateErrorCtor();
    console.error("Supabase REST updateMember failed:", error);
    throw new Error("Gagal memperbarui anggota.", { cause: error });
  }
  if (!data) return null;
  return {
    id: Number(data.id),
    groupId: Number(data.group_id),
    userId: data.user_id !== null ? Number(data.user_id) : null,
    name: data.display_name,
    role: "member",
    paymentNote: data.payment_note
  };
}
async function sbDeleteMember(sb, groupId, memberId) {
  const [{ data: groupRow }, { data: member }] = await Promise.all([
    sb.from("split_groups").select("created_by").eq("id", groupId).maybeSingle(),
    sb.from("group_members").select("*").eq("id", memberId).eq("group_id", groupId).maybeSingle()
  ]);
  if (!member) return "not_found";
  if (groupRow && member.user_id !== null && Number(member.user_id) === Number(groupRow.created_by)) {
    return "is_owner";
  }
  const [{ data: eRef }, { data: sRef }, { data: stRef }] = await Promise.all([
    sb.from("expenses").select("id").eq("paid_by", memberId).limit(1),
    sb.from("expense_splits").select("member_id").eq("member_id", memberId).limit(1),
    sb.from("settlements").select("id").or(`from_member.eq.${memberId},to_member.eq.${memberId}`).limit(1)
  ]);
  if (eRef && eRef.length > 0 || sRef && sRef.length > 0 || stRef && stRef.length > 0) {
    return "in_use";
  }
  await sb.from("group_members").delete().eq("id", memberId);
  return "deleted";
}
async function sbCreateExpense(sb, groupId, userId, input) {
  const { data, error } = await sb.rpc("create_expense_with_splits", {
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
      percentage: s.percentage
    }))
  });
  if (error) {
    console.error("Supabase REST rpc create_expense_with_splits failed:", error);
    throw mapDbError(error, "Gagal menyimpan pengeluaran.");
  }
  return Number(data);
}
async function sbUpdateExpense(sb, groupId, expenseId, input) {
  const { data, error } = await sb.rpc("update_expense_with_splits", {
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
      percentage: s.percentage
    }))
  });
  if (error) {
    console.error("Supabase REST rpc update_expense_with_splits failed:", error);
    throw mapDbError(error, "Gagal memperbarui pengeluaran.");
  }
  return Boolean(data);
}
async function sbDeleteExpense(sb, groupId, expenseId) {
  const { data, error } = await sb.from("expenses").update({ deleted_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", expenseId).eq("group_id", groupId).is("deleted_at", null).select("id");
  if (error) {
    console.error("Supabase REST deleteExpense failed:", error);
    throw new Error("Gagal menghapus pengeluaran.", { cause: error });
  }
  if (!data || data.length === 0) return false;
  await sb.from("split_groups").update({ updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", groupId);
  return true;
}
async function sbCreateSettlement(sb, groupId, input) {
  const { data, error } = await sb.from("settlements").insert({
    group_id: groupId,
    from_member: input.fromMemberId,
    to_member: input.toMemberId,
    amount: input.amount,
    note: input.note ?? null
  }).select("id").single();
  if (error || !data) {
    console.error("Supabase REST createSettlement failed:", error);
    throw new Error("Gagal mencatat pelunasan.", { cause: error });
  }
  await sb.from("split_groups").update({ updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", groupId);
  return Number(data.id);
}
async function sbDeleteSettlement(sb, groupId, settlementId) {
  const { data, error } = await sb.from("settlements").delete().eq("id", settlementId).eq("group_id", groupId).select("id");
  if (error) {
    console.error("Supabase REST deleteSettlement failed:", error);
    throw new Error("Gagal menghapus pelunasan.", { cause: error });
  }
  return Boolean(data && data.length > 0);
}
async function sbDeleteGroup(sb, groupId) {
  const { data, error } = await sb.from("split_groups").update({ archived_at: (/* @__PURE__ */ new Date()).toISOString(), updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", groupId).is("archived_at", null).select("id");
  if (error) {
    console.error("Supabase REST deleteGroup failed:", error);
    throw new Error("Gagal menghapus grup.", { cause: error });
  }
  return Boolean(data && data.length > 0);
}

// src/db/repository.ts
function toDbSplitType2(method) {
  if (method === "percentage") return "percent";
  return method;
}
function fromDbSplitType2(split) {
  if (split === "percent") return "percentage";
  if (split === "exact") return "exact";
  return "equal";
}
function generateInviteCode2() {
  return crypto2.randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase();
}
function isPgErrorCode(error, code) {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === code) return true;
  if ("cause" in error) return isPgErrorCode(error.cause, code);
  return false;
}
var mem = {
  nextId: 1,
  users: /* @__PURE__ */ new Map(),
  groups: /* @__PURE__ */ new Map(),
  members: /* @__PURE__ */ new Map(),
  expenses: /* @__PURE__ */ new Map(),
  splits: [],
  settlements: /* @__PURE__ */ new Map()
};
function nextMemId() {
  return mem.nextId++;
}
function buildGroupDetailFromRecords(groupRow, memberRows, expenseRows, splitRows, settlementRows, currentUserId) {
  const memberNameMap = /* @__PURE__ */ new Map();
  const formattedMembers = memberRows.filter((m) => m.leftAt === null).map((m) => {
    memberNameMap.set(m.id, m.displayName);
    const isCreatorMember = m.userId !== null && Number(m.userId) === Number(groupRow.createdBy);
    return {
      id: Number(m.id),
      groupId: Number(m.groupId),
      userId: m.userId !== null ? Number(m.userId) : null,
      name: m.displayName,
      role: isCreatorMember ? "owner" : "member",
      paymentNote: m.paymentNote,
      isCurrentUser: currentUserId !== null && Number(m.userId) === Number(currentUserId)
    };
  });
  for (const m of memberRows) {
    if (!memberNameMap.has(Number(m.id))) {
      memberNameMap.set(Number(m.id), m.displayName);
    }
  }
  const splitsByExpense = /* @__PURE__ */ new Map();
  for (const s of splitRows) {
    const key = Number(s.expenseId);
    const arr = splitsByExpense.get(key) ?? [];
    arr.push(s);
    splitsByExpense.set(key, arr);
  }
  const regularExpenses = expenseRows.map((e) => {
    const expId = Number(e.id);
    const expSplits = splitsByExpense.get(expId) ?? [];
    return {
      id: expId,
      groupId: Number(e.groupId),
      paidByMemberId: Number(e.paidBy),
      paidByName: memberNameMap.get(Number(e.paidBy)) ?? "Anggota",
      title: e.description,
      category: e.category,
      amount: Number(e.amount),
      splitMethod: fromDbSplitType2(e.split),
      expenseDate: String(e.expenseDate).slice(0, 10),
      notes: e.notes,
      isSettlement: false,
      createdAt: e.createdAt.toISOString(),
      splits: expSplits.map((s, idx) => ({
        id: expId * 1e3 + idx + 1,
        expenseId: expId,
        memberId: Number(s.memberId),
        shareAmount: Number(s.shareAmount),
        percentage: s.percentage != null ? Number(s.percentage) : null
      }))
    };
  });
  const settlementItems = settlementRows.map((st) => {
    const stId = Number(st.id);
    const fromId = Number(st.fromMember);
    const toId = Number(st.toMember);
    const fromName = memberNameMap.get(fromId) ?? "Anggota";
    const toName = memberNameMap.get(toId) ?? "Anggota";
    const amt = Number(st.amount);
    return {
      id: -stId,
      groupId: Number(st.groupId),
      paidByMemberId: fromId,
      paidByName: fromName,
      title: `Pelunasan ${fromName} \u2192 ${toName}`,
      category: "Pelunasan",
      amount: amt,
      splitMethod: "exact",
      expenseDate: st.settledAt.toISOString().slice(0, 10),
      notes: st.note,
      isSettlement: true,
      createdAt: st.settledAt.toISOString(),
      splits: [
        {
          id: -stId * 1e3 - 1,
          expenseId: -stId,
          memberId: toId,
          shareAmount: amt,
          percentage: null
        }
      ]
    };
  });
  const combined = [...regularExpenses, ...settlementItems].sort(
    (a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)
  );
  const isOwner = currentUserId !== null && Number(groupRow.createdBy) === Number(currentUserId);
  const isMember = currentUserId !== null && (isOwner || formattedMembers.some((m) => m.userId === Number(currentUserId)));
  return {
    id: Number(groupRow.id),
    name: groupRow.name,
    description: groupRow.description,
    category: groupRow.category,
    currency: "IDR",
    inviteCode: groupRow.inviteCode,
    isOwner,
    canEdit: isMember,
    isMember,
    members: formattedMembers,
    expenses: combined,
    summary: computeDebtSummary(formattedMembers, combined)
  };
}
async function upsertUser(uid, email, displayName, photoUrl) {
  const safeName = (displayName || email.split("@")[0] || "Pengguna").trim().slice(0, 80);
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
        const [updated] = await db.update(users).set({
          email: safeEmail,
          photoUrl: photoUrl ?? existingByUid[0].photoUrl
        }).where(eq(users.id, existingByUid[0].id)).returning();
        return {
          id: Number(updated.id),
          uid: updated.googleId ?? uid,
          email: updated.email,
          displayName: updated.name,
          photoUrl: updated.photoUrl,
          bankName: updated.bankName,
          accountNumber: updated.accountNumber
        };
      }
      const existingByEmail = await db.select().from(users).where(eq(users.email, safeEmail)).limit(1);
      if (existingByEmail.length > 0) {
        const [updated] = await db.update(users).set({
          googleId: uid,
          photoUrl: photoUrl ?? existingByEmail[0].photoUrl
        }).where(eq(users.id, existingByEmail[0].id)).returning();
        return {
          id: Number(updated.id),
          uid: updated.googleId ?? uid,
          email: updated.email,
          displayName: updated.name,
          photoUrl: updated.photoUrl,
          bankName: updated.bankName,
          accountNumber: updated.accountNumber
        };
      }
      const [inserted] = await db.insert(users).values({
        name: safeName,
        email: safeEmail,
        googleId: uid,
        photoUrl: photoUrl ?? null
      }).onConflictDoUpdate({
        target: users.googleId,
        set: { email: safeEmail }
      }).returning();
      return {
        id: Number(inserted.id),
        uid: inserted.googleId ?? uid,
        email: inserted.email,
        displayName: inserted.name,
        photoUrl: inserted.photoUrl,
        bankName: inserted.bankName,
        accountNumber: inserted.accountNumber
      };
    } catch (error) {
      console.error("Supabase user upsert error:", error);
      throw mapDbError(error, "Gagal menyinkronkan profil pengguna.");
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
        accountNumber: u.accountNumber
      };
    }
  }
  const id = nextMemId();
  const created = {
    id,
    uid,
    email: safeEmail,
    displayName: safeName,
    photoUrl: photoUrl ?? null,
    bankName: null,
    accountNumber: null,
    createdAt: /* @__PURE__ */ new Date()
  };
  mem.users.set(id, created);
  return {
    id: created.id,
    uid: created.uid,
    email: created.email,
    displayName: created.displayName,
    photoUrl: created.photoUrl,
    bankName: created.bankName,
    accountNumber: created.accountNumber
  };
}
async function updateUserProfile(userId, input) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateUserProfile(sb, userId, input);
  }
  if (db) {
    try {
      const [updated] = await db.update(users).set({
        name: input.displayName,
        bankName: input.bankName,
        accountNumber: input.accountNumber
      }).where(eq(users.id, userId)).returning();
      if (!updated) throw new Error("Pengguna tidak ditemukan.");
      return {
        id: Number(updated.id),
        uid: updated.googleId ?? "",
        email: updated.email,
        displayName: updated.name,
        photoUrl: updated.photoUrl,
        bankName: updated.bankName,
        accountNumber: updated.accountNumber
      };
    } catch (error) {
      console.error("Supabase updateUserProfile error:", error);
      throw mapDbError(error, "Gagal memperbarui profil.");
    }
  }
  const u = mem.users.get(userId);
  if (!u) throw new Error("Pengguna tidak ditemukan.");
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
    accountNumber: u.accountNumber
  };
}
async function listUserGroups(userId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbListUserGroups(sb, userId);
  }
  if (db) {
    try {
      const memberships = await db.select({ groupId: groupMembers.groupId }).from(groupMembers).where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)));
      const ownedRows = await db.select({ id: splitGroups.id }).from(splitGroups).where(and(eq(splitGroups.createdBy, userId), isNull(splitGroups.archivedAt)));
      const groupIdSet = /* @__PURE__ */ new Set([
        ...memberships.map((m) => Number(m.groupId)),
        ...ownedRows.map((g) => Number(g.id))
      ]);
      if (groupIdSet.size === 0) return [];
      const ids = Array.from(groupIdSet);
      const groupRows = await db.select().from(splitGroups).where(and(inArray(splitGroups.id, ids), isNull(splitGroups.archivedAt))).orderBy(desc(splitGroups.updatedAt));
      const memberRows = await db.select().from(groupMembers).where(inArray(groupMembers.groupId, ids));
      const expenseRows = await db.select().from(expenses).where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt)));
      const expIds = expenseRows.map((e) => Number(e.id));
      const splitRows = expIds.length ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds)) : [];
      const settlementRows = await db.select().from(settlements).where(inArray(settlements.groupId, ids));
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
          userId
        );
        const myMember = detail.members.find((m) => m.userId === userId);
        const myBal = myMember ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0 : 0;
        return {
          id: gId,
          name: g.name,
          description: g.description,
          category: g.category,
          currency: "IDR",
          inviteCode: g.inviteCode,
          memberCount: detail.members.length,
          expenseCount: gExpenses.length,
          totalExpense: detail.summary.totalExpense,
          myNetBalance: myBal,
          isOwner: Number(g.createdBy) === userId,
          updatedAt: g.updatedAt.toISOString()
        };
      });
    } catch (error) {
      console.error("Supabase listUserGroups error:", error);
      throw mapDbError(error, "Gagal memuat daftar grup.");
    }
  }
  const results = [];
  for (const g of mem.groups.values()) {
    if (g.archivedAt !== null) continue;
    const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
    const isRelated = g.createdBy === userId || gMembers.some((m) => m.userId === userId && m.leftAt === null);
    if (!isRelated) continue;
    const gExpenses = Array.from(mem.expenses.values()).filter(
      (e) => e.groupId === g.id && e.deletedAt === null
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
      userId
    );
    const myMember = detail.members.find((m) => m.userId === userId);
    const myBal = myMember ? detail.summary.balances.find((b) => b.memberId === myMember.id)?.netBalance ?? 0 : 0;
    results.push({
      id: g.id,
      name: g.name,
      description: g.description,
      category: g.category,
      currency: "IDR",
      inviteCode: g.inviteCode,
      memberCount: detail.members.length,
      expenseCount: gExpenses.length,
      totalExpense: detail.summary.totalExpense,
      myNetBalance: myBal,
      isOwner: g.createdBy === userId,
      updatedAt: g.updatedAt.toISOString()
    });
  }
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
async function createGroup(owner, input) {
  const inviteCode = generateInviteCode2();
  const ownerNote = owner.bankName && owner.accountNumber ? `${owner.bankName} ${owner.accountNumber}` : null;
  const seenLower = /* @__PURE__ */ new Set([owner.displayName.trim().toLowerCase()]);
  const cleanedExtras = [];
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
        const [newGroup] = await tx.insert(splitGroups).values({
          name: input.name,
          description: input.description ?? null,
          category: input.category,
          inviteCode,
          createdBy: owner.id
        }).returning();
        await tx.insert(groupMembers).values([
          {
            groupId: Number(newGroup.id),
            userId: owner.id,
            displayName: owner.displayName,
            paymentNote: ownerNote
          },
          ...cleanedExtras.map((displayName) => ({
            groupId: Number(newGroup.id),
            userId: null,
            displayName,
            paymentNote: null
          }))
        ]);
        return Number(newGroup.id);
      });
      const detail2 = await getGroupDetailById(createdId, owner.id);
      if (!detail2) throw new Error("Grup gagal dimuat setelah dibuat.");
      return detail2;
    } catch (error) {
      console.error("Supabase createGroup error:", error);
      throw mapDbError(error, "Gagal membuat grup baru.");
    }
  }
  const now = /* @__PURE__ */ new Date();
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
    updatedAt: now
  });
  const ownerMemberId = nextMemId();
  mem.members.set(ownerMemberId, {
    id: ownerMemberId,
    groupId,
    userId: owner.id,
    displayName: owner.displayName,
    paymentNote: ownerNote,
    joinedAt: now,
    leftAt: null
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
      leftAt: null
    });
  }
  const detail = await getGroupDetailById(groupId, owner.id);
  if (!detail) throw new Error("Grup gagal dimuat setelah dibuat.");
  return detail;
}
async function getGroupDetailById(groupId, currentUserId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbGetGroupDetailById(sb, groupId, currentUserId);
  }
  if (db) {
    try {
      const [g2] = await db.select().from(splitGroups).where(and(eq(splitGroups.id, groupId), isNull(splitGroups.archivedAt))).limit(1);
      if (!g2) return null;
      const gMembers2 = await db.select().from(groupMembers).where(eq(groupMembers.groupId, Number(g2.id)));
      const gExpenses2 = await db.select().from(expenses).where(and(eq(expenses.groupId, Number(g2.id)), isNull(expenses.deletedAt))).orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
      const expIds = gExpenses2.map((e) => Number(e.id));
      const gSplits2 = expIds.length ? await db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, expIds)) : [];
      const gSettlements2 = await db.select().from(settlements).where(eq(settlements.groupId, Number(g2.id))).orderBy(desc(settlements.settledAt));
      return buildGroupDetailFromRecords(
        g2,
        gMembers2,
        gExpenses2,
        gSplits2,
        gSettlements2,
        currentUserId
      );
    } catch (error) {
      console.error("Supabase getGroupDetailById error:", error);
      throw mapDbError(error, "Gagal memuat detail grup.");
    }
  }
  const g = mem.groups.get(groupId);
  if (!g || g.archivedAt !== null) return null;
  const gMembers = Array.from(mem.members.values()).filter((m) => m.groupId === g.id);
  const gExpenses = Array.from(mem.expenses.values()).filter((e) => e.groupId === g.id && e.deletedAt === null).sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id);
  const gExpIdSet = new Set(gExpenses.map((e) => e.id));
  const gSplits = mem.splits.filter((s) => gExpIdSet.has(s.expenseId));
  const gSettlements = Array.from(mem.settlements.values()).filter((s) => s.groupId === g.id).sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime());
  return buildGroupDetailFromRecords(g, gMembers, gExpenses, gSplits, gSettlements, currentUserId);
}
async function getGroupDetailByInviteCode(inviteCode, currentUserId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbGetGroupDetailByInviteCode(sb, inviteCode, currentUserId);
  }
  if (db) {
    try {
      const [g] = await db.select({ id: splitGroups.id }).from(splitGroups).where(and(eq(splitGroups.inviteCode, inviteCode), isNull(splitGroups.archivedAt))).limit(1);
      if (!g) return null;
      return await getGroupDetailById(Number(g.id), currentUserId);
    } catch (error) {
      console.error("Supabase getGroupDetailByInviteCode error:", error);
      throw mapDbError(error, "Gagal memuat grup dari link undangan.");
    }
  }
  for (const g of mem.groups.values()) {
    if (g.inviteCode === inviteCode && g.archivedAt === null) {
      return getGroupDetailById(g.id, currentUserId);
    }
  }
  return null;
}
async function joinGroupByInviteCode(inviteCode, user, claimMemberId) {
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
          const [target] = await tx.select().from(groupMembers).where(and(eq(groupMembers.id, claimMemberId), eq(groupMembers.groupId, detail.id))).limit(1);
          if (target && target.userId === null && target.leftAt === null) {
            await tx.update(groupMembers).set({ userId: user.id, paymentNote: target.paymentNote ?? note }).where(eq(groupMembers.id, Number(target.id)));
            return;
          }
        }
        const lowerExisting = new Set(detail.members.map((m) => m.name.toLowerCase()));
        let uniqueName = user.displayName;
        if (lowerExisting.has(uniqueName.toLowerCase())) {
          uniqueName = `${user.displayName} (${user.email.split("@")[0].slice(0, 6)})`;
        }
        await tx.insert(groupMembers).values({
          groupId: detail.id,
          userId: user.id,
          displayName: uniqueName,
          paymentNote: note
        });
      });
      return await getGroupDetailById(detail.id, user.id);
    } catch (error) {
      console.error("Supabase joinGroup error:", error);
      throw mapDbError(error, "Gagal bergabung ke grup.");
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
    joinedAt: /* @__PURE__ */ new Date(),
    leftAt: null
  });
  return getGroupDetailById(detail.id, user.id);
}
async function addMemberToGroup(groupId, name, paymentNote) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbAddMember(sb, groupId, name, paymentNote, DuplicateMemberNameError);
  }
  if (db) {
    try {
      const [inserted] = await db.insert(groupMembers).values({
        groupId,
        userId: null,
        displayName: name,
        paymentNote
      }).returning();
      await db.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
      return {
        id: Number(inserted.id),
        groupId: Number(inserted.groupId),
        userId: inserted.userId !== null ? Number(inserted.userId) : null,
        name: inserted.displayName,
        role: "member",
        paymentNote: inserted.paymentNote
      };
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw new DuplicateMemberNameError();
      }
      console.error("Supabase addMember error:", error);
      throw mapDbError(error, "Gagal menambahkan anggota.");
    }
  }
  const dup = Array.from(mem.members.values()).some(
    (m) => m.groupId === groupId && m.displayName.toLowerCase() === name.toLowerCase()
  );
  if (dup) throw new DuplicateMemberNameError();
  const id = nextMemId();
  const created = {
    id,
    groupId,
    userId: null,
    displayName: name,
    paymentNote,
    joinedAt: /* @__PURE__ */ new Date(),
    leftAt: null
  };
  mem.members.set(id, created);
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return {
    id: created.id,
    groupId: created.groupId,
    userId: created.userId,
    name: created.displayName,
    role: "member",
    paymentNote: created.paymentNote
  };
}
async function updateMemberInGroup(groupId, memberId, name, paymentNote) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateMember(sb, groupId, memberId, name, paymentNote, DuplicateMemberNameError);
  }
  if (db) {
    try {
      const [updated] = await db.update(groupMembers).set({ displayName: name, paymentNote }).where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId))).returning();
      if (!updated) return null;
      return {
        id: Number(updated.id),
        groupId: Number(updated.groupId),
        userId: updated.userId !== null ? Number(updated.userId) : null,
        name: updated.displayName,
        role: "member",
        paymentNote: updated.paymentNote
      };
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw new DuplicateMemberNameError();
      }
      console.error("Supabase updateMember error:", error);
      throw mapDbError(error, "Gagal memperbarui data anggota.");
    }
  }
  const m = mem.members.get(memberId);
  if (!m || m.groupId !== groupId) return null;
  const dup = Array.from(mem.members.values()).some(
    (other) => other.groupId === groupId && other.id !== memberId && other.displayName.toLowerCase() === name.toLowerCase()
  );
  if (dup) throw new DuplicateMemberNameError();
  m.displayName = name;
  m.paymentNote = paymentNote;
  return {
    id: m.id,
    groupId: m.groupId,
    userId: m.userId,
    name: m.displayName,
    role: "member",
    paymentNote: m.paymentNote
  };
}
async function deleteMemberFromGroup(groupId, memberId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteMember(sb, groupId, memberId);
  }
  if (db) {
    try {
      const [groupRow] = await db.select({ createdBy: splitGroups.createdBy }).from(splitGroups).where(eq(splitGroups.id, groupId)).limit(1);
      const [member2] = await db.select().from(groupMembers).where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, groupId))).limit(1);
      if (!member2) return "not_found";
      if (groupRow && member2.userId !== null && Number(member2.userId) === Number(groupRow.createdBy)) {
        return "is_owner";
      }
      const [paidRef] = await db.select({ id: expenses.id }).from(expenses).where(eq(expenses.paidBy, memberId)).limit(1);
      const [splitRef] = await db.select({ memberId: expenseSplits.memberId }).from(expenseSplits).where(eq(expenseSplits.memberId, memberId)).limit(1);
      const [settleRef] = await db.select({ id: settlements.id }).from(settlements).where(or(eq(settlements.fromMember, memberId), eq(settlements.toMember, memberId))).limit(1);
      if (paidRef || splitRef || settleRef) return "in_use";
      await db.delete(groupMembers).where(eq(groupMembers.id, memberId));
      return "deleted";
    } catch (error) {
      console.error("Supabase deleteMember error:", error);
      throw new Error("Gagal menghapus anggota.", { cause: error });
    }
  }
  const g = mem.groups.get(groupId);
  const member = mem.members.get(memberId);
  if (!member || member.groupId !== groupId) return "not_found";
  if (g && member.userId === g.createdBy) return "is_owner";
  const usedAsPayer = Array.from(mem.expenses.values()).some((e) => e.paidBy === memberId);
  const usedInSplit = mem.splits.some((s) => s.memberId === memberId);
  const usedInSettlement = Array.from(mem.settlements.values()).some(
    (s) => s.fromMember === memberId || s.toMember === memberId
  );
  if (usedAsPayer || usedInSplit || usedInSettlement) return "in_use";
  mem.members.delete(memberId);
  return "deleted";
}
async function createExpenseInGroup(groupId, userId, input) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbCreateExpense(sb, groupId, userId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [inserted] = await tx.insert(expenses).values({
          groupId,
          paidBy: input.paidByMemberId,
          createdBy: userId,
          description: input.title,
          category: input.category,
          amount: input.amount,
          split: toDbSplitType2(input.splitMethod),
          expenseDate: input.expenseDate,
          notes: input.notes ?? null
        }).returning();
        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId: Number(inserted.id),
            groupId,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage
          }))
        );
        await tx.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
        return Number(inserted.id);
      });
    } catch (error) {
      console.error("Supabase createExpense error:", error);
      throw mapDbError(error, "Gagal menyimpan pengeluaran.");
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
    split: toDbSplitType2(input.splitMethod),
    expenseDate: input.expenseDate,
    notes: input.notes ?? null,
    deletedAt: null,
    createdAt: /* @__PURE__ */ new Date()
  });
  for (const s of input.splits) {
    mem.splits.push({
      expenseId,
      groupId,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage
    });
  }
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return expenseId;
}
async function updateExpenseInGroup(groupId, expenseId, input) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbUpdateExpense(sb, groupId, expenseId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [updated] = await tx.update(expenses).set({
          paidBy: input.paidByMemberId,
          description: input.title,
          category: input.category,
          amount: input.amount,
          split: toDbSplitType2(input.splitMethod),
          expenseDate: input.expenseDate,
          notes: input.notes ?? null
        }).where(
          and(
            eq(expenses.id, expenseId),
            eq(expenses.groupId, groupId),
            isNull(expenses.deletedAt)
          )
        ).returning();
        if (!updated) return false;
        await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, expenseId));
        await tx.insert(expenseSplits).values(
          input.splits.map((s) => ({
            expenseId,
            groupId,
            memberId: s.memberId,
            shareAmount: s.shareAmount,
            percentage: s.percentage
          }))
        );
        await tx.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
        return true;
      });
    } catch (error) {
      console.error("Supabase updateExpense error:", error);
      throw mapDbError(error, "Gagal memperbarui pengeluaran.");
    }
  }
  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId || exp.deletedAt !== null) return false;
  exp.paidBy = input.paidByMemberId;
  exp.description = input.title;
  exp.category = input.category;
  exp.amount = input.amount;
  exp.split = toDbSplitType2(input.splitMethod);
  exp.expenseDate = input.expenseDate;
  exp.notes = input.notes ?? null;
  mem.splits = mem.splits.filter((s) => s.expenseId !== expenseId);
  for (const s of input.splits) {
    mem.splits.push({
      expenseId,
      groupId,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage
    });
  }
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return true;
}
async function deleteExpenseFromGroup(groupId, expenseId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteExpense(sb, groupId, expenseId);
  }
  if (db) {
    try {
      const updated = await db.update(expenses).set({ deletedAt: /* @__PURE__ */ new Date() }).where(
        and(
          eq(expenses.id, expenseId),
          eq(expenses.groupId, groupId),
          isNull(expenses.deletedAt)
        )
      ).returning();
      if (updated.length === 0) return false;
      await db.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
      return true;
    } catch (error) {
      console.error("Supabase deleteExpense error:", error);
      throw new Error("Gagal menghapus pengeluaran.", { cause: error });
    }
  }
  const exp = mem.expenses.get(expenseId);
  if (!exp || exp.groupId !== groupId || exp.deletedAt !== null) return false;
  exp.deletedAt = /* @__PURE__ */ new Date();
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return true;
}
async function createSettlementInGroup(groupId, input) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbCreateSettlement(sb, groupId, input);
  }
  if (db) {
    try {
      return await db.transaction(async (tx) => {
        const [inserted] = await tx.insert(settlements).values({
          groupId,
          fromMember: input.fromMemberId,
          toMember: input.toMemberId,
          amount: input.amount,
          note: input.note ?? null
        }).returning();
        await tx.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
        return Number(inserted.id);
      });
    } catch (error) {
      console.error("Supabase createSettlement error:", error);
      throw mapDbError(error, "Gagal mencatat pelunasan.");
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
    settledAt: /* @__PURE__ */ new Date()
  });
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return id;
}
async function deleteSettlementFromGroup(groupId, settlementId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteSettlement(sb, groupId, settlementId);
  }
  if (db) {
    try {
      const deleted = await db.delete(settlements).where(and(eq(settlements.id, settlementId), eq(settlements.groupId, groupId))).returning();
      if (deleted.length === 0) return false;
      await db.update(splitGroups).set({ updatedAt: /* @__PURE__ */ new Date() }).where(eq(splitGroups.id, groupId));
      return true;
    } catch (error) {
      console.error("Supabase deleteSettlement error:", error);
      throw new Error("Gagal menghapus pelunasan.", { cause: error });
    }
  }
  const st = mem.settlements.get(settlementId);
  if (!st || st.groupId !== groupId) return false;
  mem.settlements.delete(settlementId);
  const g = mem.groups.get(groupId);
  if (g) g.updatedAt = /* @__PURE__ */ new Date();
  return true;
}
async function deleteGroupById(groupId) {
  const db = getDb();
  if (!db) {
    const sb = getSupabaseAdmin();
    if (sb) return sbDeleteGroup(sb, groupId);
  }
  if (db) {
    try {
      const archived = await db.update(splitGroups).set({ archivedAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(and(eq(splitGroups.id, groupId), isNull(splitGroups.archivedAt))).returning();
      return archived.length > 0;
    } catch (error) {
      console.error("Supabase deleteGroup error:", error);
      throw new Error("Gagal menghapus grup.", { cause: error });
    }
  }
  const g = mem.groups.get(groupId);
  if (!g || g.archivedAt !== null) return false;
  g.archivedAt = /* @__PURE__ */ new Date();
  return true;
}
function getStorageMode() {
  if (isDatabaseConfigured()) return "supabase-postgres";
  if (isSupabaseRestConfigured()) return "supabase-rest";
  return "memory-preview";
}

// src/db/demoData.ts
var DEMO_SEEDS = [
  {
    id: -101,
    name: "Kos Melati Lantai 2",
    description: "Patungan listrik, WiFi, galon, dan kebutuhan bulanan kamar lantai 2.",
    category: "kos",
    inviteCode: "demo-kos",
    members: [
      { id: -1, name: "Budi", role: "owner", paymentNote: "BCA 8420193847 a/n Budi Santoso" },
      { id: -2, name: "Sari", role: "member", paymentNote: "GoPay 0812-3456-7890" },
      { id: -3, name: "Dimas", role: "member", paymentNote: "Mandiri 132009182736" },
      { id: -4, name: "Rina", role: "member", paymentNote: "OVO 0857-9988-7766" }
    ],
    expenses: [
      {
        id: -1001,
        paidByMemberId: -1,
        title: "Token Listrik PLN",
        category: "Utilitas",
        amount: 2e5,
        splitMethod: "equal",
        expenseDate: "2026-12-03",
        notes: "Untuk 1 bulan lantai 2",
        splits: [
          { memberId: -1, shareAmount: 5e4, percentage: 25 },
          { memberId: -2, shareAmount: 5e4, percentage: 25 },
          { memberId: -3, shareAmount: 5e4, percentage: 25 },
          { memberId: -4, shareAmount: 5e4, percentage: 25 }
        ]
      },
      {
        id: -1002,
        paidByMemberId: -2,
        title: "WiFi IndiHome Desember",
        category: "Utilitas",
        amount: 32e4,
        splitMethod: "percentage",
        expenseDate: "2026-12-05",
        notes: "Dimas pakai paket kerja remote (40%), sisanya 20%",
        splits: [
          { memberId: -1, shareAmount: 64e3, percentage: 20 },
          { memberId: -2, shareAmount: 64e3, percentage: 20 },
          { memberId: -3, shareAmount: 128e3, percentage: 40 },
          { memberId: -4, shareAmount: 64e3, percentage: 20 }
        ]
      },
      {
        id: -1003,
        paidByMemberId: -3,
        title: "Galon Aqua & Gas Elpiji",
        category: "Kebutuhan Dapur",
        amount: 15e4,
        splitMethod: "exact",
        expenseDate: "2026-12-09",
        notes: "Gas 3 tabung + isi ulang 5 galon",
        splits: [
          { memberId: -1, shareAmount: 6e4, percentage: null },
          { memberId: -2, shareAmount: 2e4, percentage: null },
          { memberId: -3, shareAmount: 35e3, percentage: null },
          { memberId: -4, shareAmount: 35e3, percentage: null }
        ]
      },
      {
        id: -1004,
        paidByMemberId: -4,
        title: "Iuran Kebersihan & Keamanan",
        category: "Iuran",
        amount: 12e4,
        splitMethod: "equal",
        expenseDate: "2026-12-12",
        notes: "Disetor ke pak RT",
        splits: [
          { memberId: -1, shareAmount: 3e4, percentage: 25 },
          { memberId: -2, shareAmount: 3e4, percentage: 25 },
          { memberId: -3, shareAmount: 3e4, percentage: 25 },
          { memberId: -4, shareAmount: 3e4, percentage: 25 }
        ]
      },
      {
        id: -1005,
        paidByMemberId: -1,
        title: "Sabun Cuci & Kantong Sampah",
        category: "Kebutuhan Dapur",
        amount: 9e4,
        splitMethod: "equal",
        expenseDate: "2026-12-15",
        notes: "Belanja di minimarket depan gang",
        splits: [
          { memberId: -1, shareAmount: 3e4, percentage: 33.33 },
          { memberId: -2, shareAmount: 3e4, percentage: 33.33 },
          { memberId: -4, shareAmount: 3e4, percentage: 33.34 }
        ]
      }
    ]
  },
  {
    id: -102,
    name: "Bukber & Makan Tim Produk",
    description: "Catatan makan siang bareng, kopi sore, dan patungan kue ulang tahun.",
    category: "makan",
    inviteCode: "demo-makan",
    members: [
      { id: -11, name: "Nadia", role: "owner", paymentNote: "BCA 5270123456 a/n Nadia Putri" },
      { id: -12, name: "Fajar", role: "member", paymentNote: "SeaBank 901234567890" },
      { id: -13, name: "Tika", role: "member", paymentNote: "DANA 0813-2233-4455" }
    ],
    expenses: [
      {
        id: -2001,
        paidByMemberId: -11,
        title: "Ramen & Minum",
        category: "Makan Malam",
        amount: 27e4,
        splitMethod: "exact",
        expenseDate: "2026-12-11",
        notes: "Sudah termasuk pajak 10%",
        splits: [
          { memberId: -11, shareAmount: 85e3, percentage: null },
          { memberId: -12, shareAmount: 105e3, percentage: null },
          { memberId: -13, shareAmount: 8e4, percentage: null }
        ]
      },
      {
        id: -2002,
        paidByMemberId: -12,
        title: "Kopi Susu Gula Aren",
        category: "Minuman",
        amount: 96e3,
        splitMethod: "equal",
        expenseDate: "2026-12-14",
        notes: "3 cup ukuran regular",
        splits: [
          { memberId: -11, shareAmount: 32e3, percentage: 33.33 },
          { memberId: -12, shareAmount: 32e3, percentage: 33.33 },
          { memberId: -13, shareAmount: 32e3, percentage: 33.34 }
        ]
      },
      {
        id: -2003,
        paidByMemberId: -13,
        title: "Martabak Manis Spesial",
        category: "Camilan",
        amount: 12e4,
        splitMethod: "equal",
        expenseDate: "2026-12-16",
        notes: "Cokelat keju kacang",
        splits: [
          { memberId: -11, shareAmount: 4e4, percentage: 33.33 },
          { memberId: -12, shareAmount: 4e4, percentage: 33.33 },
          { memberId: -13, shareAmount: 4e4, percentage: 33.34 }
        ]
      }
    ]
  },
  {
    id: -103,
    name: "Roadtrip Bandung Akhir Pekan",
    description: "Bensin, tol, penginapan, dan kuliner selama 2 hari di Lembang.",
    category: "liburan",
    inviteCode: "demo-trip",
    members: [
      { id: -21, name: "Arif", role: "owner", paymentNote: "BNI 0821345678 a/n Arif Hakim" },
      { id: -22, name: "Laras", role: "member", paymentNote: "BCA 1298765432 a/n Larasati" },
      { id: -23, name: "Yoga", role: "member", paymentNote: "GoPay 0811-5566-7788" },
      { id: -24, name: "Maya", role: "member", paymentNote: "Mandiri 114009876543" }
    ],
    expenses: [
      {
        id: -3001,
        paidByMemberId: -21,
        title: "Sewa Villa 1 Malam",
        category: "Penginapan",
        amount: 12e5,
        splitMethod: "equal",
        expenseDate: "2026-12-06",
        notes: "Villa dekat Farmhouse Lembang",
        splits: [
          { memberId: -21, shareAmount: 3e5, percentage: 25 },
          { memberId: -22, shareAmount: 3e5, percentage: 25 },
          { memberId: -23, shareAmount: 3e5, percentage: 25 },
          { memberId: -24, shareAmount: 3e5, percentage: 25 }
        ]
      },
      {
        id: -3002,
        paidByMemberId: -22,
        title: "Bensin & E-Toll PP",
        category: "Transportasi",
        amount: 48e4,
        splitMethod: "equal",
        expenseDate: "2026-12-06",
        notes: "Berangkat & pulang Jakarta-Bandung",
        splits: [
          { memberId: -21, shareAmount: 12e4, percentage: 25 },
          { memberId: -22, shareAmount: 12e4, percentage: 25 },
          { memberId: -23, shareAmount: 12e4, percentage: 25 },
          { memberId: -24, shareAmount: 12e4, percentage: 25 }
        ]
      },
      {
        id: -3003,
        paidByMemberId: -23,
        title: "BBQ & Jagung Bakar",
        category: "Makan Malam",
        amount: 36e4,
        splitMethod: "equal",
        expenseDate: "2026-12-07",
        notes: "Bahan beli di pasar Lembang",
        splits: [
          { memberId: -21, shareAmount: 9e4, percentage: 25 },
          { memberId: -22, shareAmount: 9e4, percentage: 25 },
          { memberId: -23, shareAmount: 9e4, percentage: 25 },
          { memberId: -24, shareAmount: 9e4, percentage: 25 }
        ]
      },
      {
        id: -3004,
        paidByMemberId: -24,
        title: "Oleh-oleh Kartika Sari",
        category: "Belanja",
        amount: 2e5,
        splitMethod: "percentage",
        expenseDate: "2026-12-07",
        notes: "Porsi berbeda sesuai titipan masing-masing",
        splits: [
          { memberId: -21, shareAmount: 4e4, percentage: 20 },
          { memberId: -22, shareAmount: 6e4, percentage: 30 },
          { memberId: -23, shareAmount: 4e4, percentage: 20 },
          { memberId: -24, shareAmount: 6e4, percentage: 30 }
        ]
      }
    ]
  }
];
function listDemoGroups() {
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
      savedTransferCount: detail.summary.savedTransferCount
    };
  });
}
function buildDemoDetail(seed) {
  const memberById = /* @__PURE__ */ new Map();
  const members = seed.members.map((m) => {
    memberById.set(m.id, m.name);
    return {
      id: m.id,
      groupId: seed.id,
      userId: null,
      name: m.name,
      role: m.role,
      paymentNote: m.paymentNote,
      isCurrentUser: false
    };
  });
  const expenses2 = seed.expenses.map((e, idx) => ({
    id: e.id,
    groupId: seed.id,
    paidByMemberId: e.paidByMemberId,
    paidByName: memberById.get(e.paidByMemberId) ?? "Anggota",
    title: e.title,
    category: e.category,
    amount: e.amount,
    splitMethod: e.splitMethod,
    expenseDate: e.expenseDate,
    notes: e.notes,
    isSettlement: false,
    createdAt: `2026-12-${String(10 + idx).padStart(2, "0")}T10:00:00.000Z`,
    splits: e.splits.map((s, sIdx) => ({
      id: e.id * 10 - sIdx,
      expenseId: e.id,
      memberId: s.memberId,
      shareAmount: s.shareAmount,
      percentage: s.percentage
    }))
  }));
  return {
    id: seed.id,
    name: seed.name,
    description: seed.description,
    category: seed.category,
    currency: "IDR",
    inviteCode: seed.inviteCode,
    isOwner: false,
    canEdit: false,
    isMember: false,
    members,
    expenses: expenses2,
    summary: computeDebtSummary(members, expenses2)
  };
}
function getDemoGroupByInviteCode(inviteCode) {
  const seed = DEMO_SEEDS.find((item) => item.inviteCode === inviteCode);
  return seed ? buildDemoDetail(seed) : null;
}

// src/lib/gemini.ts
import { GoogleGenAI } from "@google/genai";
var cachedClient2 = null;
function getGeminiClient(apiKey) {
  if (cachedClient2 && cachedClient2.apiKey === apiKey) {
    return cachedClient2.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  cachedClient2 = { apiKey, client };
  return client;
}
var RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    merchantName: { type: "string" },
    receiptDate: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          quantity: { type: "number" },
          lineTotal: { type: "number" }
        },
        required: ["name", "quantity", "lineTotal"]
      }
    },
    subtotal: { type: "number" },
    tax: { type: "number" },
    serviceCharge: { type: "number" },
    discount: { type: "number" },
    total: { type: "number" }
  },
  required: ["merchantName", "items", "subtotal", "tax", "serviceCharge", "discount", "total"]
};
async function scanReceiptImage(base64Data, mimeType) {
  const apiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum tersedia di environment server.");
  }
  const ai = getGeminiClient(apiKey);
  const interaction = await ai.interactions.create({
    model: "gemini-3.5-flash-lite",
    store: false,
    system_instruction: 'OCR struk Indonesia. Format angka ID: titik=ribuan, koma=desimal (21.363,64 -> 21363.64). Abaikan baris pembayaran (Debit/Tunai/QRIS/Kembali). Baca quantity tiap baris dengan akurat (mis. "4 Es Teh", "3x", "4 PCS" -> 4) dan lineTotal=total harga baris. Isi 0 jika pajak/layanan/diskon tidak ada. receiptDate YYYY-MM-DD atau "".',
    input: [
      {
        type: "image",
        mime_type: mimeType,
        data: base64Data
      },
      {
        type: "text",
        text: "Ekstrak item (name, quantity, lineTotal), subtotal, tax, serviceCharge, discount, total."
      }
    ],
    generation_config: {
      thinking_level: "minimal"
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: RECEIPT_SCHEMA
    }
  });
  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Model tidak mengembalikan hasil pembacaan struk.");
  }
  const parsed = JSON.parse(rawText);
  const safeItems = Array.isArray(parsed.items) ? parsed.items.map((item) => {
    const qty = Math.max(0.01, Number(item?.quantity) || 1);
    const lineTotal = Math.max(0, Number(item?.lineTotal) || 0);
    return {
      name: String(item?.name ?? "").trim() || "Item",
      quantity: qty,
      unitPrice: lineTotal / qty,
      lineTotal
    };
  }).filter((i) => i.lineTotal > 0) : [];
  const computedSubtotal = safeItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const subtotal = Number(parsed.subtotal) > 0 ? Number(parsed.subtotal) : computedSubtotal;
  const tax = Math.max(0, Number(parsed.tax) || 0);
  const serviceCharge = Math.max(0, Number(parsed.serviceCharge) || 0);
  const discount = Math.max(0, Number(parsed.discount) || 0);
  const computedTotal = Math.max(0, subtotal + tax + serviceCharge - discount);
  const total = Number(parsed.total) > 0 ? Number(parsed.total) : computedTotal;
  const dateVal = typeof parsed.receiptDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.receiptDate.trim()) ? parsed.receiptDate.trim() : null;
  return {
    merchantName: String(parsed.merchantName ?? "").trim() || "Struk Belanja",
    receiptDate: dateVal,
    items: safeItems,
    subtotal,
    tax,
    serviceCharge,
    discount,
    total
  };
}

// src/server/app.ts
var app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "10mb" }));
var categoryEnum = z.enum(["makan", "kos", "iuran", "liburan", "lainnya"]);
var splitMethodEnum = z.enum(["equal", "percentage", "exact"]);
var profileSchema = z.object({
  displayName: z.string().trim().min(1, "Nama tampilan wajib diisi.").max(80),
  bankName: z.string().trim().max(50).nullable().optional(),
  accountNumber: z.string().trim().max(50).nullable().optional()
});
var createGroupSchema = z.object({
  name: z.string().trim().min(2, "Nama grup minimal 2 karakter.").max(80),
  description: z.string().trim().max(240).nullable().optional(),
  category: categoryEnum.default("makan"),
  memberNames: z.array(z.string().trim().min(1).max(60)).max(25).default([])
});
var memberSchema = z.object({
  name: z.string().trim().min(1, "Nama anggota wajib diisi.").max(60),
  paymentNote: z.string().trim().max(120).nullable().optional()
});
var expenseSchema = z.object({
  paidByMemberId: z.number().int(),
  title: z.string().trim().min(2, "Judul pengeluaran minimal 2 karakter.").max(120),
  category: z.string().trim().min(1).max(40).default("Umum"),
  amount: z.number().int().min(100, "Nominal minimal Rp 100.").max(1e9),
  splitMethod: splitMethodEnum,
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal tidak valid."),
  notes: z.string().trim().max(300).nullable().optional(),
  splits: z.array(
    z.object({
      memberId: z.number().int(),
      shareAmount: z.number().int().min(0).optional(),
      percentage: z.number().min(0).max(100).optional()
    })
  ).min(1, "Pilih minimal satu anggota untuk dibagi.")
});
var settlementSchema = z.object({
  fromMemberId: z.number().int(),
  toMemberId: z.number().int(),
  amount: z.number().int().min(1, "Nominal pelunasan harus lebih dari 0.").max(1e9),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(200).nullable().optional()
});
function parsePositiveInt(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}
async function resolveCurrentUser(req) {
  const decoded = req.user;
  if (!decoded) return null;
  return upsertUser(
    decoded.uid,
    decoded.email ?? "",
    decoded.name ?? null,
    decoded.picture ?? null
  );
}
function computeValidatedSplits(input, validMemberIds) {
  if (!validMemberIds.has(input.paidByMemberId)) {
    return { ok: false, error: "Pembayar bukan anggota grup ini." };
  }
  const seen = /* @__PURE__ */ new Set();
  for (const s of input.splits) {
    if (!validMemberIds.has(s.memberId)) {
      return { ok: false, error: "Salah satu peserta patungan bukan anggota grup." };
    }
    if (seen.has(s.memberId)) {
      return { ok: false, error: "Anggota tidak boleh duplikat dalam pembagian." };
    }
    seen.add(s.memberId);
  }
  if (input.splitMethod === "equal") {
    const shares = calculateEqualShares(
      input.amount,
      input.splits.map((s) => s.memberId)
    );
    return { ok: true, splits: shares };
  }
  if (input.splitMethod === "percentage") {
    const pctEntries = input.splits.map((s) => ({
      memberId: s.memberId,
      percentage: Number(s.percentage ?? 0)
    }));
    const pctSum = pctEntries.reduce((sum, e) => sum + e.percentage, 0);
    if (Math.abs(pctSum - 100) > 0.05) {
      return { ok: false, error: `Total persentase harus 100% (saat ini ${pctSum.toFixed(1)}%).` };
    }
    const shares = calculatePercentageShares(input.amount, pctEntries);
    return { ok: true, splits: shares };
  }
  const exactSplits = input.splits.map((s) => ({
    memberId: s.memberId,
    shareAmount: Math.round(Number(s.shareAmount ?? 0)),
    percentage: null
  }));
  const sumExact = exactSplits.reduce((sum, s) => sum + s.shareAmount, 0);
  if (sumExact !== input.amount) {
    return {
      ok: false,
      error: `Total nominal pembagian (Rp ${sumExact.toLocaleString("id-ID")}) tidak sama dengan total tagihan (Rp ${input.amount.toLocaleString("id-ID")}).`
    };
  }
  return { ok: true, splits: exactSplits };
}
function sendRouteError(res, error, fallback) {
  if (error instanceof RepositoryError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  res.status(500).json({ error: fallback });
}
app.get("/api/meta", (_req, res) => {
  const rawUrl = process.env["SUPABASE_URL"]?.trim() || null;
  const rawPubKey = process.env["SUPABASE_PUBLISHABLE_KEY"]?.trim() || process.env["SUPABASE_ANON_KEY"]?.trim() || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]?.trim() || process.env["VITE_SUPABASE_ANON_KEY"]?.trim() || null;
  res.json({
    storage: getStorageMode(),
    supabaseUrl: rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : null,
    supabasePublishableKey: rawPubKey
  });
});
var scanReceiptSchema = z.object({
  imageBase64: z.string().min(100, "Data foto struk tidak valid.").max(12e6),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"])
});
app.post("/api/receipts/scan", async (req, res) => {
  try {
    const parsed = scanReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Format foto tidak didukung." });
      return;
    }
    const cleanBase64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
    const result = await scanReceiptImage(cleanBase64, parsed.data.mimeType);
    res.json({ receipt: result });
  } catch (error) {
    console.error("POST /api/receipts/scan failed:", error);
    const msg = error instanceof Error ? error.message : "Gagal membaca foto struk.";
    if (msg.includes("GEMINI_API_KEY")) {
      res.status(503).json({
        error: "Layanan pemindai struk belum aktif karena kunci API belum terpasang di server."
      });
      return;
    }
    res.status(500).json({
      error: "Gagal membaca foto struk. Pastikan foto cukup jelas lalu coba lagi."
    });
  }
});
app.get("/api/public/demos", (_req, res) => {
  res.json({ demos: listDemoGroups() });
});
app.get("/api/public/groups/:inviteCode", optionalAuth, async (req, res) => {
  try {
    const inviteCode = String(req.params.inviteCode || "").trim().toLowerCase();
    if (!/^[a-z0-9-]{3,32}$/.test(inviteCode)) {
      res.status(400).json({ error: "Kode undangan tidak valid." });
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
      res.status(404).json({ error: "Grup dengan link undangan tersebut tidak ditemukan." });
      return;
    }
    res.json({ group, isDemo: false });
  } catch (error) {
    console.error("GET /api/public/groups/:inviteCode failed:", error);
    sendRouteError(res, error, "Gagal memuat grup. Silakan coba lagi.");
  }
});
app.get("/api/me", requireAuth, async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    res.json({ user });
  } catch (error) {
    console.error("GET /api/me failed:", error);
    sendRouteError(res, error, "Gagal memuat profil.");
  }
});
app.patch("/api/me", requireAuth, async (req, res) => {
  try {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid." });
      return;
    }
    const current = await resolveCurrentUser(req);
    if (!current) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const updated = await updateUserProfile(current.id, {
      displayName: parsed.data.displayName,
      bankName: parsed.data.bankName || null,
      accountNumber: parsed.data.accountNumber || null
    });
    res.json({ user: updated });
  } catch (error) {
    console.error("PATCH /api/me failed:", error);
    sendRouteError(res, error, "Gagal memperbarui profil.");
  }
});
app.get("/api/groups", requireAuth, async (req, res) => {
  try {
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const groups = await listUserGroups(user.id);
    res.json({ groups });
  } catch (error) {
    console.error("GET /api/groups failed:", error);
    sendRouteError(res, error, "Gagal memuat daftar grup.");
  }
});
app.post("/api/groups", requireAuth, async (req, res) => {
  try {
    const parsed = createGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data grup tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await createGroup(user, parsed.data);
    res.status(201).json({ group });
  } catch (error) {
    console.error("POST /api/groups failed:", error);
    sendRouteError(res, error, "Gagal membuat grup.");
  }
});
app.post("/api/public/groups/:inviteCode/join", requireAuth, async (req, res) => {
  try {
    const inviteCode = String(req.params.inviteCode || "").trim().toLowerCase();
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const claimMemberId = typeof req.body?.claimMemberId === "number" ? req.body.claimMemberId : void 0;
    const group = await joinGroupByInviteCode(inviteCode, user, claimMemberId);
    if (!group) {
      res.status(404).json({ error: "Grup tidak ditemukan." });
      return;
    }
    res.json({ group });
  } catch (error) {
    console.error("POST /api/public/groups/:inviteCode/join failed:", error);
    sendRouteError(res, error, "Gagal bergabung ke grup.");
  }
});
app.get("/api/groups/:groupId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: "ID grup tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group) {
      res.status(404).json({ error: "Grup tidak ditemukan." });
      return;
    }
    if (!group.isMember) {
      res.status(403).json({ error: "Anda tidak memiliki akses ke grup ini." });
      return;
    }
    res.json({ group });
  } catch (error) {
    console.error("GET /api/groups/:groupId failed:", error);
    sendRouteError(res, error, "Gagal memuat grup.");
  }
});
app.delete("/api/groups/:groupId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: "ID grup tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group) {
      res.status(404).json({ error: "Grup tidak ditemukan." });
      return;
    }
    if (!group.isOwner) {
      res.status(403).json({ error: "Hanya pembuat grup yang dapat menghapus grup." });
      return;
    }
    await deleteGroupById(groupId);
    res.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/groups/:groupId failed:", error);
    sendRouteError(res, error, "Gagal menghapus grup.");
  }
});
app.post("/api/groups/:groupId/members", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: "ID grup tidak valid." });
      return;
    }
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data anggota tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin mengubah grup ini." });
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
    console.error("POST /api/groups/:groupId/members failed:", error);
    sendRouteError(res, error, "Gagal menambah anggota.");
  }
});
app.patch("/api/groups/:groupId/members/:memberId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!groupId || !memberId) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const parsed = memberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data anggota tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin mengubah grup ini." });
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
    console.error("PATCH /api/groups/:groupId/members/:memberId failed:", error);
    sendRouteError(res, error, "Gagal memperbarui anggota.");
  }
});
app.delete("/api/groups/:groupId/members/:memberId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const memberId = parsePositiveInt(req.params.memberId);
    if (!groupId || !memberId) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.isOwner) {
      res.status(403).json({ error: "Hanya pembuat grup yang dapat menghapus anggota." });
      return;
    }
    const status = await deleteMemberFromGroup(groupId, memberId);
    if (status === "is_owner") {
      res.status(400).json({ error: "Pembuat grup tidak dapat dihapus." });
      return;
    }
    if (status === "in_use") {
      res.status(409).json({
        error: "Anggota sudah tercatat di pengeluaran. Hapus atau ubah transaksi terkait terlebih dahulu."
      });
      return;
    }
    if (status === "not_found") {
      res.status(404).json({ error: "Anggota tidak ditemukan." });
      return;
    }
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error("DELETE /api/groups/:groupId/members/:memberId failed:", error);
    sendRouteError(res, error, "Gagal menghapus anggota.");
  }
});
app.post("/api/groups/:groupId/expenses", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: "ID grup tidak valid." });
      return;
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data pengeluaran tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin menambah pengeluaran di grup ini." });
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
      splits: validated.splits
    });
    const updated = await getGroupDetailById(groupId, user.id);
    res.status(201).json({ group: updated });
  } catch (error) {
    console.error("POST /api/groups/:groupId/expenses failed:", error);
    sendRouteError(res, error, "Gagal menyimpan pengeluaran.");
  }
});
app.put("/api/groups/:groupId/expenses/:expenseId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const expenseId = parsePositiveInt(req.params.expenseId);
    if (!groupId || !expenseId) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data pengeluaran tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin mengubah pengeluaran." });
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
      splits: validated.splits
    });
    if (!ok) {
      res.status(404).json({ error: "Pengeluaran tidak ditemukan." });
      return;
    }
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error("PUT /api/groups/:groupId/expenses/:expenseId failed:", error);
    sendRouteError(res, error, "Gagal memperbarui pengeluaran.");
  }
});
app.delete("/api/groups/:groupId/expenses/:expenseId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const expenseId = parsePositiveInt(req.params.expenseId);
    if (!groupId || !expenseId) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin menghapus pengeluaran." });
      return;
    }
    await deleteExpenseFromGroup(groupId, expenseId);
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error("DELETE /api/groups/:groupId/expenses/:expenseId failed:", error);
    sendRouteError(res, error, "Gagal menghapus pengeluaran.");
  }
});
app.post("/api/groups/:groupId/settlements", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    if (!groupId) {
      res.status(400).json({ error: "ID grup tidak valid." });
      return;
    }
    const parsed = settlementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Data pelunasan tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin mencatat pelunasan." });
      return;
    }
    const fromMember = group.members.find((m) => m.id === parsed.data.fromMemberId);
    const toMember = group.members.find((m) => m.id === parsed.data.toMemberId);
    if (!fromMember || !toMember || fromMember.id === toMember.id) {
      res.status(400).json({ error: "Pengirim dan penerima pelunasan tidak valid." });
      return;
    }
    await createSettlementInGroup(groupId, {
      fromMemberId: fromMember.id,
      toMemberId: toMember.id,
      amount: parsed.data.amount,
      note: parsed.data.notes ?? "Pembayaran utang sudah ditransfer"
    });
    const updated = await getGroupDetailById(groupId, user.id);
    res.status(201).json({ group: updated });
  } catch (error) {
    console.error("POST /api/groups/:groupId/settlements failed:", error);
    sendRouteError(res, error, "Gagal mencatat pelunasan.");
  }
});
app.delete("/api/groups/:groupId/settlements/:settlementId", requireAuth, async (req, res) => {
  try {
    const groupId = parsePositiveInt(req.params.groupId);
    const settlementId = parsePositiveInt(req.params.settlementId);
    if (!groupId || !settlementId) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const user = await resolveCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sesi tidak valid." });
      return;
    }
    const group = await getGroupDetailById(groupId, user.id);
    if (!group || !group.canEdit) {
      res.status(403).json({ error: "Anda tidak memiliki izin menghapus pelunasan." });
      return;
    }
    await deleteSettlementFromGroup(groupId, settlementId);
    const updated = await getGroupDetailById(groupId, user.id);
    res.json({ group: updated });
  } catch (error) {
    console.error("DELETE /api/groups/:groupId/settlements/:settlementId failed:", error);
    sendRouteError(res, error, "Gagal menghapus pelunasan.");
  }
});
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "Endpoint API tidak ditemukan." });
});
var app_default = app;
export {
  app,
  app_default as default
};
