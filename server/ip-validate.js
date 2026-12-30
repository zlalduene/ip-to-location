'use strict';

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function normalizeIPv6(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (!s.includes(':')) return IPV4.test(s) ? s : null;

  if (s.includes('::')) {
    const [head, tail] = s.split('::');
    const headParts = head ? head.split(':').filter(Boolean) : [];
    const tailParts = tail ? tail.split(':').filter(Boolean) : [];
    const missing = 8 - headParts.length - tailParts.length;
    if (missing < 0) return null;
    const parts = [...headParts, ...Array(missing).fill('0'), ...tailParts];
    if (parts.length !== 8) return null;
    if (parts.some((p) => !/^[0-9a-fA-F]{1,4}$/.test(p))) return null;
    return parts.map((p) => p.toLowerCase()).join(':');
  }

  const parts = s.split(':');
  if (parts.length !== 8) return null;
  if (parts.some((p) => !/^[0-9a-fA-F]{1,4}$/.test(p))) return null;
  return parts.map((p) => p.toLowerCase()).join(':');
}

function isValidIP(input) {
  const s = String(input || '').trim();
  if (!s) return false;
  if (IPV4.test(s)) return true;
  return normalizeIPv6(s) !== null;
}

function isIPv4(input) {
  return IPV4.test(String(input || '').trim());
}

module.exports = { isValidIP, isIPv4, normalizeIPv6 };
