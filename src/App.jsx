import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import AdSlot from './components/AdSlot.jsx';
import { downloadQrPng, generateQrSvg } from './utils/qr.js';

function AppleLogoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.32c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.79-.96 2.84 1.04.08 2.08-.52 2.72-1.3" />
    </svg>
  );
}

function PlayStoreIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3.61 1.814L13.793 12 3.61 22.186a1.78 1.78 0 0 1-.46-1.203V3.017c0-.463.175-.885.46-1.203zm11.24 11.242l2.758 2.757-11.244 6.416 8.486-9.173zm3.835-3.835l2.74 1.564c.765.437.765 1.993 0 2.43l-2.74 1.564L15.9 12l2.785-2.779zM6.364 1.771l11.244 6.416-2.758 2.757-8.486-9.173z" />
    </svg>
  );
}

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('smartlink-theme') || 'light';
    }
    return 'light';
  });

  const [appName, setAppName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [iosUrl, setIosUrl] = useState('');
  const [androidUrl, setAndroidUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [activeLink, setActiveLink] = useState(null);
  const [links, setLinks] = useState([]);
  const [storageMode, setStorageMode] = useState('sqlite');
  const [qrSvg, setQrSvg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('smartlink-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadLinks = useCallback(async () => {
    try {
      const res = await fetch('/api/links');
      if (!res.ok) return;
      const data = await res.json();
      setLinks(data.links || []);
      if (data.storageMode) setStorageMode(data.storageMode);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    loadLinks();
  }, [loadLinks]);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-app.vercel.app';
  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const draftSlug = slugify(slug || appName) || 'my-app';
  const previewUrl = activeLink
    ? activeLink.smartUrl ||
      `${origin}${activeLink.isStateless ? '/s/' : '/l/'}${activeLink.slug}`
    : `${origin}/l/${draftSlug}`;

  useEffect(() => {
    let cancelled = false;
    generateQrSvg(previewUrl)
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewUrl]);

  function handleNameChange(value) {
    setAppName(value);
    if (activeLink) setActiveLink(null);
    if (!slugEdited) {
      setSlug(slugify(value));
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appName,
          slug: slug ? slugify(slug) : '',
          iosUrl,
          androidUrl,
          websiteUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create smartlink.');
        return;
      }

      setActiveLink(data.link);
      if (data.storageMode) setStorageMode(data.storageMode);
      setToast('Smartlink ready to share');
      await loadLinks();
    } catch {
      setError('Network error while creating smartlink.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(item) {
    try {
      const res = await fetch(`/api/links/${item.slug}`, { method: 'DELETE' });
      if (!res.ok) return;
      if (activeLink?.slug === item.slug) setActiveLink(null);
      setToast('Link removed');
      await loadLinks();
    } catch {
      setToast('Could not remove link');
    }
  }

  async function copyToClipboard(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setToast('Copied to clipboard');
      setTimeout(() => setCopiedUrl(''), 1800);
    } catch {
      setToast('Copy failed');
    }
  }

  const shownIos = activeLink ? activeLink.iosUrl : iosUrl;
  const shownAndroid = activeLink ? activeLink.androidUrl : androidUrl;
  const shownWeb = activeLink ? activeLink.websiteUrl : websiteUrl;

  const iosLabel = shownIos || shownWeb || 'Smart App Hub + QR';
  const androidLabel = shownAndroid || shownWeb || 'Smart App Hub + QR';
  const desktopLabel = shownWeb || 'Smart App Hub + QR';

  return (
    <>
      <header className="nav-bar">
        <div className="nav-inner">
          <a href="/" className="brand">
            <span className="brand-dot" aria-hidden="true">
              <Link2 size={15} />
            </span>
            <span>Smartlink</span>
          </a>

          <button
            type="button"
            className="theme-btn"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle light or dark mode"
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </header>

      <main className="main-wrap">
        <section className="hero">
          <div className="hero-eyebrow">
            <span className="hero-eyebrow-dot" />
            <span>iOS · Android · Web</span>
          </div>
          <h1 className="hero-title">One link. Every store.</h1>
          <p className="hero-sub">
            Automatically send iPhone users to the App Store, Android users to Google
            Play, and desktop visitors to your website.
          </p>
        </section>

        <section className="studio-grid" aria-label="Smartlink Generator">
          {/* Left: Ceramic Builder Card */}
          <form className="ceramic-card" onSubmit={handleSubmit}>
            <h2 className="section-heading">Create your link</h2>
            <p className="section-caption">
              Add the platforms you have. Any missing platform falls back cleanly to your
              website or an automatic Smart App Hub.
            </p>

            {error && <div className="error-banner">{error}</div>}

            <div className="field-grid-2">
              <div>
                <label className="field-label" htmlFor="app-name">
                  App Name
                </label>
                <div className="inset-input">
                  <input
                    id="app-name"
                    type="text"
                    placeholder="e.g. Lumina"
                    value={appName}
                    onChange={(e) => handleNameChange(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="field-label" htmlFor="custom-slug">
                  Custom Slug {storageMode === 'stateless' ? '(Portable mode)' : ''}
                </label>
                <div className="inset-input">
                  <span className="slug-prefix">/l/</span>
                  <input
                    id="custom-slug"
                    type="text"
                    placeholder="my-app"
                    disabled={storageMode === 'stateless'}
                    value={slug}
                    onChange={(e) => {
                      if (activeLink) setActiveLink(null);
                      setSlugEdited(true);
                      setSlug(e.target.value);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="destinations-group">
              <div className="dest-row">
                <div className="dest-icon">
                  <AppleLogoIcon />
                </div>
                <div className="dest-body">
                  <div className="dest-title">Apple App Store (iOS)</div>
                  <input
                    className="dest-input"
                    type="url"
                    placeholder="https://apps.apple.com/app/id..."
                    value={iosUrl}
                    onChange={(e) => {
                      if (activeLink) setActiveLink(null);
                      setIosUrl(e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="dest-row">
                <div className="dest-icon">
                  <PlayStoreIcon />
                </div>
                <div className="dest-body">
                  <div className="dest-title">Google Play Store (Android)</div>
                  <input
                    className="dest-input"
                    type="url"
                    placeholder="https://play.google.com/store/apps/details?id=..."
                    value={androidUrl}
                    onChange={(e) => {
                      if (activeLink) setActiveLink(null);
                      setAndroidUrl(e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="dest-row">
                <div className="dest-icon">
                  <Globe size={16} />
                </div>
                <div className="dest-body">
                  <div className="dest-title">Website (Desktop & Fallback)</div>
                  <input
                    className="dest-input"
                    type="url"
                    placeholder="https://yourwebsite.com"
                    value={websiteUrl}
                    onChange={(e) => {
                      if (activeLink) setActiveLink(null);
                      setWebsiteUrl(e.target.value);
                    }}
                  />
                </div>
              </div>
            </div>

            <button type="submit" className="btn-apple" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Smartlink'}
            </button>

            {isLocalhost && (
              <p className="hint-note">
                Running locally. Once deployed on Vercel, generated links automatically
                use your live domain (e.g. <code>https://your-site.vercel.app/l/{draftSlug}</code>).
              </p>
            )}
          </form>

          {/* Right: Ceramic Output & QR Card */}
          <aside className="ceramic-card output-card">
            <h2 className="section-heading" style={{ fontSize: 18 }}>
              {activeLink ? activeLink.appName : 'Ready to share'}
            </h2>
            <p className="section-caption" style={{ marginBottom: 18 }}>
              {activeLink
                ? 'Active across iOS, Android, and Desktop.'
                : 'Live link and QR code update automatically.'}
            </p>

            <div className="link-pill-box">
              <span className="link-pill-url" title={previewUrl}>
                {previewUrl}
              </span>
              <button
                type="button"
                className="btn-pill"
                onClick={() => copyToClipboard(previewUrl)}
              >
                {copiedUrl === previewUrl ? <Check size={13} /> : <Copy size={13} />}
                {copiedUrl === previewUrl ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div
              className="qr-well"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
              aria-label="QR code for smartlink"
            />

            <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-pill"
                onClick={() => downloadQrPng(previewUrl, `${draftSlug}-qr.png`)}
              >
                <Download size={13} />
                Download QR
              </button>

              {activeLink && (
                <a
                  className="btn-pill"
                  href={`${activeLink.isStateless ? '/s/' : '/l/'}${activeLink.slug}?preview=1`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  Preview Hub
                </a>
              )}
            </div>

            <div className="test-routes">
              <div className="test-route-row">
                <span>iPhone / iPad</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="test-route-target">{iosLabel}</span>
                  {activeLink && (
                    <a
                      className="btn-pill"
                      href={`${activeLink.isStateless ? '/s/' : '/l/'}${activeLink.slug}?device=ios&notrack=1`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Test
                    </a>
                  )}
                </div>
              </div>

              <div className="test-route-row">
                <span>Android</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="test-route-target">{androidLabel}</span>
                  {activeLink && (
                    <a
                      className="btn-pill"
                      href={`${activeLink.isStateless ? '/s/' : '/l/'}${activeLink.slug}?device=android&notrack=1`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Test
                    </a>
                  )}
                </div>
              </div>

              <div className="test-route-row">
                <span>Laptop / Desktop</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="test-route-target">{desktopLabel}</span>
                  {activeLink && (
                    <a
                      className="btn-pill"
                      href={`${activeLink.isStateless ? '/s/' : '/l/'}${activeLink.slug}?device=desktop&notrack=1`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Test
                    </a>
                  )}
                </div>
              </div>
            </div>
          </aside>
        </section>

        {/* Ad Slot */}
        <AdSlot />

        {/* Links Created in This Browser */}
        {links.length > 0 && (
          <section className="links-section" aria-label="Your smartlinks">
            <h2 className="section-heading" style={{ marginBottom: 14 }}>
              Your Links
            </h2>
            <div className="links-stack">
              {links.map((item) => {
                const fullUrl = `${origin}/l/${item.slug}`;
                return (
                  <div key={item.slug} className="link-item">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 15 }}>{item.appName}</div>
                      <div
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 12,
                          color: 'var(--apple-blue)',
                          marginTop: 2,
                        }}
                      >
                        {fullUrl}
                      </div>
                    </div>

                    <div className="link-meta-chips tabular">
                      <span>
                        <strong>{item.stats?.total || 0}</strong> clicks
                      </span>
                      <span>iOS {item.stats?.ios || 0}</span>
                      <span>Android {item.stats?.android || 0}</span>
                      <span>Web {item.stats?.desktop || 0}</span>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn-pill"
                        onClick={() => copyToClipboard(fullUrl)}
                      >
                        {copiedUrl === fullUrl ? <Check size={13} /> : <Copy size={13} />}
                        Copy
                      </button>
                      <button
                        type="button"
                        className="btn-pill"
                        onClick={() => downloadQrPng(fullUrl, `${item.slug}-qr.png`)}
                      >
                        <Download size={13} />
                        QR
                      </button>
                      <button
                        type="button"
                        className="btn-pill btn-pill-danger"
                        onClick={() => handleDelete(item)}
                        aria-label={`Delete ${item.appName}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      <footer className="footer">
        <span>Smartlink · Free Device-Aware App Routing</span>
        <span>iOS · Android · Web</span>
      </footer>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
