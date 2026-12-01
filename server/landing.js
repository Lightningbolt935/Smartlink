function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderSmartLandingHtml(link, { smartUrl, qrSvg, deviceInfo }) {
  const appName = escapeHtml(link.appName || 'App');
  const iosUrl = link.iosUrl ? escapeHtml(link.iosUrl) : '';
  const androidUrl = link.androidUrl ? escapeHtml(link.androidUrl) : '';
  const websiteUrl = link.websiteUrl ? escapeHtml(link.websiteUrl) : '';
  const safeSmartUrl = escapeHtml(smartUrl);
  const detectedLabel = escapeHtml(deviceInfo?.deviceLabel || 'Web');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${appName} — Get the App</title>
  <meta name="description" content="Download ${appName} on iOS, Android, or open on the Web." />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${appName}" />
  <meta property="og:description" content="Available on App Store, Google Play, and Web." />
  <meta property="og:url" content="${safeSmartUrl}" />
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Helvetica Neue", system-ui, sans-serif;
      background: #F5F5F7;
      color: #1D1D1F;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #000000; color: #F5F5F7; }
      .card { background: #1C1C1E !important; border-color: rgba(255,255,255,0.12) !important; }
      .sub { color: #A1A1A6 !important; }
      .btn-secondary { background: rgba(255,255,255,0.1) !important; color: #F5F5F7 !important; }
      .pill { background: rgba(255,255,255,0.09) !important; color: #A1A1A6 !important; }
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: #FFFFFF;
      border: 1px solid rgba(0, 0, 0, 0.06);
      border-radius: 28px;
      padding: 36px 28px 28px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.08);
      text-align: center;
    }
    .pill {
      display: inline-block;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      background: #F5F5F7;
      color: #6E6E73;
      margin-bottom: 14px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 28px;
      font-weight: 600;
      letter-spacing: -0.024em;
    }
    .sub {
      margin: 0 0 24px;
      font-size: 15px;
      color: #6E6E73;
    }
    .actions { display: flex; flex-direction: column; gap: 10px; }
    .btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 14px 18px;
      border-radius: 16px;
      text-decoration: none;
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .btn-primary { background: #1D1D1F; color: #FFFFFF; }
    .btn-blue { background: #0071E3; color: #FFFFFF; }
    .btn-secondary { background: #F5F5F7; color: #1D1D1F; }
    .btn-left { display: flex; align-items: center; gap: 12px; text-align: left; }
    .btn-meta { display: block; font-size: 11px; font-weight: 500; opacity: 0.72; }
    .qr-section {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid rgba(128, 128, 128, 0.16);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .qr-box {
      width: 128px;
      height: 128px;
      padding: 10px;
      border-radius: 16px;
      background: #FFFFFF;
      border: 1px solid rgba(0, 0, 0, 0.06);
    }
    .qr-box svg { width: 100%; height: 100%; display: block; }
    .caption { font-size: 12px; color: #86868B; }
  </style>
</head>
<body>
  <main class="card">
    <div class="pill">Device: ${detectedLabel}</div>
    <h1>${appName}</h1>
    <p class="sub">Choose your platform to continue.</p>

    <div class="actions">
      ${iosUrl ? `
      <a class="btn btn-primary" href="${iosUrl}">
        <span class="btn-left">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.32c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.79-.96 2.84 1.04.08 2.08-.52 2.72-1.3"/></svg>
          <span><span class="btn-meta">Download on the</span>App Store</span>
        </span>
        <span aria-hidden="true">↗</span>
      </a>` : ''}

      ${androidUrl ? `
      <a class="btn btn-blue" href="${androidUrl}">
        <span class="btn-left">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.61 1.814L13.793 12 3.61 22.186a1.78 1.78 0 0 1-.46-1.203V3.017c0-.463.175-.885.46-1.203zm11.24 11.242l2.758 2.757-11.244 6.416 8.486-9.173zm3.835-3.835l2.74 1.564c.765.437.765 1.993 0 2.43l-2.74 1.564L15.9 12l2.785-2.779zM6.364 1.771l11.244 6.416-2.758 2.757-8.486-9.173z"/></svg>
          <span><span class="btn-meta">Get it on</span>Google Play</span>
        </span>
        <span aria-hidden="true">↗</span>
      </a>` : ''}

      ${websiteUrl ? `
      <a class="btn btn-secondary" href="${websiteUrl}">
        <span class="btn-left">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
          <span><span class="btn-meta">Open in browser</span>Visit Website</span>
        </span>
        <span aria-hidden="true">↗</span>
      </a>` : ''}
    </div>

    <div class="qr-section">
      <div class="qr-box">${qrSvg}</div>
      <div class="caption">Scan on iPhone or Android to open directly</div>
    </div>
  </main>
</body>
</html>`;
}
