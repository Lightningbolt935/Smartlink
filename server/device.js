const INTERNAL_QUERY_KEYS = new Set(['device', 'preview', 'hub', 'notrack']);

export function detectDevice(userAgent = '', secChPlatform = '', overrideDevice = '') {
  const override = String(overrideDevice || '').trim().toLowerCase();
  if (override === 'ios') {
    return { platform: 'ios', deviceLabel: 'iPhone' };
  }
  if (override === 'android') {
    return { platform: 'android', deviceLabel: 'Android' };
  }
  if (override === 'desktop') {
    return { platform: 'desktop', deviceLabel: 'Desktop' };
  }

  const ua = String(userAgent || '');
  const ch = String(secChPlatform || '').replace(/"/g, '').trim().toLowerCase();

  if (ch === 'android' || /android/i.test(ua)) {
    return { platform: 'android', deviceLabel: 'Android' };
  }

  if (ch === 'ios' || /iphone|ipod|ipad/i.test(ua)) {
    return {
      platform: 'ios',
      deviceLabel: /ipad/i.test(ua) ? 'iPad' : 'iPhone',
    };
  }

  if (ch === 'macos' || /macintosh|mac os x/i.test(ua)) {
    return { platform: 'desktop', deviceLabel: 'macOS' };
  }
  if (ch === 'windows' || /windows nt/i.test(ua)) {
    return { platform: 'desktop', deviceLabel: 'Windows' };
  }
  return { platform: 'desktop', deviceLabel: 'Desktop' };
}

export function appendQueryParams(destinationUrl, incomingQuery = {}) {
  if (!destinationUrl) return '';
  const entries = Object.entries(incomingQuery || {}).filter(
    ([k, v]) => !INTERNAL_QUERY_KEYS.has(k) && v !== undefined && v !== ''
  );
  if (entries.length === 0) return destinationUrl;

  try {
    const parsed = new URL(destinationUrl);
    for (const [key, val] of entries) {
      const value = Array.isArray(val) ? String(val[0]) : String(val);
      if (!parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, value);
      }
    }
    return parsed.toString();
  } catch {
    return destinationUrl;
  }
}

export function resolveDestination(
  link,
  deviceInfo,
  { forceLanding = false, incomingQuery = {} } = {}
) {
  const androidUrl = appendQueryParams(link.androidUrl || '', incomingQuery);
  const iosUrl = appendQueryParams(link.iosUrl || '', incomingQuery);
  const websiteUrl = appendQueryParams(link.websiteUrl || '', incomingQuery);

  if (forceLanding) {
    return {
      action: 'landing',
      destinationType: 'landing',
      destinationUrl: websiteUrl || iosUrl || androidUrl || '',
    };
  }

  if (deviceInfo.platform === 'android') {
    if (androidUrl) {
      return {
        action: 'redirect',
        destinationType: 'android_store',
        destinationUrl: androidUrl,
      };
    }
    if (websiteUrl) {
      return {
        action: 'redirect',
        destinationType: 'website',
        destinationUrl: websiteUrl,
      };
    }
    return { action: 'landing', destinationType: 'landing', destinationUrl: iosUrl };
  }

  if (deviceInfo.platform === 'ios') {
    if (iosUrl) {
      return {
        action: 'redirect',
        destinationType: 'ios_store',
        destinationUrl: iosUrl,
      };
    }
    if (websiteUrl) {
      return {
        action: 'redirect',
        destinationType: 'website',
        destinationUrl: websiteUrl,
      };
    }
    return { action: 'landing', destinationType: 'landing', destinationUrl: androidUrl };
  }

  if (websiteUrl) {
    return {
      action: 'redirect',
      destinationType: 'website',
      destinationUrl: websiteUrl,
    };
  }

  return {
    action: 'landing',
    destinationType: 'landing',
    destinationUrl: iosUrl || androidUrl || '',
  };
}
