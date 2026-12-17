import 'server-only';
import { Pool } from 'pg';

/**
 * Postgres connection (Railway). DATABASE_URL is injected by Railway when you
 * attach a Postgres service. When it's absent, the whole content layer falls
 * back to the shipped editorial content, so the site still builds and renders.
 *
 * Use Railway's PRIVATE url (…​.railway.internal) in production — no SSL needed.
 * The public proxy url needs SSL; set PGSSLMODE=require (or ?sslmode=require).
 */

const url = process.env.DATABASE_URL || '';
export const isDbConfigured = url.length > 0;

const needsSsl = /sslmode=require/.test(url) || process.env.PGSSLMODE === 'require';

let pool: Pool | null = null;
function getPool(): Pool | null {
  if (!isDbConfigured) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max: 5,
    });
    // An idle client error is emitted on the pool. With no listener Node
    // treats it as an uncaught exception, which fails `next build` prerender.
    pool.on('error', (err) => {
      console.warn('[db] connection error (ignored):', err.message);
    });
  }
  return pool;
}

/** Run a query, returning rows. Returns [] when the DB isn't configured. */
export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const p = getPool();
  if (!p) return [];
  const res = await p.query(text, params);
  return res.rows as T[];
}

/** Run a query, returning the first row or null. */
export async function queryOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/**
 * Read-only query that never throws — on any error (notably: the DB is
 * unreachable at BUILD time, when Railway's private host isn't resolvable) it
 * logs and returns []. Public content reads use this so the build and render
 * fall back to shipped content instead of crashing. Writes use the strict
 * query()/queryOne() so failures surface to the admin.
 */
export async function safeQuery<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  try {
    return await query<T>(text, params);
  } catch (err) {
    console.warn('[db] read failed, using fallback:', (err as Error).message);
    return [];
  }
}

export async function safeQueryOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await safeQuery<T>(text, params);
  return rows[0] ?? null;
}

const DDL = `
CREATE TABLE IF NOT EXISTS posts (
  id                 TEXT PRIMARY KEY,
  slug               TEXT UNIQUE NOT NULL,
  title              TEXT NOT NULL,
  excerpt            TEXT,
  cluster            TEXT,
  tags               JSONB DEFAULT '[]'::jsonb,
  primary_keyword    TEXT,
  secondary_keywords JSONB DEFAULT '[]'::jsonb,
  body_markdown      TEXT,
  hero_image_url     TEXT,
  meta_title         TEXT,
  meta_description   TEXT,
  attachments        JSONB DEFAULT '[]'::jsonb,
  featured           BOOLEAN DEFAULT false,
  status             TEXT NOT NULL DEFAULT 'draft',
  published_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id               TEXT PRIMARY KEY,
  slug             TEXT UNIQUE NOT NULL,
  title            TEXT NOT NULL,
  client_type      TEXT,
  city_name        TEXT,
  city_state       TEXT,
  service_slug     TEXT,
  scope_summary    TEXT,
  body_markdown    TEXT,
  timeline         TEXT,
  square_footage   TEXT,
  hero_image_url   TEXT,
  image_urls       JSONB DEFAULT '[]'::jsonb,
  attachments      JSONB DEFAULT '[]'::jsonb,
  testimonial      JSONB,
  highlights       JSONB DEFAULT '[]'::jsonb,
  completed_date   DATE,
  meta_title       TEXT,
  meta_description TEXT,
  featured         BOOLEAN DEFAULT false,
  status           TEXT NOT NULL DEFAULT 'draft',
  published_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS singletons (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Service×City landing pages, produced by the /admin City page builder from a
-- human-authored facts input. Draft by default; a human publishes. A row exists
-- ONLY where there's a real local project + jurisdiction input (the
-- anti-thin-content gate), so the public route renders one page per row.
CREATE TABLE IF NOT EXISTS service_cities (
  id                TEXT PRIMARY KEY,
  service_slug      TEXT NOT NULL,
  city_slug         TEXT NOT NULL,
  city_name         TEXT NOT NULL,
  city_state        TEXT NOT NULL,
  county            TEXT,
  meta_title        TEXT,
  meta_description  TEXT,
  h1                TEXT,
  intro             TEXT,
  project_title     TEXT,
  project_body      TEXT,
  project_ref_slug  TEXT,
  photo_url         TEXT,
  photo_alt         TEXT,
  jurisdiction_body TEXT,
  cta_line          TEXT,
  client_nameable   BOOLEAN NOT NULL DEFAULT true,
  status            TEXT NOT NULL DEFAULT 'draft',
  published_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_slug, city_slug)
);

-- Link-in-bio page (macont.com/links): tappable buttons, jobsite updates, and
-- captured leads/subscribers. Profile copy + section flags + socials live in a
-- singleton ('links-profile').
CREATE TABLE IF NOT EXISTS link_buttons (
  id          TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  sublabel    TEXT,
  href        TEXT NOT NULL,
  icon        TEXT,
  visible     BOOLEAN NOT NULL DEFAULT true,
  sort_order  INT NOT NULL DEFAULT 0,
  click_count INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS link_updates (
  id         TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  image_url  TEXT,
  status     TEXT NOT NULL DEFAULT 'published',
  posted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS link_leads (
  id           TEXT PRIMARY KEY,
  name         TEXT,
  phone        TEXT,
  project_type TEXT,
  notes        TEXT,
  status       TEXT NOT NULL DEFAULT 'New',
  source       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS link_subscribers (
  email      TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Curated Google reviews shown on the site (homepage, contact, about). These are
-- REAL reviews the owner pastes from their Google Business Profile — never
-- scraped, never invented. The owner hand-picks which to feature (curation is
-- allowed); each row carries its own star rating so on-page stars and the
-- matching Review JSON-LD reflect the real quote. The true GMB aggregate (rating
-- + count) lives in the 'reviews-settings' singleton and is shown/marked up only
-- when the owner enters the real numbers.
CREATE TABLE IF NOT EXISTS reviews (
  id           TEXT PRIMARY KEY,
  author       TEXT NOT NULL,
  role         TEXT,
  rating       INT NOT NULL DEFAULT 5,
  body         TEXT NOT NULL,
  review_date  DATE,
  source       TEXT NOT NULL DEFAULT 'Google',
  visible      BOOLEAN NOT NULL DEFAULT true,
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every public form (homepage, /contact, /links) lands here before Coach is called,
-- so a Coach or email outage cannot drop the lead. link_leads stays as the
-- admin inbox mirror.
CREATE TABLE IF NOT EXISTS web_leads (
  id                 TEXT PRIMARY KEY,
  form_source        TEXT NOT NULL,
  name               TEXT,
  email              TEXT,
  phone              TEXT,
  company            TEXT,
  project_type       TEXT,
  job_type           TEXT,
  budget_range       TEXT,
  timeline           TEXT,
  message            TEXT,
  lead_source        TEXT,
  attribution        JSONB,
  gclid              TEXT,
  gbraid             TEXT,
  wbraid             TEXT,
  utm_source         TEXT,
  utm_medium         TEXT,
  utm_campaign       TEXT,
  utm_term           TEXT,
  utm_content        TEXT,
  landing_page       TEXT,
  referrer           TEXT,
  first_touch_at     TIMESTAMPTZ,
  last_touch_at      TIMESTAMPTZ,
  coach_sync_status  TEXT NOT NULL DEFAULT 'pending',
  coach_deal_id      TEXT,
  coach_error        TEXT,
  lead_date          TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS web_leads_created_at_idx ON web_leads (created_at DESC);

-- Forward-compatible column adds (CREATE TABLE IF NOT EXISTS won't alter existing tables).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS card_quote TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS gbp_post TEXT;
ALTER TABLE link_leads ADD COLUMN IF NOT EXISTS lead_source TEXT;
ALTER TABLE link_leads ADD COLUMN IF NOT EXISTS attribution JSONB;
`;

let schemaReady: Promise<void> | null = null;
/**
 * Create tables if they don't exist. Idempotent while it succeeds. A failed
 * attempt (the usual case: Railway's private host is unresolvable at build
 * time) is forgotten so the next call can retry once the database is up.
 * Writes await this directly so a real failure still surfaces to the admin.
 */
export async function ensureSchema(): Promise<void> {
  const p = getPool();
  if (!p) return;
  if (!schemaReady) {
    schemaReady = p
      .query(DDL)
      .then(() => undefined)
      .catch((err: unknown) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

/**
 * Schema setup for public reads. Never throws — a build-time or runtime
 * outage falls through to shipped content instead of failing prerender.
 * Returns false when the schema could not be ensured.
 */
export async function ensureSchemaForRead(): Promise<boolean> {
  try {
    await ensureSchema();
    return true;
  } catch (err) {
    console.warn('[db] read failed, using fallback:', (err as Error).message);
    return false;
  }
}
