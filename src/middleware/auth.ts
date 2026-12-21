import type { Request, Response, NextFunction } from 'express';
import { getSupabaseAdmin } from '../db/supabaseClient.ts';

export interface VerifiedUser {
  uid: string;
  email: string;
  name: string | null;
  picture: string | null;
}

export interface AuthRequest extends Request {
  user?: VerifiedUser;
}

async function verifySupabaseToken(token: string): Promise<VerifiedUser | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error('SUPABASE_URL atau SUPABASE_SECRET_KEY belum terpasang di server.');
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return null;
  }
  const meta = data.user.user_metadata as Record<string, unknown> | undefined;
  const name =
    (typeof meta?.['full_name'] === 'string' && meta['full_name'].trim()) ||
    (typeof meta?.['name'] === 'string' && meta['name'].trim()) ||
    null;
  const picture =
    (typeof meta?.['avatar_url'] === 'string' && meta['avatar_url'].trim()) ||
    (typeof meta?.['picture'] === 'string' && meta['picture'].trim()) ||
    null;

  return {
    uid: data.user.id,
    email: data.user.email ?? '',
    name,
    picture,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi kosong.' });
    return;
  }

  try {
    const verified = await verifySupabaseToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk ulang.' });
      return;
    }
    req.user = verified;
    next();
  } catch (error) {
    console.error('Error verifying Supabase access token:', error);
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('SUPABASE_')) {
      res.status(503).json({
        error: 'Autentikasi Supabase belum dikonfigurasi di server.',
      });
      return;
    }
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk ulang.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }

  try {
    const verified = await verifySupabaseToken(token);
    req.user = verified ?? undefined;
  } catch {
    req.user = undefined;
  }
  next();
};
