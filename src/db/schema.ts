import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  photoUrl: text('photo_url'),
  bankName: text('bank_name'),
  accountNumber: text('account_number'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const groups = pgTable(
  'groups',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category').notNull().default('makan'), // 'makan' | 'kos' | 'iuran' | 'liburan' | 'lainnya'
    currency: text('currency').notNull().default('IDR'),
    inviteCode: text('invite_code').notNull().unique(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    isArchived: boolean('is_archived').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('groups_owner_idx').on(table.ownerId)],
);

export const groupMembers = pgTable(
  'group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    role: text('role').notNull().default('member'), // 'owner' | 'member'
    paymentNote: text('payment_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('group_members_group_idx').on(table.groupId),
    index('group_members_user_idx').on(table.userId),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groups.id, { onDelete: 'cascade' })
      .notNull(),
    paidByMemberId: integer('paid_by_member_id')
      .references(() => groupMembers.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('umum'),
    amount: integer('amount').notNull(), // Integer Rupiah
    splitMethod: text('split_method').notNull().default('equal'), // 'equal' | 'percentage' | 'exact'
    expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
    notes: text('notes'),
    isSettlement: boolean('is_settlement').notNull().default(false),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('expenses_group_idx').on(table.groupId)],
);

export const expenseSplits = pgTable(
  'expense_splits',
  {
    id: serial('id').primaryKey(),
    expenseId: integer('expense_id')
      .references(() => expenses.id, { onDelete: 'cascade' })
      .notNull(),
    memberId: integer('member_id')
      .references(() => groupMembers.id, { onDelete: 'cascade' })
      .notNull(),
    shareAmount: integer('share_amount').notNull(), // Integer Rupiah
    percentage: real('percentage'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('expense_splits_expense_idx').on(table.expenseId),
    index('expense_splits_member_idx').on(table.memberId),
  ],
);

// Drizzle ORM Relations
export const usersRelations = relations(users, ({ many }) => ({
  ownedGroups: many(groups),
  memberships: many(groupMembers),
  createdExpenses: many(expenses),
}));

export const groupsRelations = relations(groups, ({ one, many }) => ({
  owner: one(users, {
    fields: [groups.ownerId],
    references: [users.id],
  }),
  members: many(groupMembers),
  expenses: many(expenses),
}));

export const groupMembersRelations = relations(groupMembers, ({ one, many }) => ({
  group: one(groups, {
    fields: [groupMembers.groupId],
    references: [groups.id],
  }),
  user: one(users, {
    fields: [groupMembers.userId],
    references: [users.id],
  }),
  paidExpenses: many(expenses),
  splits: many(expenseSplits),
}));

export const expensesRelations = relations(expenses, ({ one, many }) => ({
  group: one(groups, {
    fields: [expenses.groupId],
    references: [groups.id],
  }),
  paidBy: one(groupMembers, {
    fields: [expenses.paidByMemberId],
    references: [groupMembers.id],
  }),
  createdBy: one(users, {
    fields: [expenses.createdByUserId],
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
