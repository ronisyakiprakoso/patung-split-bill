import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresPoolUrl: string | undefined;
}

export function isValidPostgresUrl(raw: string | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  } catch {
    return false;
  }
}

export function getDatabaseConfigIssue(): 'missing' | 'invalid_url' | null {
  const url = process.env['DATABASE_URL']?.trim();
  if (!url) return 'missing';
  if (!isValidPostgresUrl(url)) return 'invalid_url';
  return null;
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseConfigIssue() === null;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    return false;
  }
  return true;
}

export function getDb() {
  const connectionString = process.env['DATABASE_URL']?.trim();
  if (!isValidPostgresUrl(connectionString)) {
    return null;
  }

  if (!global._postgresPool || global._postgresPoolUrl !== connectionString) {
    global._postgresPool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: 10,
      connectionTimeoutMillis: 15000,
    });
    global._postgresPoolUrl = connectionString;

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }

  return drizzle(global._postgresPool, { schema });
}
