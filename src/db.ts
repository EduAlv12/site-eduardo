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
  if (/^\s*INSERT\s+INTO\s+(cards|faqs|testimonials|steps)\b/i.test(sql)) return `${sql} RETURNING id`;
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
  hours TEXT,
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
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS faqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  text TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  text TEXT,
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

export const DEFAULT_SETTINGS: Record<string, string> = {
  show_how_it_works: "1",
  show_faq: "1",
  show_testimonials: "1",
  sound_default: "1",
  quote_template: "Olá, Eduardo! Quero um orçamento de {servico}.",
};

const SEED_FAQS = [
  {
    question: "Quanto tempo leva o serviço?",
    answer: "O prazo depende do aparelho e do serviço. Fale comigo no WhatsApp para combinar o prazo do seu caso.",
  },
  {
    question: "O desbloqueio tem garantia?",
    answer: "Sim, o serviço tem garantia. Os detalhes são combinados no atendimento.",
  },
  {
    question: "Preciso levar o aparelho até você?",
    answer: "A gente combina a melhor forma no atendimento, pelo WhatsApp ou Instagram.",
  },
];

const SEED_STEPS = [
  {
    title: "Entre em contato",
    text: "Fale comigo no WhatsApp ou no Instagram e conte o que o seu aparelho precisa.",
  },
  {
    title: "Combine o serviço",
    text: "A gente combina o serviço, o prazo e o valor antes de qualquer coisa.",
  },
  {
    title: "Receba de volta funcionando",
    text: "Seu aparelho volta para você limpo, desbloqueado e funcionando como novo.",
  },
];

/**
 * Semeia os conteúdos extras (settings, FAQs e passos) em toda subida.
 * Não depende do perfil existir e não toca em profile, cards, admin
 * nem sessions: só preenche o que ainda está vazio/ausente.
 * Depoimentos nascem vazios — só aparecem quando o Eduardo cadastrar.
 */
export async function seedExtras(db: AsyncDb): Promise<void> {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const existing = await db.get("SELECT key FROM settings WHERE key = ?", [key]);
    if (!existing) {
      await db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [key, value]);
    }
  }
  const ts = new Date().toISOString();
  const faqCount = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM faqs");
  if (!faqCount || Number(faqCount.n) === 0) {
    for (let i = 0; i < SEED_FAQS.length; i++) {
      const f = SEED_FAQS[i];
      await db.run(
        "INSERT INTO faqs (question, answer, position, visible, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
        [f.question, f.answer, i, ts, ts],
      );
    }
  }
  const stepCount = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM steps");
  if (!stepCount || Number(stepCount.n) === 0) {
    for (let i = 0; i < SEED_STEPS.length; i++) {
      const s = SEED_STEPS[i];
      await db.run(
        "INSERT INTO steps (title, text, position, visible, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
        [s.title, s.text, i, ts, ts],
      );
    }
  }
}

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
  // Migração: coluna hours no perfil, para bancos criados antes dela.
  // Sem IF NOT EXISTS (o SQLite não aceita nessa sintaxe): se a coluna
  // já existir, o ALTER falha e o erro é ignorado.
  try {
    await db.exec("ALTER TABLE profile ADD COLUMN hours TEXT");
  } catch {
    // coluna já existe; nada a migrar
  }
  try {
    await db.exec("CREATE INDEX IF NOT EXISTS idx_cards_position ON cards(position)");
    await db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token)");
    await db.exec("CREATE INDEX IF NOT EXISTS idx_faqs_position ON faqs(position)");
    await db.exec("CREATE INDEX IF NOT EXISTS idx_testimonials_position ON testimonials(position)");
    await db.exec("CREATE INDEX IF NOT EXISTS idx_steps_position ON steps(position)");
  } catch {
    // índices já existem ou não puderam ser criados; segue sem eles
  }
  await seedExtras(db);
  return db;
}

export const isPostgres = Boolean(process.env.DATABASE_URL);
