import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import {
  parseCookies,
  resolveSessionSecret,
  setAuthCookie,
  signPayload,
  verifySignedToken,
} from './auth.js';
import { detectDevice, resolveDestination } from './device.js';
import { renderSmartLandingHtml } from './landing.js';
import { createRateLimiter } from './rateLimit.js';
import {
  createStore,
  decodeStatelessPayload,
  isValidHttpUrl,
  normalizeSlug,
} from './store.js';

const OWNER_COOKIE = 'smartlink_owner';

function getBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  }
  const host = req.get('x-forwarded-host') || req.get('host');
  if (host) {
    const proto =
      req.get('x-forwarded-proto') ||
      (host.includes('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'http://localhost:3001';
}

function validateLinkPayload(body) {
  const appName = String(body.appName || '').trim().slice(0, 80) || 'My App';
  const iosUrl = String(body.iosUrl || '').trim().slice(0, 1000);
  const androidUrl = String(body.androidUrl || '').trim().slice(0, 1000);
  const websiteUrl = String(body.websiteUrl || '').trim().slice(0, 1000);

  if (!iosUrl && !androidUrl && !websiteUrl) {
    return {
      error: 'Enter at least one URL (App Store, Google Play, or Website).',
    };
  }
  if (!isValidHttpUrl(iosUrl)) {
    return { error: 'App Store URL must start with http:// or https://.' };
  }
  if (!isValidHttpUrl(androidUrl)) {
    return { error: 'Google Play URL must start with http:// or https://.' };
  }
  if (!isValidHttpUrl(websiteUrl)) {
    return { error: 'Website URL must start with http:// or https://.' };
  }

  return { data: { appName, iosUrl, androidUrl, websiteUrl } };
}

export function createApp({ dbPath, serveStatic = true } = {}) {
  const app = express();
  const store = createStore({ dbPath });
  const secret = resolveSessionSecret(dbPath || (process.env.VERCEL ? ':memory:' : undefined));

  app.set('trust proxy', true);
  app.use(express.json({ limit: '128kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use((req, _res, next) => {
    const cookies = parseCookies(req);
    const token = cookies[OWNER_COOKIE];
    const parsed = token ? verifySignedToken(token, secret) : null;
    req.ownerId = parsed?.oid || '';
    next();
  });

  function ensureOwnerId(req, res) {
    if (req.ownerId) return req.ownerId;
    const oid = crypto.randomBytes(16).toString('hex');
    const signed = signPayload(
      { oid, exp: Date.now() + 1000 * 60 * 60 * 24 * 365 },
      secret
    );
    setAuthCookie(res, req, OWNER_COOKIE, signed, 60 * 60 * 24 * 365);
    req.ownerId = oid;
    return oid;
  }

  const writeLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 120,
    keyPrefix: 'sl-write',
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storageMode: store.mode,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\n');
  });

  app.get('/api/links', async (req, res) => {
    try {
      const links = await store.listByOwner(req.ownerId);
      return res.json({
        links,
        storageMode: store.mode,
        baseUrl: getBaseUrl(req),
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load links.' });
    }
  });

  app.post('/api/links', writeLimiter, async (req, res) => {
    const validated = validateLinkPayload(req.body || {});
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    try {
      const ownerId = ensureOwnerId(req, res);
      const result = await store.createLink(ownerId, req.body?.slug, validated.data);
      if (result.error) {
        return res.status(result.conflict ? 409 : 400).json({ error: result.error });
      }
      const routePrefix = result.link.isStateless ? '/s/' : '/l/';
      return res.status(201).json({
        link: {
          ...result.link,
          smartUrl: `${getBaseUrl(req)}${routePrefix}${result.link.slug}`,
        },
        storageMode: store.mode,
      });
    } catch {
      return res.status(500).json({ error: 'Could not create smartlink.' });
    }
  });

  app.delete('/api/links/:slug', writeLimiter, async (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    try {
      const result = await store.deleteLink(req.ownerId, slug);
      if (result.notFound) return res.status(404).json({ error: 'Link not found.' });
      if (result.forbidden) return res.status(403).json({ error: 'Forbidden.' });
      return res.json({ deleted: true });
    } catch {
      return res.status(500).json({ error: 'Could not delete link.' });
    }
  });

  app.get('/api/qr', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    if (!targetUrl || !isValidHttpUrl(targetUrl)) {
      return res.status(400).json({ error: 'Valid url parameter is required.' });
    }
    const format = String(req.query.format || 'png').toLowerCase();
    try {
      if (format === 'svg') {
        const svg = await QRCode.toString(targetUrl, {
          type: 'svg',
          margin: 1,
          color: { dark: '#1D1D1F', light: '#FFFFFF' },
        });
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        return res.send(svg);
      }
      const png = await QRCode.toBuffer(targetUrl, {
        width: 720,
        margin: 2,
        color: { dark: '#1D1D1F', light: '#FFFFFF' },
      });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Content-Disposition', 'attachment; filename="smartlink-qr.png"');
      return res.send(png);
    } catch {
      return res.status(500).json({ error: 'QR generation failed.' });
    }
  });

  async function handleSmartRedirect(req, res, link, smartUrl, trackClicks) {
    const userAgent = req.get('user-agent') || '';
    const secChPlatform = req.get('sec-ch-ua-platform') || '';
    const overrideDevice = String(req.query.device || '');
    const isPreview = req.query.preview === '1';
    const noTrack = req.query.notrack === '1' || isPreview;

    const deviceInfo = detectDevice(userAgent, secChPlatform, overrideDevice);
    const resolution = resolveDestination(link, deviceInfo, {
      forceLanding: isPreview,
      incomingQuery: req.query,
    });

    if (trackClicks && !noTrack) {
      await store.recordClick(link.slug, deviceInfo.platform).catch(() => {});
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    if (resolution.action === 'redirect' && resolution.destinationUrl) {
      return res.redirect(302, resolution.destinationUrl);
    }

    const qrSvg = await QRCode.toString(smartUrl, {
      type: 'svg',
      margin: 1,
      color: { dark: '#1D1D1F', light: '#FFFFFF' },
    });

    const html = renderSmartLandingHtml(link, {
      smartUrl,
      qrSvg,
      deviceInfo,
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  }

  function renderNotFound(res) {
    return res.status(404).send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Link Not Found</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: #F5F5F7; color: #1D1D1F;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif;
    }
    .card {
      background: #fff; padding: 36px 28px; border-radius: 26px; text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.06); max-width: 360px; border: 1px solid rgba(0,0,0,0.06);
    }
    h1 { margin: 0 0 8px; font-size: 22px; letter-spacing: -0.02em; }
    p { margin: 0 0 20px; color: #6E6E73; font-size: 14px; }
    a { display: inline-block; background: #0071E3; color: #fff; text-decoration: none; padding: 10px 20px; border-radius: 999px; font-size: 14px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Smartlink Not Found</h1>
    <p>This link may have expired or been removed.</p>
    <a href="/">Create a Smartlink</a>
  </div>
</body>
</html>`);
  }

  // Persistent slug route (/l/:slug)
  app.get('/l/:slug', async (req, res) => {
    const slug = normalizeSlug(req.params.slug);
    const link = await store.getBySlug(slug);
    if (!link) return renderNotFound(res);
    const smartUrl = `${getBaseUrl(req)}/l/${link.slug}`;
    return handleSmartRedirect(req, res, link, smartUrl, true);
  });

  // Stateless portable route (/s/:token) — works on Vercel even with zero DB setup
  app.get('/s/:token', async (req, res) => {
    const link = decodeStatelessPayload(req.params.token);
    if (!link) return renderNotFound(res);
    const smartUrl = `${getBaseUrl(req)}/s/${req.params.token}`;
    return handleSmartRedirect(req, res, link, smartUrl, false);
  });

  if (serveStatic) {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (req, res, next) => {
        if (
          req.path.startsWith('/api') ||
          req.path.startsWith('/l/') ||
          req.path.startsWith('/s/')
        ) {
          return next();
        }
        return res.sendFile(indexHtml);
      });
    }
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, () => {
    console.log(`Smartlink server running on http://localhost:${port}`);
  });
}
