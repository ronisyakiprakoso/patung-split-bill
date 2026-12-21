export class RepositoryError extends Error {
  readonly status: number;

  constructor(message: string, status = 500, options?: ErrorOptions) {
    super(message, options);
    this.name = 'RepositoryError';
    this.status = status;
  }
}

export class DuplicateMemberNameError extends RepositoryError {
  constructor() {
    super('Nama anggota tersebut sudah ada di grup ini.', 409);
    this.name = 'DuplicateMemberNameError';
  }
}

function extractPgCode(error: unknown, depth = 0): string | null {
  if (depth > 4 || typeof error !== 'object' || error === null) return null;
  if ('code' in error && typeof (error as { code?: unknown }).code === 'string') {
    const c = (error as { code: string }).code.trim();
    if (c) return c;
  }
  if ('cause' in error) {
    return extractPgCode((error as { cause?: unknown }).cause, depth + 1);
  }
  return null;
}

function extractMessage(error: unknown, depth = 0): string {
  if (depth > 4 || typeof error !== 'object' || error === null) return '';
  if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
    const msg = (error as { message: string }).message;
    if (msg) return msg;
  }
  if ('cause' in error) {
    return extractMessage((error as { cause?: unknown }).cause, depth + 1);
  }
  return '';
}

function extractDetails(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  if ('details' in error && typeof (error as { details?: unknown }).details === 'string') {
    return (error as { details: string }).details;
  }
  return '';
}

export function mapDbError(error: unknown, fallbackMessage: string): RepositoryError {
  if (error instanceof RepositoryError) return error;

  const code = extractPgCode(error);
  const rawMsg = extractMessage(error).toLowerCase();
  const details = extractDetails(error).toLowerCase();
  const combined = `${rawMsg} ${details}`;

  if (code === '42P01' || code === 'PGRST205') {
    return new RepositoryError(
      'Tabel belum tersedia di database Supabase. Silakan jalankan file supabase/schema.sql di Supabase SQL Editor.',
      500,
      { cause: error },
    );
  }

  if (code === '42703' || code === 'PGRST204') {
    return new RepositoryError(
      'Kolom tabel di Supabase belum sesuai dengan versi aplikasi. Silakan jalankan ulang file supabase/schema.sql di Supabase SQL Editor.',
      500,
      { cause: error },
    );
  }

  if (code === '42883' || code === 'PGRST202') {
    return new RepositoryError(
      'Fungsi RPC database belum tersedia di Supabase. Silakan jalankan ulang bagian terbaru file supabase/schema.sql di Supabase SQL Editor.',
      500,
      { cause: error },
    );
  }

  if (code === '42501' || combined.includes('permission denied') || combined.includes('row-level security')) {
    return new RepositoryError(
      'Izin akses tabel di Supabase ditolak (RLS/permission). Pastikan Anda memakai SUPABASE_SECRET_KEY (bukan publishable key) di server.',
      403,
      { cause: error },
    );
  }

  if (code === '28P01' || combined.includes('password authentication failed')) {
    return new RepositoryError(
      'Password koneksi database Supabase tidak valid. Periksa kembali nilai DATABASE_URL Anda.',
      500,
      { cause: error },
    );
  }

  if (
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    combined.includes('invalid api key') ||
    combined.includes('no api key') ||
    combined.includes('secret api key') ||
    combined.includes('forbidden') ||
    combined.includes('jwt') ||
    combined.includes('unauthorized')
  ) {
    return new RepositoryError(
      'Kunci API Supabase tidak valid atau ditolak. Periksa kembali nilai SUPABASE_URL dan SUPABASE_SECRET_KEY di pengaturan server.',
      500,
      { cause: error },
    );
  }

  if (
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    combined.includes('timeout') ||
    combined.includes('connection refused') ||
    combined.includes('getaddrinfo') ||
    combined.includes('fetch failed')
  ) {
    return new RepositoryError(
      'Tidak dapat terhubung ke server Supabase. Periksa koneksi jaringan atau konfigurasi SUPABASE_URL / DATABASE_URL.',
      503,
      { cause: error },
    );
  }

  if (code === '23514' || code === 'check_violation') {
    return new RepositoryError(
      'Data tidak memenuhi aturan validasi database. Periksa nominal dan rincian pembagian.',
      400,
      { cause: error },
    );
  }

  if (code === '23505') {
    return new RepositoryError(
      'Data yang sama sudah tercatat di database.',
      409,
      { cause: error },
    );
  }

  if (combined.includes('ssl')) {
    return new RepositoryError(
      'Koneksi SSL ke database Supabase gagal. Pastikan URI koneksi Supabase sudah benar.',
      500,
      { cause: error },
    );
  }

  const codeSuffix = code ? ` (kode: ${code})` : '';
  return new RepositoryError(`${fallbackMessage}${codeSuffix}`, 500, { cause: error });
}
