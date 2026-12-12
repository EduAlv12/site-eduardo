// Camada de banco de dados do site pessoal.
// Desenvolvimento local: SQLite (node:sqlite, sem dependência nativa).
// Produção: Postgres quando DATABASE_URL estiver definida.
// As consultas usam "?" como placeholder; o adaptador Postgres traduz
// para $1, $2, ... automaticamente. O SQL usado é compatível com os dois
// motores (evita funções específicas de um só banco).
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

export type Row = Record<string, unknown>;

export interface AsyncDb {
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowid: number }>;
  get<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  /** Executa fn dentro de uma transação (BEGIN/COMMIT, ROLLBACK em erro). */
  transaction<T>(fn: (tx: AsyncDb) => Promise<T>): Promise<T>;
}

function pgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

// INSERTs que precisam do id gerado de volta (Postgres não devolve
// lastInsertRowid; o RETURNING resolve).
function returningId(sql: string): string | null {
  if (/^\s*INSERT\s+INTO\s+cards\b/i.test(sql)) return `${sql} RETURNING id`;
  return null;
}

class PostgresDb implements AsyncDb {
  private pool: Pool;
  constructor(url: string) {
    this.pool = new Pool({ connectionString: url, max: 10 });
  }
  async run(sql: string, params: unknown[] = []) {
    const ret = returningId(sql);
    const finalSql = ret ?? sql;
    const res = await this.pool.query(pgPlaceholders(finalSql), params as never[]);
    const lastInsertRowid = ret ? Number(res.rows[0]?.id ?? 0) : 0;
    return { changes: res.rowCount ?? 0, lastInsertRowid };
  }
  async get<T = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    const res = await this.pool.query(pgPlaceholders(sql), params as never[]);
    return res.rows[0] as T | undefined;
  }
  async all<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(pgPlaceholders(sql), params as never[]);
    return res.rows as T[];
  }
  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
  async transaction<T>(fn: (tx: AsyncDb) => Promise<T>): Promise<T> {
    // Uma conexão dedicada do pool, para que BEGIN/COMMIT valham só para ela.
    const client = await this.pool.connect();
    const tx = new PostgresTx(client);
    try {
      await client.query("BEGIN");
      const out = await fn(tx);
      await client.query("COMMIT");
      return out;
    } catch (e) {
      try { await client.query("ROLLBACK"); } catch { /* já fora da transação */ }
      throw e;
    } finally {
      client.release();
    }
  }
}

/** Adaptador de transação do Postgres: mesmas operações, numa só conexão. */
class PostgresTx implements AsyncDb {
  constructor(private client: import("pg").PoolClient) {}
  async run(sql: string, params: unknown[] = []) {
    const ret = returningId(sql);
    const finalSql = ret ?? sql;
    const res = await this.client.query(pgPlaceholders(finalSql), params as never[]);
    const lastInsertRowid = ret ? Number(res.rows[0]?.id ?? 0) : 0;
    return { changes: res.rowCount ?? 0, lastInsertRowid };
  }
  async get<T = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    const res = await this.client.query(pgPlaceholders(sql), params as never[]);
    return res.rows[0] as T | undefined;
  }
  async all<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(pgPlaceholders(sql), params as never[]);
    return res.rows as T[];
  }
  async exec(sql: string): Promise<void> {
    await this.client.query(sql);
  }
  async close(): Promise<void> {
    // A conexão é devolvida ao pool por PostgresDb.transaction; nada a fechar aqui.
  }
  async transaction<T>(fn: (tx: AsyncDb) => Promise<T>): Promise<T> {
    // Transação aninhada: participa da transação externa, sem novo BEGIN.
    return fn(this);
  }
}

class SqliteDb implements AsyncDb {
  private db: DatabaseSync;
  // Fila que serializa as transações: o SQLite aqui tem uma só conexão,
  // então duas transações simultâneas se atrapalhariam sem ela.
  private txQueue: Promise<void> = Promise.resolve();
  private txDepth = 0;
  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  }
  async run(sql: string, params: unknown[] = []) {
    const info = this.db.prepare(sql).run(...(params as never[]));
    return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
  }
  async get<T = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
    return this.db.prepare(sql).get(...(params as never[])) as T | undefined;
  }
  async all<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }
  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }
  async close(): Promise<void> {
    this.db.close();
  }
  async transaction<T>(fn: (tx: AsyncDb) => Promise<T>): Promise<T> {
    // Transação aninhada: participa da transação externa, sem novo BEGIN.
    if (this.txDepth > 0) return fn(this);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const prev = this.txQueue;
    this.txQueue = prev.then(() => gate);
    await prev;
    this.txDepth += 1;
    try {
      this.db.exec("BEGIN");
      const out = await fn(this);
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      try { this.db.exec("ROLLBACK"); } catch { /* já fora da transação */ }
      throw e;
    } finally {
      this.txDepth -= 1;
      release();
    }
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS admin (
  id INTEGER PRIMARY KEY,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY,
  name TEXT,
  bio TEXT,
  city TEXT,
  instagram TEXT,
  whatsapp TEXT,
  photo_url TEXT,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  text TEXT,
  emoji TEXT,
  link_url TEXT,
  link_label TEXT,
  type TEXT NOT NULL DEFAULT 'servico',
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

const SCHEMA_PG = SCHEMA.replace(
  /INTEGER PRIMARY KEY AUTOINCREMENT/g,
  "SERIAL PRIMARY KEY",
);

/** Abre o banco (SQLite local ou Postgres via DATABASE_URL) e aplica o schema. */
export async function openDb(): Promise<AsyncDb> {
  let db: AsyncDb;
  if (process.env.DATABASE_URL) {
    db = new PostgresDb(process.env.DATABASE_URL);
    await db.exec(SCHEMA_PG);
  } else {
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "site.db");
    db = new SqliteDb(file);
    await db.exec(SCHEMA);
  }
  try {
    await db.exec("CREATE INDEX IF NOT EXISTS idx_cards_position ON cards(position)");
    await db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token)");
  } catch {
    // índices já existem ou não puderam ser criados; segue sem eles
  }
  return db;
}

export const isPostgres = Boolean(process.env.DATABASE_URL);
