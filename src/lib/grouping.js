/**
 * Dynamic URL-based grouping for TabCull.
 * Derives a clean root domain, readable site name (e.g. Facebook, Github, Daraz),
 * and consistent Chrome tab group color directly from each tab's URL.
 */

export const CHROME_GROUP_COLORS = [
  'blue',
  'cyan',
  'green',
  'yellow',
  'orange',
  'pink',
  'purple',
  'red'
];

export const CHROME_COLOR_HEX = {
  grey: '#94a3b8',
  blue: '#60a5fa',
  red: '#f87171',
  yellow: '#facc15',
  green: '#34d399',
  pink: '#f472b6',
  purple: '#a78bfa',
  cyan: '#22d3ee',
  orange: '#fb923c'
};

// Common second-level labels under 2-letter country TLDs (e.g. .com.bd, .co.uk, .ac.bd)
const SECOND_LEVEL_TLDS = new Set([
  'co',
  'com',
  'org',
  'net',
  'gov',
  'edu',
  'ac',
  'mil',
  'ne',
  'or',
  'go',
  'sch',
  'nic'
]);

function isIpAddress(hostname) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  if (hostname.startsWith('[') && hostname.endsWith(']')) return true;
  return false;
}

/**
 * Extract the root domain from a URL (e.g. docs.google.com -> google.com,
 * shop.daraz.com.bd -> daraz.com.bd, localhost:5173 -> localhost).
 */
export function getRootDomain(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol === 'file:') {
    return 'local files';
  }

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/\.+$/, '')
    .replace(/^www\.(?=.*\.)/, '');
  if (!hostname) return null;

  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    return 'localhost';
  }

  if (isIpAddress(hostname)) {
    return hostname;
  }

  const parts = hostname.split('.').filter(Boolean);
  if (parts.length <= 2) {
    return hostname;
  }

  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];

  if (tld.length === 2 && SECOND_LEVEL_TLDS.has(sld)) {
    return parts.slice(-3).join('.');
  }

  return parts.slice(-2).join('.');
}

/**
 * Turn a root domain into a clean short group label:
 * facebook.com -> Facebook, github.com -> Github, daraz.com.bd -> Daraz,
 * my-app.dev -> My App, 127.0.0.1 -> 127.0.0.1
 */
export function formatSiteName(rootDomain) {
  if (!rootDomain || typeof rootDomain !== 'string') return '';
  if (rootDomain === 'local files') return 'Local Files';
  if (isIpAddress(rootDomain)) return rootDomain;

  const primary = rootDomain.split('.')[0] || rootDomain;
  return primary
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Deterministically map a domain string to one of Chrome's tab group colors.
 */
export function getDomainColor(domain) {
  let hash = 2166136261;
  for (let i = 0; i < domain.length; i += 1) {
    hash ^= domain.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % CHROME_GROUP_COLORS.length;
  return CHROME_GROUP_COLORS[index];
}

// Tab count suffix shown in Chrome's own tab strip, e.g. "Github · 4".
const GROUP_COUNT_SUFFIX = /\s+·\s+\d+$/;

export function stripGroupCount(title) {
  return String(title || '').replace(GROUP_COUNT_SUFFIX, '').trim();
}

export function formatGroupTitle(name, count) {
  return count > 0 ? `${name} · ${count}` : name;
}

export function getGroupColorHex(color) {
  return CHROME_COLOR_HEX[color] || CHROME_COLOR_HEX.grey;
}

/**
 * Derive group metadata (id, title, color) directly from a Chrome tab's URL.
 */
export function getTabGroupInfo(tab) {
  const rawUrl = tab?.url || tab?.pendingUrl || '';
  const domain = getRootDomain(rawUrl);
  if (!domain) return null;

  return {
    id: domain,
    domain,
    title: formatSiteName(domain),
    color: getDomainColor(domain)
  };
}
