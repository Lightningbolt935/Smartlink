import React from 'react';

/**
 * Clean, layout-stable Ad / Sponsor container.
 * Replace the inner placeholder with your Google AdSense <ins className="adsbygoogle" />
 * or sponsor embed script before launch.
 */
export default function AdSlot() {
  return (
    <aside className="ad-slot" aria-label="Sponsored advertisement">
      <div>
        <div className="ad-label">Sponsored · Ad Unit Ready</div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
          Free for everyone, supported by clean, non-intrusive ads.
        </div>
      </div>
      <div
        id="smartlink-ad-container"
        style={{
          fontSize: 12,
          color: 'var(--text-tertiary)',
          fontFamily: 'var(--font-mono)',
        }}
      >
        728×90 / Responsive AdSense Slot
      </div>
    </aside>
  );
}
