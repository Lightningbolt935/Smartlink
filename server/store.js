import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const RESERVED_SLUGS = new Set([
  'api',
  'l',
  's',
  'assets',
  'health',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
]);

export function normalizeSlug(input) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isValidHttpUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const URL_PREFIXES = [
  ['https://apps.apple.com/app/', '~a/'],
  ['https://play.google.com/store/apps/details?id=', '~p/'],
  ['https://', '~s/'],
  ['http://', '~h/'],
];

function compactUrl(url) {
  if (!url) return '';
  for (const [full, short] of URL_PREFIXES) {
    if (url.startsWith(full)) return short + url.slice(full.length);
  }
  return url;
}

function expandUrl(val) {
  if (!val) return '';
  for (const [full, short] of URL_PREFIXES) {
    if (val.startsWith(short)) return full + val.slice(short.length);
  }
  return val;
}

export function encodeStatelessPayload(data) {
  const compact = [
    data.appName || '',
    compactUrl(data.iosUrl || ''),
    compactUrl(data.androidUrl || ''),
    compactUrl(data.websiteUrl || ''),
  ];
  const deflated = zlib.deflateRawSync(Buffer.from(JSON.stringify(compact), 'utf8'));
  return deflated.toString('base64url');
}

export function decodeStatelessPayload(token) {
  try {
    const buf = Buffer.from(String(token || ''), 'base64url');
    let parsed;
    try {
      parsed = JSON.parse(zlib.inflateRawSync(buf).toString('utf8'));
    } catch {
      parsed = JSON.parse(buf.toString('utf8'));
    }

    let appName = 'App';
    let iosRaw = '';
    let androidRaw = '';
    let webRaw = '';

    if (Array.isArray(parsed)) {
      appName = String(parsed[0] || 'App').slice(0, 80);
      iosRaw = expandUrl(String(parsed[1] || ''));
      androidRaw = expandUrl(String(parsed[2] || ''));
      webRaw = expandUrl(String(parsed[3] || ''));
    } else if (parsed && typeof parsed === 'object') {
      appName = String(parsed.n || 'App').slice(0, 80);
      iosRaw = String(parsed.i || '');
      androidRaw = String(parsed.a || '');
      webRaw = String(parsed.w || '');
    } else {
      return null;
    }

    const iosUrl = isValidHttpUrl(iosRaw) ? iosRaw : '';
    const androidUrl = isValidHttpUrl(androidRaw) ? androidRaw : '';
    const websiteUrl = isValidHttpUrl(webRaw) ? webRaw : '';
    if (!iosUrl && !androidUrl && !websiteUrl) return null;
    return {
      slug: token,
      appName,
      iosUrl,
      androidUrl,
      websiteUrl,
      isStateless: true,
    };
  } catch {
    return null;
  }
}

function getUpstashCredentials() {
  const url =
    process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  if (url && token) return { url: url.replace(/\/+$/, ''), token };
  return null;
}

class UpstashStore {
  constructor({ url, token }) {
    this.mode = 'upstash';
    this.url = url;
    this.token = token;
  }

  async cmd(...args) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      throw new Error(`Upstash error: ${res.status}`);
    }
    const json = await res.json();
    return json.result;
  }

  async pipeline(commands) {
    const res = await fetch(`${this.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) {
      throw new Error(`Upstash pipeline error: ${res.status}`);
    }
    const json = await res.json();
    return json.map((item) => item.result);
  }

  async getBySlug(slug) {
    const raw = await this.cmd('GET', `sl:link:${slug}`);
    if (!raw) return null;
    const link = JSON.parse(raw);
    const stats = await this.getStats(slug);
    return { ...link, stats };
  }

  async getStats(slug) {
    const [total, ios, android, desktop] = await this.pipeline([
      ['GET', `sl:clicks:${slug}:total`],
      ['GET', `sl:clicks:${slug}:ios`],
      ['GET', `sl:clicks:${slug}:android`],
      ['GET', `sl:clicks:${slug}:desktop`],
    ]);
    return {
      total: Number(total || 0),
      ios: Number(ios || 0),
      android: Number(android || 0),
      desktop: Number(desktop || 0),
    };
  }

  async listByOwner(ownerId) {
    if (!ownerId) return [];
    const slugs = (await this.cmd('LRANGE', `sl:owner:${ownerId}`, 0, 49)) || [];
    const items = await Promise.all(slugs.map((s) => this.getBySlug(s)));
    return items.filter(Boolean);
  }

  async createLink(ownerId, requestedSlug, data) {
    const slug = await this.resolveUniqueSlug(requestedSlug, data.appName);
    if (slug.error) return slug;

    const record = {
      id: slug.slug,
      ownerId,
      slug: slug.slug,
      appName: data.appName,
      iosUrl: data.iosUrl,
      androidUrl: data.androidUrl,
      websiteUrl: data.websiteUrl,
      createdAt: new Date().toISOString(),
    };

    await this.pipeline([
      ['SET', `sl:link:${record.slug}`, JSON.stringify(record)],
      ['LPUSH', `sl:owner:${ownerId}`, record.slug],
    ]);

    return { link: { ...record, stats: { total: 0, ios: 0, android: 0, desktop: 0 } } };
  }

  async resolveUniqueSlug(requestedSlug, appName) {
    const explicit = Boolean(String(requestedSlug || '').trim());
    let base = normalizeSlug(explicit ? requestedSlug : appName);
    if (!base || base.length < 2) {
      base = `app-${crypto.randomBytes(3).toString('hex')}`;
    }

    if (explicit) {
      if (RESERVED_SLUGS.has(base)) {
        return { conflict: true, error: `Slug "/l/${base}" is reserved.` };
      }
      if (!/^[a-z0-9][a-z0-9-_]{1,47}$/.test(base)) {
        return {
          error:
            'Slug must be 2–48 characters using lowercase letters, numbers, hyphens, or underscores.',
        };
      }
      const exists = await this.cmd('EXISTS', `sl:link:${base}`);
      if (exists) {
        return { conflict: true, error: `Slug "/l/${base}" is already taken.` };
      }
      return { slug: base };
    }

    if (RESERVED_SLUGS.has(base)) base = `${base}-app`;
    let candidate = base;
    let suffix = 2;
    while (
      RESERVED_SLUGS.has(candidate) ||
      (await this.cmd('EXISTS', `sl:link:${candidate}`))
    ) {
      candidate = `${base.slice(0, 40)}-${suffix}`;
      suffix += 1;
    }
    return { slug: candidate };
  }

  async recordClick(slug, platform) {
    await this.pipeline([
      ['INCR', `sl:clicks:${slug}:total`],
      ['INCR', `sl:clicks:${slug}:${platform}`],
    ]);
  }

  async deleteLink(ownerId, slugOrId) {
    const existing = await this.getBySlug(slugOrId);
    if (!existing) return { notFound: true };
    if (existing.ownerId !== ownerId) return { forbidden: true };

    await this.pipeline([
      ['DEL', `sl:link:${existing.slug}`],
      ['DEL', `sl:clicks:${existing.slug}:total`],
      ['DEL', `sl:clicks:${existing.slug}:ios`],
      ['DEL', `sl:clicks:${existing.slug}:android`],
      ['DEL', `sl:clicks:${existing.slug}:desktop`],
      ['LREM', `sl:owner:${ownerId}`, 0, existing.slug],
    ]);
    return { deleted: true };
  }
}

class SqliteStore {
  constructor(dbPath) {
    this.mode = 'sqlite';
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS smartlinks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id TEXT NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        app_name TEXT NOT NULL,
        ios_url TEXT NOT NULL DEFAULT '',
        android_url TEXT NOT NULL DEFAULT '',
        website_url TEXT NOT NULL DEFAULT '',
        clicks_total INTEGER NOT NULL DEFAULT 0,
        clicks_ios INTEGER NOT NULL DEFAULT 0,
        clicks_android INTEGER NOT NULL DEFAULT 0,
        clicks_desktop INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_smartlinks_owner ON smartlinks(owner_id);
    `);
  }

  format(row) {
    if (!row) return null;
    return {
      id: row.slug,
      ownerId: row.owner_id,
      slug: row.slug,
      appName: row.app_name,
      iosUrl: row.ios_url,
      androidUrl: row.android_url,
      websiteUrl: row.website_url,
      createdAt: row.created_at,
      stats: {
        total: Number(row.clicks_total || 0),
        ios: Number(row.clicks_ios || 0),
        android: Number(row.clicks_android || 0),
        desktop: Number(row.clicks_desktop || 0),
      },
    };
  }

  async getBySlug(slug) {
    const row = this.db.prepare('SELECT * FROM smartlinks WHERE slug = ?').get(slug);
    return this.format(row);
  }

  async listByOwner(ownerId) {
    if (!ownerId) return [];
    const rows = this.db
      .prepare('SELECT * FROM smartlinks WHERE owner_id = ? ORDER BY id DESC LIMIT 50')
      .all(ownerId);
    return rows.map((r) => this.format(r));
  }

  resolveUniqueSlug(requestedSlug, appName) {
    const explicit = Boolean(String(requestedSlug || '').trim());
    let base = normalizeSlug(explicit ? requestedSlug : appName);
    if (!base || base.length < 2) {
      base = `app-${crypto.randomBytes(3).toString('hex')}`;
    }

    if (explicit) {
      if (RESERVED_SLUGS.has(base)) {
        return { conflict: true, error: `Slug "/l/${base}" is reserved.` };
      }
      if (!/^[a-z0-9][a-z0-9-_]{1,47}$/.test(base)) {
        return {
          error:
            'Slug must be 2–48 characters using lowercase letters, numbers, hyphens, or underscores.',
        };
      }
      const existing = this.db
        .prepare('SELECT id FROM smartlinks WHERE slug = ?')
        .get(base);
      if (existing) {
        return { conflict: true, error: `Slug "/l/${base}" is already taken.` };
      }
      return { slug: base };
    }

    if (RESERVED_SLUGS.has(base)) base = `${base}-app`;
    let candidate = base;
    let suffix = 2;
    while (
      RESERVED_SLUGS.has(candidate) ||
      this.db.prepare('SELECT id FROM smartlinks WHERE slug = ?').get(candidate)
    ) {
      candidate = `${base.slice(0, 40)}-${suffix}`;
      suffix += 1;
    }
    return { slug: candidate };
  }

  async createLink(ownerId, requestedSlug, data) {
    const slugRes = this.resolveUniqueSlug(requestedSlug, data.appName);
    if (slugRes.error) return slugRes;

    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO smartlinks (
          owner_id, slug, app_name, ios_url, android_url, website_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        ownerId,
        slugRes.slug,
        data.appName,
        data.iosUrl,
        data.androidUrl,
        data.websiteUrl,
        now
      );

    return { link: await this.getBySlug(slugRes.slug) };
  }

  async recordClick(slug, platform) {
    const col =
      platform === 'ios'
        ? 'clicks_ios'
        : platform === 'android'
          ? 'clicks_android'
          : 'clicks_desktop';
    this.db
      .prepare(
        `UPDATE smartlinks SET clicks_total = clicks_total + 1, ${col} = ${col} + 1 WHERE slug = ?`
      )
      .run(slug);
  }

  async deleteLink(ownerId, slugOrId) {
    const existing = await this.getBySlug(slugOrId);
    if (!existing) return { notFound: true };
    if (existing.ownerId !== ownerId) return { forbidden: true };
    this.db.prepare('DELETE FROM smartlinks WHERE slug = ?').run(existing.slug);
    return { deleted: true };
  }
}

class StatelessStore {
  constructor() {
    this.mode = 'stateless';
  }
  async getBySlug() {
    return null;
  }
  async listByOwner() {
    return [];
  }
  async createLink(_ownerId, _requestedSlug, data) {
    const token = encodeStatelessPayload(data);
    return {
      link: {
        id: token,
        slug: token,
        appName: data.appName,
        iosUrl: data.iosUrl,
        androidUrl: data.androidUrl,
        websiteUrl: data.websiteUrl,
        isStateless: true,
        createdAt: new Date().toISOString(),
        stats: { total: 0, ios: 0, android: 0, desktop: 0 },
      },
    };
  }
  async recordClick() {}
  async deleteLink() {
    return { deleted: true };
  }
}

export function createStore({ dbPath } = {}) {
  const upstash = getUpstashCredentials();
  if (upstash && dbPath !== ':memory:') {
    return new UpstashStore(upstash);
  }
  if (process.env.VERCEL && !dbPath) {
    return new StatelessStore();
  }
  const resolved =
    dbPath ||
    process.env.SMARTLINK_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'smartlinks.db');
  return new SqliteStore(resolved);
}
