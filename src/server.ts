// Site pessoal — Eduardo Alves (API Express + SQLite local / Postgres via DATABASE_URL)
// Rotas públicas: /api/site. Administração: /api/admin/* (sessão por cookie).
import express, { NextFunction, Request, Response } from "express";
import path from "node:path";
import crypto from "node:crypto";
import { AsyncDb, DEFAULT_SETTINGS, openDb, Row } from "./db.js";

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || "site-eduardo-segredo-local";
const SESSION_DAYS = 7;
const IS_PRODUCTION = process.env.NODE_ENV === "production";

if (!process.env.SESSION_SECRET) {
  console.warn(
    "Aviso: SESSION_SECRET não definida; usando segredo local de desenvolvimento. " +
      "Defina SESSION_SECRET em produção.",
  );
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "256kb" }));

// A API nunca é cacheada: depois de salvar no painel, a página pública
// e o próprio painel sempre mostram os dados atuais, sem versão antiga.
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// ---------- utilidades ----------

function nowIso(): string {
  return new Date().toISOString();
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const hash = hashPassword(password, salt);
  const a = Buffer.from(hash);
  const b = Buffer.from(storedHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function signToken(token: string): string {
  return crypto.createHmac("sha256", SESSION_SECRET).update(token).digest("hex").slice(0, 16);
}

function sessionCookieValue(token: string): string {
  const secure = IS_PRODUCTION ? "; Secure" : "";
  return `session=${token}.${signToken(token)}; HttpOnly; Path=/; Max-Age=${SESSION_DAYS * 86400}; SameSite=Lax${secure}`;
}

function clearSessionCookieValue(): string {
  const secure = IS_PRODUCTION ? "; Secure" : "";
  return `session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

async function createSession(res: Response): Promise<void> {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await db.run("INSERT INTO sessions (token, expires_at) VALUES (?, ?)", [token, expires]);
  res.setHeader("Set-Cookie", sessionCookieValue(token));
}

// Valida o cookie de sessão: assinatura, existência no banco e expiração.
// Devolve true quando a sessão é válida (e apaga sessões expiradas).
async function validSession(req: Request): Promise<boolean> {
  const raw = parseCookies(req).session;
  if (!raw) return false;
  const [token, sig] = raw.split(".");
  if (!token || sig !== signToken(token)) return false;
  const sess = await db.get<{ expires_at: string }>(
    "SELECT expires_at FROM sessions WHERE token = ?",
    [token],
  );
  if (!sess) return false;
  if (new Date(sess.expires_at).getTime() < Date.now()) {
    await db.run("DELETE FROM sessions WHERE token = ?", [token]);
    return false;
  }
  return true;
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!(await validSession(req))) {
    return res.status(401).json({ error: "Não autenticado." });
  }
  next();
}

let db: AsyncDb;

// Erro com status HTTP, usado para devolver 400/404/409/429.
class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

// Valida uma string de entrada: devolve a string aparada, "" quando ausente
// (campo opcional) ou lança 400 quando não é string ou passa do limite.
function cleanString(value: unknown, max: number, field: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ApiError(400, `Campo "${field}" inválido.`);
  const s = value.trim();
  if (s.length > max) throw new ApiError(400, `Campo "${field}" muito longo (máx. ${max} caracteres).`);
  return s;
}

function isCardType(value: unknown): value is "servico" | "link" | "texto" {
  return value === "servico" || value === "link" || value === "texto";
}

function publicCard(row: Row) {
  return {
    id: Number(row.id),
    title: String(row.title),
    text: (row.text as string | null) ?? "",
    emoji: (row.emoji as string | null) ?? "",
    link_url: (row.link_url as string | null) ?? "",
    link_label: (row.link_label as string | null) ?? "",
    type: String(row.type),
    position: Number(row.position),
    visible: Number(row.visible) === 1,
  };
}

function publicProfile(row: Row | undefined) {
  if (!row) {
    return { name: "", bio: "", city: "", instagram: "", whatsapp: "", photo_url: "", hours: "" };
  }
  return {
    name: (row.name as string | null) ?? "",
    bio: (row.bio as string | null) ?? "",
    city: (row.city as string | null) ?? "",
    instagram: (row.instagram as string | null) ?? "",
    whatsapp: (row.whatsapp as string | null) ?? "",
    photo_url: (row.photo_url as string | null) ?? "",
    hours: (row.hours as string | null) ?? "",
  };
}

function publicStep(row: Row) {
  return {
    id: Number(row.id),
    title: String(row.title),
    text: (row.text as string | null) ?? "",
    position: Number(row.position),
    visible: Number(row.visible) === 1,
  };
}

function publicFaq(row: Row) {
  return {
    id: Number(row.id),
    question: String(row.question),
    answer: (row.answer as string | null) ?? "",
    position: Number(row.position),
    visible: Number(row.visible) === 1,
  };
}

function publicTestimonial(row: Row) {
  return {
    id: Number(row.id),
    name: (row.name as string | null) ?? "",
    text: String(row.text),
    position: Number(row.position),
    visible: Number(row.visible) === 1,
  };
}

// ---------- settings ----------

const SETTING_KEYS = ["show_how_it_works", "show_faq", "show_testimonials", "sound_default", "quote_template"] as const;
type SettingKey = (typeof SETTING_KEYS)[number];
const TOGGLE_KEYS: SettingKey[] = ["show_how_it_works", "show_faq", "show_testimonials", "sound_default"];

function parseToggle(value: unknown, field: string): boolean {
  if (typeof value === "boolean") return value;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  throw new ApiError(400, `Campo "${field}" inválido: use verdadeiro ou falso.`);
}

async function readSettings(): Promise<{
  show_how_it_works: boolean;
  show_faq: boolean;
  show_testimonials: boolean;
  sound_default: boolean;
  quote_template: string;
}> {
  const rows = await db.all<{ key: string; value: string }>("SELECT key, value FROM settings");
  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of rows) map[String(r.key)] = String(r.value);
  return {
    show_how_it_works: map.show_how_it_works !== "0" && map.show_how_it_works !== "false",
    show_faq: map.show_faq !== "0" && map.show_faq !== "false",
    show_testimonials: map.show_testimonials !== "0" && map.show_testimonials !== "false",
    sound_default: map.sound_default !== "0" && map.sound_default !== "false",
    quote_template: map.quote_template,
  };
}

// ---------- seed (só na primeira subida, quando o perfil está vazio) ----------

const SEED_PROFILE = {
  name: "Eduardo Alves",
  city: "Ribeirão das Neves – MG",
  bio: "Trabalho com desbloqueio de PS2 e Xbox 360 e limpeza de eletrônicos, em Ribeirão das Neves – MG. Atendimento cuidadoso e de confiança, para o seu videogame voltar a funcionar como novo.",
  instagram: "",
  whatsapp: "",
  photo_url: "",
};

const SEED_CARDS = [
  {
    title: "Desbloqueio de PS2",
    text: "Desbloqueio completo do PlayStation 2 para rodar seus jogos com praticidade, feito com cuidado e garantia do serviço.",
    emoji: "🎮",
    type: "servico",
  },
  {
    title: "Desbloqueio de Xbox 360",
    text: "Desbloqueio do Xbox 360 para aproveitar seus jogos favoritos, com instalação cuidadosa e suporte após o serviço.",
    emoji: "🕹️",
    type: "servico",
  },
  {
    title: "Limpeza de eletrônicos",
    text: "Limpeza interna e externa de videogames e eletrônicos, removendo poeira e sujeira para melhorar o desempenho e a vida útil do aparelho.",
    emoji: "✨",
    type: "servico",
  },
];

async function seedIfEmpty(): Promise<void> {
  const existing = await db.get("SELECT id FROM profile WHERE id = 1");
  if (existing) return;
  const ts = nowIso();
  await db.run(
    "INSERT INTO profile (id, name, bio, city, instagram, whatsapp, photo_url, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?)",
    [SEED_PROFILE.name, SEED_PROFILE.bio, SEED_PROFILE.city, SEED_PROFILE.instagram, SEED_PROFILE.whatsapp, SEED_PROFILE.photo_url, ts],
  );
  const count = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM cards");
  if (!count || Number(count.n) === 0) {
    for (let i = 0; i < SEED_CARDS.length; i++) {
      const c = SEED_CARDS[i];
      await db.run(
        "INSERT INTO cards (title, text, emoji, link_url, link_label, type, position, visible, created_at, updated_at) VALUES (?, ?, ?, '', '', ?, ?, 1, ?, ?)",
        [c.title, c.text, c.emoji, c.type, i, ts, ts],
      );
    }
  }
}

// ---------- limite de tentativas de login (5 falhas por IP em 15 min) ----------

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const loginFailures = new Map<string, { count: number; first: number }>();

function loginBlocked(ip: string): boolean {
  const rec = loginFailures.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > LOGIN_WINDOW_MS) {
    loginFailures.delete(ip);
    return false;
  }
  return rec.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(ip: string): void {
  const rec = loginFailures.get(ip);
  if (!rec || Date.now() - rec.first > LOGIN_WINDOW_MS) {
    loginFailures.set(ip, { count: 1, first: Date.now() });
  } else {
    rec.count += 1;
  }
}

// ---------- API pública ----------

app.get("/api/site", async (_req, res) => {
  const profile = await db.get("SELECT * FROM profile WHERE id = 1");
  const rows = await db.all(
    "SELECT * FROM cards WHERE visible = 1 ORDER BY position ASC, id ASC",
  );
  const steps = await db.all(
    "SELECT * FROM steps WHERE visible = 1 ORDER BY position ASC, id ASC",
  );
  const faqs = await db.all(
    "SELECT * FROM faqs WHERE visible = 1 ORDER BY position ASC, id ASC",
  );
  const testimonials = await db.all(
    "SELECT * FROM testimonials WHERE visible = 1 ORDER BY position ASC, id ASC",
  );
  res.json({
    profile: publicProfile(profile),
    cards: rows.map(publicCard),
    steps: steps.map(publicStep),
    faqs: faqs.map(publicFaq),
    testimonials: testimonials.map(publicTestimonial),
    settings: await readSettings(),
  });
});

// ---------- API de administração ----------

app.get("/api/admin/status", async (req, res) => {
  const admin = await db.get("SELECT id FROM admin WHERE id = 1");
  res.json({ hasPassword: Boolean(admin), authenticated: await validSession(req) });
});

app.post("/api/admin/setup", async (req, res) => {
  const existing = await db.get("SELECT id FROM admin WHERE id = 1");
  if (existing) return res.status(409).json({ error: "A senha de administração já foi criada." });
  const password = req.body?.password;
  const confirm = req.body?.confirm;
  if (typeof password !== "string" || typeof confirm !== "string") {
    return res.status(400).json({ error: "Informe a senha e a confirmação." });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: "A senha deve ter no mínimo 8 caracteres." });
  }
  if (password !== confirm) {
    return res.status(400).json({ error: "As senhas não conferem." });
  }
  const salt = crypto.randomBytes(16).toString("hex");
  await db.run("INSERT INTO admin (id, password_hash, salt, created_at) VALUES (1, ?, ?, ?)", [
    hashPassword(password, salt),
    salt,
    nowIso(),
  ]);
  await createSession(res);
  res.status(201).json({ ok: true });
});

app.post("/api/admin/login", async (req, res) => {
  const ip = req.ip ?? "desconhecido";
  if (loginBlocked(ip)) {
    return res.status(429).json({ error: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
  }
  const admin = await db.get<Row>("SELECT * FROM admin WHERE id = 1");
  const password = req.body?.password;
  if (!admin || typeof password !== "string" || !verifyPassword(password, String(admin.salt), String(admin.password_hash))) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: "Senha incorreta." });
  }
  loginFailures.delete(ip);
  await createSession(res);
  res.json({ ok: true });
});

app.post("/api/admin/logout", async (req, res) => {
  const raw = parseCookies(req).session || "";
  const token = raw.split(".")[0];
  if (token) await db.run("DELETE FROM sessions WHERE token = ?", [token]);
  res.setHeader("Set-Cookie", clearSessionCookieValue());
  res.json({ ok: true });
});

app.get("/api/admin/content", requireAuth, async (_req, res) => {
  const profile = await db.get("SELECT * FROM profile WHERE id = 1");
  const rows = await db.all("SELECT * FROM cards ORDER BY position ASC, id ASC");
  const steps = await db.all("SELECT * FROM steps ORDER BY position ASC, id ASC");
  const faqs = await db.all("SELECT * FROM faqs ORDER BY position ASC, id ASC");
  const testimonials = await db.all("SELECT * FROM testimonials ORDER BY position ASC, id ASC");
  res.json({
    profile: publicProfile(profile),
    cards: rows.map(publicCard),
    steps: steps.map(publicStep),
    faqs: faqs.map(publicFaq),
    testimonials: testimonials.map(publicTestimonial),
    settings: await readSettings(),
  });
});

app.put("/api/admin/profile", requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const current = await db.get("SELECT * FROM profile WHERE id = 1");
  const cur = publicProfile(current);
  const next = {
    name: body.name === undefined ? cur.name : cleanString(body.name, 500, "nome"),
    bio: body.bio === undefined ? cur.bio : cleanString(body.bio, 2000, "bio"),
    city: body.city === undefined ? cur.city : cleanString(body.city, 500, "cidade"),
    instagram: body.instagram === undefined ? cur.instagram : cleanString(body.instagram, 500, "instagram"),
    whatsapp: body.whatsapp === undefined ? cur.whatsapp : cleanString(body.whatsapp, 500, "whatsapp"),
    photo_url: body.photo_url === undefined ? cur.photo_url : cleanString(body.photo_url, 500, "foto"),
    hours: body.hours === undefined ? cur.hours : cleanString(body.hours, 500, "horário"),
  };
  const ts = nowIso();
  if (current) {
    await db.run(
      "UPDATE profile SET name = ?, bio = ?, city = ?, instagram = ?, whatsapp = ?, photo_url = ?, hours = ?, updated_at = ? WHERE id = 1",
      [next.name, next.bio, next.city, next.instagram, next.whatsapp, next.photo_url, next.hours, ts],
    );
  } else {
    await db.run(
      "INSERT INTO profile (id, name, bio, city, instagram, whatsapp, photo_url, hours, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)",
      [next.name, next.bio, next.city, next.instagram, next.whatsapp, next.photo_url, next.hours, ts],
    );
  }
  res.json({ ok: true, profile: next });
});

app.put("/api/admin/settings", requireAuth, async (req, res) => {
  const body = req.body ?? {};
  for (const key of Object.keys(body)) {
    if (!(SETTING_KEYS as readonly string[]).includes(key)) {
      throw new ApiError(400, `Configuração "${key}" desconhecida.`);
    }
  }
  for (const key of TOGGLE_KEYS) {
    if (body[key] !== undefined) {
      const value = parseToggle(body[key], key) ? "1" : "0";
      const existing = await db.get("SELECT key FROM settings WHERE key = ?", [key]);
      if (existing) {
        await db.run("UPDATE settings SET value = ? WHERE key = ?", [value, key]);
      } else {
        await db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [key, value]);
      }
    }
  }
  if (body.quote_template !== undefined) {
    const value = cleanString(body.quote_template, 500, "modelo da mensagem");
    const existing = await db.get("SELECT key FROM settings WHERE key = ?", ["quote_template"]);
    if (existing) {
      await db.run("UPDATE settings SET value = ? WHERE key = ?", [value, "quote_template"]);
    } else {
      await db.run("INSERT INTO settings (key, value) VALUES (?, ?)", ["quote_template", value]);
    }
  }
  res.json({ ok: true, settings: await readSettings() });
});

app.post("/api/admin/cards", requireAuth, async (req, res) => {
  const body = req.body ?? {};
  const title = cleanString(body.title, 200, "título");
  if (!title) throw new ApiError(400, "O título do card é obrigatório.");
  const text = cleanString(body.text, 1000, "texto");
  const emoji = cleanString(body.emoji, 10, "emoji");
  const linkUrl = cleanString(body.link_url, 500, "link");
  const linkLabel = cleanString(body.link_label, 100, "rótulo do link");
  const type = body.type === undefined ? "servico" : body.type;
  if (!isCardType(type)) throw new ApiError(400, "Tipo de card inválido.");
  const visible = body.visible === undefined ? 1 : body.visible ? 1 : 0;
  const max = await db.get<{ m: number | null }>("SELECT MAX(position) AS m FROM cards");
  const position = (max?.m ?? -1) + 1;
  const ts = nowIso();
  const info = await db.run(
    "INSERT INTO cards (title, text, emoji, link_url, link_label, type, position, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [title, text, emoji, linkUrl, linkLabel, type, position, visible, ts, ts],
  );
  const row = await db.get("SELECT * FROM cards WHERE id = ?", [info.lastInsertRowid]);
  res.status(201).json({ ok: true, card: row ? publicCard(row) : null });
});

app.put("/api/admin/cards/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(400, "Id de card inválido.");
  const current = await db.get("SELECT * FROM cards WHERE id = ?", [id]);
  if (!current) throw new ApiError(404, "Card não encontrado.");
  const body = req.body ?? {};
  const title = body.title === undefined ? String(current.title) : cleanString(body.title, 200, "título");
  if (!title) throw new ApiError(400, "O título do card é obrigatório.");
  const text = body.text === undefined ? ((current.text as string | null) ?? "") : cleanString(body.text, 1000, "texto");
  const emoji = body.emoji === undefined ? ((current.emoji as string | null) ?? "") : cleanString(body.emoji, 10, "emoji");
  const linkUrl = body.link_url === undefined ? ((current.link_url as string | null) ?? "") : cleanString(body.link_url, 500, "link");
  const linkLabel = body.link_label === undefined ? ((current.link_label as string | null) ?? "") : cleanString(body.link_label, 100, "rótulo do link");
  const type = body.type === undefined ? String(current.type) : body.type;
  if (!isCardType(type)) throw new ApiError(400, "Tipo de card inválido.");
  const visible = body.visible === undefined ? Number(current.visible) : body.visible ? 1 : 0;
  const position = body.position === undefined ? Number(current.position) : Number(body.position);
  if (!Number.isInteger(position)) throw new ApiError(400, "Posição inválida.");
  await db.run(
    "UPDATE cards SET title = ?, text = ?, emoji = ?, link_url = ?, link_label = ?, type = ?, position = ?, visible = ?, updated_at = ? WHERE id = ?",
    [title, text, emoji, linkUrl, linkLabel, type, position, visible, nowIso(), id],
  );
  const row = await db.get("SELECT * FROM cards WHERE id = ?", [id]);
  res.json({ ok: true, card: row ? publicCard(row) : null });
});

app.delete("/api/admin/cards/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new ApiError(400, "Id de card inválido.");
  const info = await db.run("DELETE FROM cards WHERE id = ?", [id]);
  if (info.changes === 0) throw new ApiError(404, "Card não encontrado.");
  res.json({ ok: true });
});

app.post("/api/admin/cards/reorder", requireAuth, async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((v) => Number.isInteger(v))) {
    throw new ApiError(400, "Informe a lista de ids dos cards na nova ordem.");
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.run("UPDATE cards SET position = ?, updated_at = ? WHERE id = ?", [i, nowIso(), ids[i]]);
    }
  });
  res.json({ ok: true });
});

// ---------- CRUD de passos, FAQs e depoimentos (mesmo padrão dos cards) ----------

interface ItemField {
  name: string;
  max: number;
  label: string;
  required?: boolean;
}

interface ItemConfig {
  base: string;
  table: string;
  singular: string;
  responseKey: string;
  fields: ItemField[];
  toPublic: (row: Row) => Record<string, unknown>;
}

function registerItemCrud(cfg: ItemConfig): void {
  const { base, table, singular, responseKey, fields, toPublic } = cfg;

  app.post(base, requireAuth, async (req, res) => {
    const body = req.body ?? {};
    const values: Record<string, string> = {};
    for (const f of fields) {
      values[f.name] = cleanString(body[f.name], f.max, f.label);
      if (f.required && !values[f.name]) {
        throw new ApiError(400, `O campo "${f.label}" é obrigatório.`);
      }
    }
    const visible = body.visible === undefined ? 1 : body.visible ? 1 : 0;
    const max = await db.get<{ m: number | null }>(`SELECT MAX(position) AS m FROM ${table}`);
    const position = (max?.m ?? -1) + 1;
    const ts = nowIso();
    const cols = fields.map((f) => f.name).join(", ");
    const placeholders = fields.map(() => "?").join(", ");
    const info = await db.run(
      `INSERT INTO ${table} (${cols}, position, visible, created_at, updated_at) VALUES (${placeholders}, ?, ?, ?, ?)`,
      [...fields.map((f) => values[f.name]), position, visible, ts, ts],
    );
    const row = await db.get(`SELECT * FROM ${table} WHERE id = ?`, [info.lastInsertRowid]);
    res.status(201).json({ ok: true, [responseKey]: row ? toPublic(row) : null });
  });

  app.put(`${base}/:id`, requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new ApiError(400, `Id de ${singular} inválido.`);
    const current = await db.get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!current) throw new ApiError(404, `${singular[0].toUpperCase() + singular.slice(1)} não encontrado.`);
    const body = req.body ?? {};
    const values: Record<string, string> = {};
    for (const f of fields) {
      values[f.name] =
        body[f.name] === undefined
          ? ((current[f.name] as string | null) ?? "")
          : cleanString(body[f.name], f.max, f.label);
      if (f.required && !values[f.name]) {
        throw new ApiError(400, `O campo "${f.label}" é obrigatório.`);
      }
    }
    const visible = body.visible === undefined ? Number(current.visible) : body.visible ? 1 : 0;
    const position = body.position === undefined ? Number(current.position) : Number(body.position);
    if (!Number.isInteger(position)) throw new ApiError(400, "Posição inválida.");
    const sets = fields.map((f) => `${f.name} = ?`).join(", ");
    await db.run(
      `UPDATE ${table} SET ${sets}, position = ?, visible = ?, updated_at = ? WHERE id = ?`,
      [...fields.map((f) => values[f.name]), position, visible, nowIso(), id],
    );
    const row = await db.get(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    res.json({ ok: true, [responseKey]: row ? toPublic(row) : null });
  });

  app.delete(`${base}/:id`, requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new ApiError(400, `Id de ${singular} inválido.`);
    const info = await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
    if (info.changes === 0) throw new ApiError(404, `${singular[0].toUpperCase() + singular.slice(1)} não encontrado.`);
    res.json({ ok: true });
  });

  app.post(`${base}/reorder`, requireAuth, async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((v) => Number.isInteger(v))) {
      throw new ApiError(400, `Informe a lista de ids na nova ordem.`);
    }
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) {
        await tx.run(`UPDATE ${table} SET position = ?, updated_at = ? WHERE id = ?`, [i, nowIso(), ids[i]]);
      }
    });
    res.json({ ok: true });
  });
}

registerItemCrud({
  base: "/api/admin/steps",
  table: "steps",
  singular: "passo",
  responseKey: "step",
  fields: [
    { name: "title", max: 200, label: "título", required: true },
    { name: "text", max: 1000, label: "texto" },
  ],
  toPublic: publicStep,
});

registerItemCrud({
  base: "/api/admin/faqs",
  table: "faqs",
  singular: "pergunta",
  responseKey: "faq",
  fields: [
    { name: "question", max: 300, label: "pergunta", required: true },
    { name: "answer", max: 2000, label: "resposta" },
  ],
  toPublic: publicFaq,
});

registerItemCrud({
  base: "/api/admin/testimonials",
  table: "testimonials",
  singular: "depoimento",
  responseKey: "testimonial",
  fields: [
    { name: "name", max: 200, label: "nome" },
    { name: "text", max: 1000, label: "texto", required: true },
  ],
  toPublic: publicTestimonial,
});

// ---------- frontend estático ----------

app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "admin.html"));
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Rota não encontrada." });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Erro interno do servidor." });
});

async function main() {
  db = await openDb();
  await seedIfEmpty();
  app.listen(PORT, () => {
    console.log(`Site do Eduardo rodando em http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error("Falha ao iniciar o servidor:", err);
  process.exit(1);
});
