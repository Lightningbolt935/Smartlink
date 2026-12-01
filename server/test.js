import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './index.js';
import { appendQueryParams, detectDevice, resolveDestination } from './device.js';
import { encodeStatelessPayload } from './store.js';

function startTestServer() {
  const app = createApp({ dbPath: ':memory:', serveStatic: false });
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function extractCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

test('detectDevice and resolveDestination route iOS, Android, Desktop, and UTM params', () => {
  assert.equal(
    detectDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)').platform,
    'ios'
  );
  assert.equal(
    detectDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile').platform,
    'android'
  );
  assert.equal(
    detectDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)').platform,
    'desktop'
  );

  const link = {
    iosUrl: 'https://apps.apple.com/app/id123',
    androidUrl: 'https://play.google.com/store/apps/details?id=app',
    websiteUrl: 'https://example.com',
  };

  assert.equal(
    resolveDestination(link, { platform: 'ios' }, {
      incomingQuery: { utm_source: 'ads', device: 'ios' },
    }).destinationUrl,
    'https://apps.apple.com/app/id123?utm_source=ads'
  );
  assert.equal(
    appendQueryParams('https://example.com?ref=1', { ref: '2', utm_campaign: 'go' }),
    'https://example.com/?ref=1&utm_campaign=go'
  );

  // Edge Case 1: App Store + Website (no Play Store) -> Android falls back to Website
  const iosAndWeb = {
    iosUrl: 'https://apps.apple.com/app/id123',
    androidUrl: '',
    websiteUrl: 'https://example.com',
  };
  assert.equal(
    resolveDestination(iosAndWeb, { platform: 'android' }).destinationUrl,
    'https://example.com'
  );

  // Edge Case 2: Play Store + Website (no App Store) -> iPhone falls back to Website
  const androidAndWeb = {
    iosUrl: '',
    androidUrl: 'https://play.google.com/store/apps/details?id=app',
    websiteUrl: 'https://example.com',
  };
  assert.equal(
    resolveDestination(androidAndWeb, { platform: 'ios' }).destinationUrl,
    'https://example.com'
  );

  // Edge Case 3: Play Store + App Store (no Website) -> Laptop renders Smart App Hub
  const storesOnly = {
    iosUrl: 'https://apps.apple.com/app/id123',
    androidUrl: 'https://play.google.com/store/apps/details?id=app',
    websiteUrl: '',
  };
  assert.equal(
    resolveDestination(storesOnly, { platform: 'desktop' }).action,
    'landing'
  );
});

test('API creates scoped smartlinks, routes /l/:slug and stateless /s/:token, tracks clicks, and generates QR', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Reject invalid URL scheme
    const badRes = await fetch(`${baseUrl}/api/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appName: 'Bad', iosUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badRes.status, 400);

    // Create smartlink
    const createRes = await fetch(`${baseUrl}/api/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appName: 'Lumina',
        slug: 'lumina',
        iosUrl: 'https://apps.apple.com/app/id999',
        androidUrl: 'https://play.google.com/store/apps/details?id=com.lumina',
        websiteUrl: 'https://lumina.example.com',
      }),
    });
    assert.equal(createRes.status, 201);
    const ownerCookie = extractCookies(createRes);
    assert.match(ownerCookie, /smartlink_owner=/);

    // Reserved slug rejected
    const reserved = await fetch(`${baseUrl}/api/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ appName: 'Api', slug: 'api', websiteUrl: 'https://a.com' }),
    });
    assert.equal(reserved.status, 409);

    // Android redirect
    const androidRes = await fetch(`${baseUrl}/l/lumina?utm_source=ig`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile' },
    });
    assert.equal(androidRes.status, 302);
    assert.equal(
      androidRes.headers.get('location'),
      'https://play.google.com/store/apps/details?id=com.lumina&utm_source=ig'
    );

    // iOS redirect
    const iosRes = await fetch(`${baseUrl}/l/lumina`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)' },
    });
    assert.equal(iosRes.status, 302);
    assert.equal(iosRes.headers.get('location'), 'https://apps.apple.com/app/id999');

    // Desktop redirect
    const webRes = await fetch(`${baseUrl}/l/lumina`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    });
    assert.equal(webRes.status, 302);
    assert.equal(webRes.headers.get('location'), 'https://lumina.example.com');

    // Click counts tracked accurately for owner
    const listOwner = await fetch(`${baseUrl}/api/links`, { headers: { Cookie: ownerCookie } });
    const ownerJson = await listOwner.json();
    assert.equal(ownerJson.links.length, 1);
    assert.equal(ownerJson.links[0].stats.total, 3);

    // Another visitor cannot see or delete owner's link
    const listStranger = await fetch(`${baseUrl}/api/links`);
    const strangerJson = await listStranger.json();
    assert.equal(strangerJson.links.length, 0);

    const forbiddenDel = await fetch(`${baseUrl}/api/links/lumina`, { method: 'DELETE' });
    assert.equal(forbiddenDel.status, 403);

    // Stateless portable /s/:token route works everywhere
    const token = encodeStatelessPayload({
      appName: 'Portable App',
      iosUrl: 'https://apps.apple.com/app/id555',
      androidUrl: 'https://play.google.com/store/apps/details?id=com.portable',
      websiteUrl: 'https://portable.example.com',
    });
    const statelessRes = await fetch(`${baseUrl}/s/${token}`, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' },
    });
    assert.equal(statelessRes.status, 302);
    assert.equal(statelessRes.headers.get('location'), 'https://apps.apple.com/app/id555');

    // QR PNG endpoint
    const qrRes = await fetch(`${baseUrl}/api/qr?url=${encodeURIComponent('https://example.com/l/lumina')}&format=svg`);
    assert.equal(qrRes.status, 200);
    assert.match(await qrRes.text(), /<svg/);

    // Owner delete succeeds
    const delRes = await fetch(`${baseUrl}/api/links/lumina`, {
      method: 'DELETE',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(delRes.status, 200);
  } finally {
    server.close();
  }
});
