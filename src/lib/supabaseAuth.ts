import {
  createClient,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
}

export function mapSupabaseUser(user: User | null): AuthUser | null {
  if (!user) return null;
  const meta = user.user_metadata as Record<string, unknown> | undefined;
  const rawName =
    (typeof meta?.['full_name'] === 'string' && meta['full_name']) ||
    (typeof meta?.['name'] === 'string' && meta['name']) ||
    null;
  const rawPic =
    (typeof meta?.['avatar_url'] === 'string' && meta['avatar_url']) ||
    (typeof meta?.['picture'] === 'string' && meta['picture']) ||
    null;
  return {
    id: user.id,
    email: user.email ?? '',
    displayName: rawName ? rawName.trim() : null,
    photoUrl: rawPic ? rawPic.trim() : null,
  };
}

let clientPromise: Promise<SupabaseClient | null> | null = null;
let cachedClient: SupabaseClient | null = null;

function createBrowserSupabase(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

function readBuildTimeConfig(): { url: string; key: string } | null {
  const url = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const key = String(
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      import.meta.env.VITE_SUPABASE_ANON_KEY ??
      '',
  ).trim();
  if (url && key) return { url, key };
  return null;
}

export async function getSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return cachedClient;
  if (!clientPromise) {
    clientPromise = (async () => {
      const envCfg = readBuildTimeConfig();
      if (envCfg) {
        cachedClient = createBrowserSupabase(envCfg.url, envCfg.key);
        return cachedClient;
      }
      try {
        const res = await fetch('/api/meta', { cache: 'no-store' });
        if (!res.ok) {
          clientPromise = null;
          return null;
        }
        const data = (await res.json()) as {
          supabaseUrl?: string | null;
          supabasePublishableKey?: string | null;
        };
        const url = String(data.supabaseUrl ?? '').trim();
        const key = String(data.supabasePublishableKey ?? '').trim();
        if (!url || !key) {
          clientPromise = null;
          return null;
        }
        cachedClient = createBrowserSupabase(url, key);
        return cachedClient;
      } catch {
        clientPromise = null;
        return null;
      }
    })();
  }
  return clientPromise;
}

async function requireClient(): Promise<SupabaseClient> {
  const client = await getSupabaseBrowserClient();
  if (!client) {
    throw new Error(
      'Login Supabase belum aktif. Pastikan SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY (atau VITE_SUPABASE_URL & VITE_SUPABASE_PUBLISHABLE_KEY) sudah diisi di server.',
    );
  }
  return client;
}

export async function signInWithGoogle() {
  const client = await requireClient();
  const redirectTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string): Promise<Session | null> {
  const client = await requireClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data.session;
}

export async function registerWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<{ session: Session | null; needsEmailConfirmation: boolean }> {
  const client = await requireClient();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: name.trim(),
        name: name.trim(),
      },
    },
  });
  if (error) throw error;
  return {
    session: data.session,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function logOut() {
  const client = await getSupabaseBrowserClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function getAccessToken(): Promise<string | null> {
  const client = await getSupabaseBrowserClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export function getFriendlyAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Email atau kata sandi tidak cocok.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email belum dikonfirmasi. Silakan cek kotak masuk email Anda terlebih dahulu.';
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return 'Email tersebut sudah terdaftar. Silakan masuk.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return 'Kata sandi minimal 6 karakter.';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Format email tidak valid.';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Login Google belum diaktifkan di Supabase Dashboard (Authentication → Providers → Google).';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan. Silakan tunggu beberapa saat.';
  }
  return msg || 'Gagal masuk. Silakan coba lagi.';
}
