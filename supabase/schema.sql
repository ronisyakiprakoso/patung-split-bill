-- =====================================================================
-- PATUNGAN: skema database Supabase (PostgreSQL 14+)
-- Aplikasi catat pengeluaran bersama dan hitung siapa bayar ke siapa.
--
-- Prinsip desain:
--  1. Uang disimpan sebagai BIGINT dalam Rupiah utuh (tanpa desimal).
--  2. "Anggota grup" dipisah dari "pengguna", supaya teman yang belum
--     mendaftar tetap bisa ikut patungan.
--  3. Integritas dijaga oleh database (foreign key komposit + trigger
--     DEFERRABLE), bukan hanya oleh kode aplikasi.
--  4. Pelunasan disimpan di tabel settlements terpisah, dan saldo bersih
--     tiap anggota tersedia lewat view member_balances.
-- =====================================================================

BEGIN;

DO $$ BEGIN
  CREATE TYPE split_type AS ENUM ('equal', 'exact', 'percent');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------
-- users: akun yang bisa login (Email atau Google / Firebase Auth)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           TEXT        NOT NULL CHECK (length(trim(name)) > 0),
  email          TEXT        NOT NULL,
  password_hash  TEXT,                -- NULL jika login lewat Google / Firebase Auth
  google_id      TEXT UNIQUE,         -- Menyimpan Google / Firebase Auth UID
  photo_url      TEXT,                -- Foto profil opsional
  bank_name      TEXT,                -- Bank / E-Wallet untuk instruksi transfer
  account_number TEXT,                -- Nomor rekening / HP E-Wallet
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (password_hash IS NOT NULL OR google_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uq ON users (lower(email));

-- ---------------------------------------------------------------------
-- split_groups: satu grup patungan (misalnya "Makan Bareng Kampus")
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS split_groups (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT        NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  category    TEXT        NOT NULL DEFAULT 'makan'
    CHECK (category IN ('makan', 'kos', 'iuran', 'liburan', 'lainnya')),
  invite_code TEXT        NOT NULL UNIQUE,
  created_by  BIGINT      NOT NULL REFERENCES users (id),
  archived_at TIMESTAMPTZ,            -- NULL = grup masih aktif
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS split_groups_created_by_idx ON split_groups (created_by);

-- ---------------------------------------------------------------------
-- group_members: orang yang ikut dalam sebuah grup
--   user_id NULL berarti anggota tamu (belum punya akun)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS group_members (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id     BIGINT      NOT NULL REFERENCES split_groups (id) ON DELETE CASCADE,
  user_id      BIGINT      REFERENCES users (id) ON DELETE SET NULL,
  display_name TEXT        NOT NULL CHECK (length(trim(display_name)) > 0),
  payment_note TEXT,                  -- Info rekening/e-wallet khusus di grup ini
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at      TIMESTAMPTZ,           -- Riwayat tetap ada walau sudah keluar
  UNIQUE (id, group_id)               -- Target foreign key komposit
);

CREATE UNIQUE INDEX IF NOT EXISTS group_members_user_uq
  ON group_members (group_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS group_members_name_uq
  ON group_members (group_id, lower(display_name));
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members (user_id);

-- ---------------------------------------------------------------------
-- expenses: satu pengeluaran (siapa bayar, berapa, untuk apa)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id     BIGINT      NOT NULL,
  paid_by      BIGINT      NOT NULL,  -- Anggota yang menalangi
  created_by   BIGINT      NOT NULL REFERENCES users (id),
  description  TEXT        NOT NULL CHECK (length(trim(description)) > 0),
  category     TEXT        NOT NULL DEFAULT 'Umum',
  amount       BIGINT      NOT NULL CHECK (amount > 0),
  split        split_type  NOT NULL DEFAULT 'equal',
  expense_date DATE        NOT NULL DEFAULT CURRENT_DATE,
  notes        TEXT,
  deleted_at   TIMESTAMPTZ,           -- Hapus lunak, riwayat tetap aman
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, group_id),
  FOREIGN KEY (group_id) REFERENCES split_groups (id) ON DELETE CASCADE,
  -- Penalang wajib anggota dari grup yang sama (dijaga foreign key komposit)
  FOREIGN KEY (paid_by, group_id) REFERENCES group_members (id, group_id)
);

CREATE INDEX IF NOT EXISTS expenses_group_date_idx
  ON expenses (group_id, expense_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS expenses_paid_by_idx ON expenses (paid_by);

-- ---------------------------------------------------------------------
-- expense_splits: porsi tiap anggota untuk satu pengeluaran
--   Jumlah share_amount semua baris HARUS sama dengan expenses.amount
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expense_splits (
  expense_id   BIGINT NOT NULL,
  group_id     BIGINT NOT NULL,
  member_id    BIGINT NOT NULL,
  share_amount BIGINT NOT NULL CHECK (share_amount >= 0),
  percentage   REAL,
  PRIMARY KEY (expense_id, member_id),
  FOREIGN KEY (expense_id, group_id)
    REFERENCES expenses (id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (member_id, group_id)
    REFERENCES group_members (id, group_id)
);

CREATE INDEX IF NOT EXISTS expense_splits_member_idx ON expense_splits (member_id);

-- ---------------------------------------------------------------------
-- settlements: pelunasan yang benar-benar sudah ditransfer
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settlements (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    BIGINT      NOT NULL,
  from_member BIGINT      NOT NULL,   -- Yang membayar utang
  to_member   BIGINT      NOT NULL,   -- Yang menerima
  amount      BIGINT      NOT NULL CHECK (amount > 0),
  note        TEXT,
  settled_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id) REFERENCES split_groups (id) ON DELETE CASCADE,
  FOREIGN KEY (from_member, group_id) REFERENCES group_members (id, group_id),
  FOREIGN KEY (to_member,   group_id) REFERENCES group_members (id, group_id),
  CHECK (from_member <> to_member)
);

CREATE INDEX IF NOT EXISTS settlements_group_idx ON settlements (group_id);

-- ---------------------------------------------------------------------
-- Trigger: total porsi harus sama dengan nominal pengeluaran.
-- Dicek saat COMMIT (DEFERRABLE) agar pengeluaran dan porsinya bisa
-- dimasukkan berurutan dalam satu transaksi.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION check_split_total() RETURNS trigger AS $$
DECLARE
  v_expense_id BIGINT;
  v_amount     BIGINT;
  v_sum        BIGINT;
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN
    v_expense_id := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    v_expense_id := OLD.expense_id;
  ELSE
    v_expense_id := NEW.expense_id;
  END IF;

  SELECT amount INTO v_amount FROM expenses WHERE id = v_expense_id;
  IF NOT FOUND THEN
    RETURN NULL;  -- Pengeluaran sudah terhapus (cascade), tidak perlu dicek
  END IF;

  SELECT COALESCE(SUM(share_amount), 0) INTO v_sum
  FROM expense_splits WHERE expense_id = v_expense_id;

  IF v_sum <> v_amount THEN
    RAISE EXCEPTION 'Total porsi (%) tidak sama dengan nominal pengeluaran (%) untuk expense_id=%',
      v_sum, v_amount, v_expense_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS expenses_split_total_chk ON expenses;
CREATE CONSTRAINT TRIGGER expenses_split_total_chk
  AFTER INSERT OR UPDATE OF amount ON expenses
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_split_total();

DROP TRIGGER IF EXISTS splits_split_total_chk ON expense_splits;
CREATE CONSTRAINT TRIGGER splits_split_total_chk
  AFTER INSERT OR UPDATE OR DELETE ON expense_splits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_split_total();

-- ---------------------------------------------------------------------
-- member_balances: saldo bersih tiap anggota
--   net > 0  : anggota berhak menerima uang
--   net < 0  : anggota masih berutang
--   Jumlah net seluruh anggota dalam satu grup selalu 0.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW member_balances AS
SELECT
  m.group_id,
  m.id AS member_id,
  m.display_name,
  COALESCE(p.paid, 0)
    - COALESCE(o.owed, 0)
    + COALESCE(s_out.total, 0)
    - COALESCE(s_in.total, 0) AS net
FROM group_members m
LEFT JOIN (
  SELECT paid_by AS member_id, SUM(amount) AS paid
  FROM expenses WHERE deleted_at IS NULL GROUP BY paid_by
) p ON p.member_id = m.id
LEFT JOIN (
  SELECT sp.member_id, SUM(sp.share_amount) AS owed
  FROM expense_splits sp
  JOIN expenses e ON e.id = sp.expense_id AND e.deleted_at IS NULL
  GROUP BY sp.member_id
) o ON o.member_id = m.id
LEFT JOIN (
  SELECT from_member AS member_id, SUM(amount) AS total
  FROM settlements GROUP BY from_member
) s_out ON s_out.member_id = m.id
LEFT JOIN (
  SELECT to_member AS member_id, SUM(amount) AS total
  FROM settlements GROUP BY to_member
) s_in ON s_in.member_id = m.id;

-- ---------------------------------------------------------------------
-- RPC Transaksi Atomik (untuk koneksi via @supabase/supabase-js)
-- Memastikan INSERT/UPDATE expenses + expense_splits berjalan dalam
-- 1 transaksi sehingga trigger DEFERRABLE check_split_total() terpenuhi.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_expense_with_splits(
  p_group_id     BIGINT,
  p_paid_by      BIGINT,
  p_created_by   BIGINT,
  p_description  TEXT,
  p_category     TEXT,
  p_amount       BIGINT,
  p_split        split_type,
  p_expense_date DATE,
  p_notes        TEXT,
  p_splits       JSONB
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expense_id BIGINT;
BEGIN
  INSERT INTO expenses (
    group_id, paid_by, created_by, description, category,
    amount, split, expense_date, notes
  )
  VALUES (
    p_group_id, p_paid_by, p_created_by, p_description, COALESCE(NULLIF(trim(p_category), ''), 'Umum'),
    p_amount, p_split, p_expense_date, p_notes
  )
  RETURNING id INTO v_expense_id;

  INSERT INTO expense_splits (expense_id, group_id, member_id, share_amount, percentage)
  SELECT
    v_expense_id,
    p_group_id,
    (elem->>'member_id')::BIGINT,
    (elem->>'share_amount')::BIGINT,
    NULLIF(elem->>'percentage', '')::REAL
  FROM jsonb_array_elements(p_splits) AS elem;

  UPDATE split_groups SET updated_at = now() WHERE id = p_group_id;

  RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION update_expense_with_splits(
  p_group_id     BIGINT,
  p_expense_id   BIGINT,
  p_paid_by      BIGINT,
  p_description  TEXT,
  p_category     TEXT,
  p_amount       BIGINT,
  p_split        split_type,
  p_expense_date DATE,
  p_notes        TEXT,
  p_splits       JSONB
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE expenses
  SET
    paid_by = p_paid_by,
    description = p_description,
    category = COALESCE(NULLIF(trim(p_category), ''), 'Umum'),
    amount = p_amount,
    split = p_split,
    expense_date = p_expense_date,
    notes = p_notes
  WHERE id = p_expense_id
    AND group_id = p_group_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  DELETE FROM expense_splits WHERE expense_id = p_expense_id;

  INSERT INTO expense_splits (expense_id, group_id, member_id, share_amount, percentage)
  SELECT
    p_expense_id,
    p_group_id,
    (elem->>'member_id')::BIGINT,
    (elem->>'share_amount')::BIGINT,
    NULLIF(elem->>'percentage', '')::REAL
  FROM jsonb_array_elements(p_splits) AS elem;

  UPDATE split_groups SET updated_at = now() WHERE id = p_group_id;

  RETURN TRUE;
END;
$$;

-- Batasi eksekusi RPC hanya untuk server (secret / service_role key)
REVOKE EXECUTE ON FUNCTION create_expense_with_splits(
  BIGINT, BIGINT, BIGINT, TEXT, TEXT, BIGINT, split_type, DATE, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_expense_with_splits(
  BIGINT, BIGINT, BIGINT, TEXT, TEXT, BIGINT, split_type, DATE, TEXT, JSONB
) TO service_role;

REVOKE EXECUTE ON FUNCTION update_expense_with_splits(
  BIGINT, BIGINT, BIGINT, TEXT, TEXT, BIGINT, split_type, DATE, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION update_expense_with_splits(
  BIGINT, BIGINT, BIGINT, TEXT, TEXT, BIGINT, split_type, DATE, TEXT, JSONB
) TO service_role;

-- Pastikan service_role memiliki akses penuh ke seluruh tabel, view, dan sequence
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

COMMIT;
