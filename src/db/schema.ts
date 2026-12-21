import { relations } from 'drizzle-orm';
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
  unique,
} from 'drizzle-orm/pg-core';

export const splitTypeEnum = pgEnum('split_type', ['equal', 'exact', 'percent']);

export const users = pgTable('users', {
  id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  googleId: text('google_id').unique(),
  photoUrl: text('photo_url'),
  bankName: text('bank_name'),
  accountNumber: text('account_number'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const splitGroups = pgTable(
  'split_groups',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category').notNull().default('makan'),
    inviteCode: text('invite_code').notNull().unique(),
    createdBy: bigint('created_by', { mode: 'number' })
      .references(() => users.id)
      .notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('split_groups_created_by_idx').on(table.createdBy)],
);

export const groupMembers = pgTable(
  'group_members',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint('group_id', { mode: 'number' })
      .references(() => splitGroups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: bigint('user_id', { mode: 'number' }).references(() => users.id, {
      onDelete: 'set null',
    }),
    displayName: text('display_name').notNull(),
    paymentNote: text('payment_note'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (table) => [
    unique('group_members_id_group_id_uq').on(table.id, table.groupId),
    index('group_members_user_idx').on(table.userId),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint('group_id', { mode: 'number' })
      .references(() => splitGroups.id, { onDelete: 'cascade' })
      .notNull(),
    paidBy: bigint('paid_by', { mode: 'number' }).notNull(),
    createdBy: bigint('created_by', { mode: 'number' })
      .references(() => users.id)
      .notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('Umum'),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    split: splitTypeEnum('split').notNull().default('equal'),
    expenseDate: date('expense_date').notNull(),
    notes: text('notes'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('expenses_id_group_id_uq').on(table.id, table.groupId),
    foreignKey({
      columns: [table.paidBy, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: 'expenses_paid_by_group_fk',
    }),
    index('expenses_paid_by_idx').on(table.paidBy),
  ],
);

export const expenseSplits = pgTable(
  'expense_splits',
  {
    expenseId: bigint('expense_id', { mode: 'number' }).notNull(),
    groupId: bigint('group_id', { mode: 'number' }).notNull(),
    memberId: bigint('member_id', { mode: 'number' }).notNull(),
    shareAmount: bigint('share_amount', { mode: 'number' }).notNull(),
    percentage: real('percentage'),
  },
  (table) => [
    primaryKey({ columns: [table.expenseId, table.memberId] }),
    foreignKey({
      columns: [table.expenseId, table.groupId],
      foreignColumns: [expenses.id, expenses.groupId],
      name: 'expense_splits_expense_group_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.memberId, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: 'expense_splits_member_group_fk',
    }),
    index('expense_splits_member_idx').on(table.memberId),
  ],
);

export const settlements = pgTable(
  'settlements',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    groupId: bigint('group_id', { mode: 'number' })
      .references(() => splitGroups.id, { onDelete: 'cascade' })
      .notNull(),
    fromMember: bigint('from_member', { mode: 'number' }).notNull(),
    toMember: bigint('to_member', { mode: 'number' }).notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    note: text('note'),
    settledAt: timestamp('settled_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.fromMember, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: 'settlements_from_member_group_fk',
    }),
    foreignKey({
      columns: [table.toMember, table.groupId],
      foreignColumns: [groupMembers.id, groupMembers.groupId],
      name: 'settlements_to_member_group_fk',
    }),
    index('settlements_group_idx').on(table.groupId),
  ],
);

// Drizzle ORM Relations
export const usersRelations = relations(users, ({ many }) => ({
  createdGroups: many(splitGroups),
  memberships: many(groupMembers),
  createdExpenses: many(expenses),
}));

export const splitGroupsRelations = relations(splitGroups, ({ one, many }) => ({
  creator: one(users, {
    fields: [splitGroups.createdBy],
    references: [users.id],
  }),
  members: many(groupMembers),
  expenses: many(expenses),
  settlements: many(settlements),
}));

export const groupMembersRelations = relations(groupMembers, ({ one, many }) => ({
  group: one(splitGroups, {
    fields: [groupMembers.groupId],
    references: [splitGroups.id],
  }),
  user: one(users, {
    fields: [groupMembers.userId],
    references: [users.id],
  }),
  paidExpenses: many(expenses),
  splits: many(expenseSplits),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  group: one(splitGroups, {
    fields: [expenses.groupId],
    references: [splitGroups.id],
  }),
  payer: one(groupMembers, {
    fields: [expenses.paidBy],
    references: [groupMembers.id],
  }),
  creator: one(users, {
    fields: [expenses.createdBy],
    references: [users.id],
  }),
  splits: many(expenseSplits),
}));

export const expenseSplitsRelations = relations(expenseSplits, ({ one }) => ({
  expense: one(expenses, {
    fields: [expenseSplits.expenseId],
    references: [expenses.id],
  }),
  member: one(groupMembers, {
    fields: [expenseSplits.memberId],
    references: [groupMembers.id],
  }),
}));

export const settlementsRelations = relations(settlements, ({ one }) => ({
  group: one(splitGroups, {
    fields: [settlements.groupId],
    references: [splitGroups.id],
  }),
  from: one(groupMembers, {
    fields: [settlements.fromMember],
    references: [groupMembers.id],
  }),
  to: one(groupMembers, {
    fields: [settlements.toMember],
    references: [groupMembers.id],
  }),
}));
