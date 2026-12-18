// Migraciones versionadas. El propio Worker las aplica en la primera petición de cada isolate,
// así la instalación Community no necesita terminal (el botón «Deploy to Cloudflare» crea la base
// vacía y el Worker la inicializa). Cada migración corre dentro de un batch() (transaccional en D1).
// Nunca edites una migración ya publicada: agrega una nueva al final.

export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "0001_init",
    sql: `
CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('community','premium')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','suspended')),
  activated_at TEXT,
  paid_until TEXT,
  admin_notes TEXT NOT NULL DEFAULT '',
  profile TEXT NOT NULL DEFAULT '{}',
  theme TEXT NOT NULL DEFAULT '{}',
  hide_branding INTEGER NOT NULL DEFAULT 0,
  logo_image_id TEXT,
  public_url TEXT,
  public_url_ready_at TEXT,
  public_url_check TEXT,
  draft_updated_at TEXT NOT NULL,
  published_version INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','superadmin')),
  restaurant_id TEXT REFERENCES restaurants(id) ON DELETE CASCADE,
  active INTEGER NOT NULL DEFAULT 1,
  client_salt TEXT,
  pw_salt TEXT,
  pw_hash TEXT,
  kdf_iterations INTEGER,
  password_set_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_restaurant ON users(restaurant_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('invite','reset')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  nonce TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  fails INTEGER NOT NULL,
  window_start TEXT NOT NULL,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_categories_restaurant ON categories(restaurant_id, position);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER,
  image_id TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  sold_out INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id, position);
CREATE INDEX IF NOT EXISTS idx_items_restaurant ON items(restaurant_id);

-- Fotos ya comprimidas en el navegador (WebP/JPEG, máx. ~600 KB). El id deriva del contenido.
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_images_restaurant ON images(restaurant_id);

-- Cada «Publicar» guarda una instantánea inmutable. La carta pública solo lee de aquí.
CREATE TABLE IF NOT EXISTS published_menus (
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT,
  PRIMARY KEY (restaurant_id, version)
);

-- Premium: dominios del restaurante servidos por la infraestructura de TrustTech.
CREATE TABLE IF NOT EXISTS domains (
  hostname TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  cf_custom_hostname_id TEXT,
  cf_status TEXT,
  ssl_status TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_domains_restaurant ON domains(restaurant_id);

CREATE TABLE IF NOT EXISTS quote_requests (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  actor_label TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  changes TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_restaurant ON audit_events(restaurant_id, created_at);
`,
  },
  {
    // Tamaños o variantes por producto: JSON [{label, price}]. Vacío = precio único.
    id: "0002_item_variants",
    sql: `ALTER TABLE items ADD COLUMN variants TEXT NOT NULL DEFAULT '[]'`,
  },
];

function statements(sql: string) {
  return sql
    .split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
    .split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
}

let ready: Promise<void> | null = null;

/** Aplica las migraciones pendientes una vez por isolate. Segura ante isolates concurrentes. */
export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= migrate(db).catch((e) => { ready = null; throw e; });
  return ready;
}

export function resetSchemaMemo() { ready = null; }

async function migrate(db: D1Database) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS _cartaqr_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`).run();
  const { results } = await db.prepare(`SELECT id FROM _cartaqr_migrations`).all<{ id: string }>();
  const done = new Set(results.map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    const stmts = statements(m.sql).map((s) => db.prepare(s));
    stmts.push(db.prepare(`INSERT INTO _cartaqr_migrations (id, applied_at) VALUES (?, ?)`).bind(m.id, new Date().toISOString()));
    try {
      await db.batch(stmts);
    } catch (e) {
      // Otro isolate pudo aplicarla en paralelo: si ya figura como aplicada, seguimos.
      const row = await db.prepare(`SELECT id FROM _cartaqr_migrations WHERE id = ?`).bind(m.id).first();
      if (!row) throw e;
    }
  }
}
