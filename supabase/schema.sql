-- Skema Relasional Patung untuk Supabase (PostgreSQL)
-- Jalankan di Supabase Dashboard > SQL Editor, atau gunakan `npx drizzle-kit push --config=src/db/drizzle.config.ts`

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  photo_url TEXT,
  bank_name TEXT,
  account_number TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS groups (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'makan' CHECK (category IN ('makan', 'kos', 'iuran', 'liburan', 'lainnya')),
  currency TEXT NOT NULL DEFAULT 'IDR',
  invite_code TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS groups_owner_idx ON groups(owner_id);

CREATE TABLE IF NOT EXISTS group_members (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  payment_note TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS group_members_group_idx ON group_members(group_id);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members(user_id);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  paid_by_member_id INTEGER NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'umum',
  amount INTEGER NOT NULL CHECK (amount > 0),
  split_method TEXT NOT NULL DEFAULT 'equal' CHECK (split_method IN ('equal', 'percentage', 'exact')),
  expense_date TEXT NOT NULL,
  notes TEXT,
  is_settlement BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS expenses_group_idx ON expenses(group_id);

CREATE TABLE IF NOT EXISTS expense_splits (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  share_amount INTEGER NOT NULL CHECK (share_amount >= 0),
  percentage REAL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS expense_splits_expense_idx ON expense_splits(expense_id);
CREATE INDEX IF NOT EXISTS expense_splits_member_idx ON expense_splits(member_id);
