import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isDatabaseConfigured(): boolean {
  const url = process.env['DATABASE_URL'];
  return typeof url === 'string' && url.trim().length > 0;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) {
    return false;
  }
  return true;
}

export function getDb() {
  const connectionString = process.env['DATABASE_URL'];
  if (!connectionString || !connectionString.trim()) {
    return null;
  }

  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }

  return drizzle(global._postgresPool, { schema });
}
