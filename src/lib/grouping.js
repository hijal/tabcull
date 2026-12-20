/**
 * Dynamic URL-based grouping for TabCull.
 * Derives a clean root domain and consistent Chrome tab group color
 * directly from each tab's URL without any hardcoded site list.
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

/**
 * Derive group metadata (id, title, color) directly from a Chrome tab's URL.
 */
export function getTabGroupInfo(tab) {
  const rawUrl = tab?.url || tab?.pendingUrl || '';
  const domain = getRootDomain(rawUrl);
  if (!domain) return null;

  return {
    id: domain,
    title: domain,
    color: getDomainColor(domain)
  };
}
