import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function isValidSupabaseUrl(raw: string | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSupabaseRestConfigured(): boolean {
  const url = process.env['SUPABASE_URL']?.trim();
  const secret =
    process.env['SUPABASE_SECRET_KEY']?.trim() ||
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  return isValidSupabaseUrl(url) && Boolean(secret);
}

/**
 * Server-side Supabase client using secret/service-role key.
 * NEVER import this file in client-side components.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL']?.trim();
  const secret =
    process.env['SUPABASE_SECRET_KEY']?.trim() ||
    process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();

  if (!isValidSupabaseUrl(url) || !secret) return null;

  const cacheSignature = `${url}:${secret.slice(0, 8)}`;
  if (!cachedClient || cachedKey !== cacheSignature) {
    cachedClient = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedKey = cacheSignature;
  }

  return cachedClient;
}
