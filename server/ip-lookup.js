'use strict';

const { isValidIP, isIPv4 } = require('./ip-validate');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TIMEOUT_MS = 12000;
const TICKET_TTL_MS = 10 * 60 * 1000;

let ticketCache = { value: null, expiresAt: 0, inflight: null };

function withTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function fetchText(url, options = {}) {
  const res = await withTimeout(url, {
    headers: { 'User-Agent': UA, Accept: '*/*', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchJson(url, options = {}) {
  const res = await withTimeout(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json,*/*', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function getTicket() {
  if (ticketCache.value && Date.now() < ticketCache.expiresAt) return ticketCache.value;
  if (ticketCache.inflight) return ticketCache.inflight;

  ticketCache.inflight = (async () => {
    const html = await fetchText('https://ip.cn/');
    const match = html.match(/_ticket\s*=\s*"([0-9a-f]{20,})"/);
    if (!match) throw new Error('未能从 ip.cn 获取 ticket');
    ticketCache.value = match[1];
    ticketCache.expiresAt = Date.now() + TICKET_TTL_MS;
    return ticketCache.value;
  })();

  try {
    return await ticketCache.inflight;
  } finally {
    ticketCache.inflight = null;
  }
}

async function invalidateTicket() {
  ticketCache = { value: null, expiresAt: 0, inflight: null };
}

function joinLocation(parts) {
  return parts.filter(Boolean).join(' ');
}

async function queryIpCn(ip) {
  const ticket = await getTicket();
  const url = `https://my.ip.cn/json/?ticket=${encodeURIComponent(ticket)}${ip ? `&ip=${encodeURIComponent(ip)}` : ''}`;
  const json = await fetchJson(url, { headers: { Referer: 'https://ip.cn/' } });

  if (!json || json.status !== true || !json.data) {
    const msg = (json && json.msg) || 'ip.cn 返回异常';
    if (/ticket|token|auth|sign/i.test(msg)) await invalidateTicket();
    throw new Error(msg);
  }

  const d = json.data;
  const location = joinLocation([d.country, d.province, d.city, d.district]);
  return {
    ip: d.ip,
    country: d.country || '',
    province: d.province || '',
    city: d.city || '',
    district: d.district || '',
    isp: d.isp || '',
    location,
    version: d.ip && d.ip.includes(':') ? 'IPv6' : 'IPv4',
    source: 'ip.cn',
    sourceLabel: 'ip.cn（ipip 同源·国内库）',
    precision: d.district ? '区县级' : d.city ? '地级市' : d.province ? '省级' : '国家级',
    precisionLevel: d.district ? 4 : d.city ? 3 : d.province ? 2 : 1,
    latitude: null,
    longitude: null,
    timezone: null,
  };
}

async function queryIpIp(ip) {
  const url = `https://myip.ipip.net/json${ip ? `?ip=${encodeURIComponent(ip)}` : ''}`;
  const json = await fetchJson(url);
  if (!json || json.ret !== 'ok' || !json.data) throw new Error('ipip 返回异常');

  const loc = Array.isArray(json.data.location) ? json.data.location : [];
  const location = joinLocation(loc);
  return {
    ip: json.data.ip,
    country: loc[0] || '',
    province: loc[1] || '',
    city: loc[2] || '',
    district: loc[3] || '',
    isp: loc[4] || '',
    location,
    version: json.data.ip && json.data.ip.includes(':') ? 'IPv6' : 'IPv4',
    source: 'ipip',
    sourceLabel: 'ipip.net（官方免登录）',
    precision: loc[3] ? '区县级' : loc[2] ? '地级市' : loc[1] ? '省级' : '国家级',
    precisionLevel: loc[3] ? 4 : loc[2] ? 3 : loc[1] ? 2 : 1,
    latitude: null,
    longitude: null,
    timezone: null,
  };
}

async function queryIpApi(ip) {
  const target = ip || '';
  const url = `http://ip-api.com/json/${encodeURIComponent(target)}?lang=zh-CN&fields=status,message,query,country,regionName,city,district,zip,lat,lon,timezone,isp,org,as,asname,mobile,proxy,hosting`;
  const json = await fetchJson(url);
  if (!json || json.status !== 'success') throw new Error((json && json.message) || 'ip-api 返回异常');

  const location = joinLocation([json.country, json.regionName, json.city, json.district]);
  return {
    ip: json.query,
    country: json.country || '',
    province: json.regionName || '',
    city: json.city || '',
    district: json.district || '',
    isp: json.isp || '',
    location,
    version: json.query && json.query.includes(':') ? 'IPv6' : 'IPv4',
    source: 'ip-api',
    sourceLabel: 'ip-api.com（海外库·含经纬度）',
    precision: json.district ? '区县级' : json.city ? '地级市' : '国家级',
    precisionLevel: json.district ? 4 : json.city ? 3 : 1,
    latitude: typeof json.lat === 'number' ? json.lat : null,
    longitude: typeof json.lon === 'number' ? json.lon : null,
    timezone: json.timezone || null,
  };
}

const SOURCES = [
  { name: 'ip.cn', run: queryIpCn },
  { name: 'ipip', run: queryIpIp },
  { name: 'ip-api', run: queryIpApi },
];

async function lookup(ip) {
  const target = ip ? String(ip).trim() : '';
  if (target && !isValidIP(target)) {
    const err = new Error(`"${target}" 不是合法的 IP 地址`);
    err.code = 'INVALID_IP';
    throw err;
  }

  const attempts = [];
  for (const source of SOURCES) {
    try {
      const result = await source.run(target);
      result.fallback = attempts.length > 0;
      result.fallbackFrom = attempts.map((a) => a.source);
      result.attempts = attempts;
      return result;
    } catch (error) {
      attempts.push({ source: source.name, error: error.message });
    }
  }

  const err = new Error(`所有数据源均查询失败：${attempts.map((a) => `${a.source}(${a.error})`).join('; ')}`);
  err.code = 'ALL_SOURCES_FAILED';
  err.attempts = attempts;
  throw err;
}

module.exports = { lookup, getTicket, invalidateTicket };
