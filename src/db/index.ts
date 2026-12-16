import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _schemaInitPromise: Promise<void> | undefined;
}

export function getDatabaseUrl(): string | null {
  const url =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    '';
  return url || null;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    getDatabaseUrl() ||
      (process.env.SQL_HOST && process.env.SQL_HOST.trim().length > 0),
  );
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const dbUrl = getDatabaseUrl();
    if (dbUrl) {
      const isLocalhost =
        dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
      global._postgresPool = new Pool({
        connectionString: dbUrl,
        ssl: isLocalhost ? undefined : { rejectUnauthorized: false },
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

let _dbInstance: NodePgDatabase<typeof schema> | undefined;

export function getDb(): NodePgDatabase<typeof schema> {
  if (!_dbInstance) {
    _dbInstance = drizzle(createPool(), { schema });
  }
  return _dbInstance;
}

export const db: NodePgDatabase<typeof schema> = new Proxy(
  {} as NodePgDatabase<typeof schema>,
  {
    get(_target, prop, receiver) {
      const instance = getDb();
      const value = Reflect.get(instance, prop, receiver);
      return typeof value === 'function' ? value.bind(instance) : value;
    },
  },
);

export async function ensureDatabaseSchema(): Promise<void> {
  if (!isDatabaseConfigured()) {
    return;
  }
  if (!global._schemaInitPromise) {
    global._schemaInitPromise = (async () => {
      const pool = createPool();
      const existing = await pool.query<{ table_name: string }>(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public'
           AND table_name IN ('app_users', 'chat_histories', 'group_chats', 'complaints', 'app_settings')`,
      );

      if (existing.rows.length >= 5) {
        return;
      }

      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id SERIAL PRIMARY KEY,
          local_user_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          gender TEXT NOT NULL DEFAULT 'male',
          language TEXT NOT NULL DEFAULT 'hinglish',
          theme TEXT NOT NULL DEFAULT 'cyberpunk-neon',
          romantic_mode BOOLEAN NOT NULL DEFAULT false,
          flirt_levels JSONB NOT NULL,
          auto_voice BOOLEAN NOT NULL DEFAULT false,
          last_active TIMESTAMP NOT NULL DEFAULT NOW(),
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS chat_histories (
          id SERIAL PRIMARY KEY,
          local_user_id TEXT NOT NULL REFERENCES app_users(local_user_id) ON DELETE CASCADE,
          thread_id TEXT NOT NULL UNIQUE,
          companion_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT 'New Conversation',
          messages JSONB NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS group_chats (
          id SERIAL PRIMARY KEY,
          local_user_id TEXT NOT NULL REFERENCES app_users(local_user_id) ON DELETE CASCADE,
          group_id TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT 'Saathi Squad',
          member_ids JSONB NOT NULL,
          messages JSONB NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS complaints (
          id SERIAL PRIMARY KEY,
          local_user_id TEXT NOT NULL REFERENCES app_users(local_user_id) ON DELETE CASCADE,
          user_name TEXT NOT NULL,
          companion_id TEXT NOT NULL,
          summary TEXT NOT NULL,
          user_quote TEXT NOT NULL,
          assistant_note TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          created_at TIMESTAMP NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `);
    })().catch((err) => {
      global._schemaInitPromise = undefined;
      console.error('Automatic database schema initialization failed:', err);
      throw err;
    });
  }
  return global._schemaInitPromise;
}
