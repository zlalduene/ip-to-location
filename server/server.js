'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { lookup } = require('./ip-lookup');
const { isValidIP } = require('./ip-validate');

const PORT = Number(process.env.PORT || 8848);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BATCH = 50;
const BATCH_GAP_MS = 120;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, rel);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    sendJson(res, 200, { ok: true, service: 'ip-lookup', time: new Date().toISOString() });
    return;
  }

  if (urlPath === '/api/query') {
    try {
      const params = new URL(req.url, 'http://localhost').searchParams;
      const ip = (params.get('ip') || '').trim();
      if (ip && !isValidIP(ip)) {
        sendJson(res, 400, { ok: false, error: `"${ip}" 不是合法的 IP 地址`, code: 'INVALID_IP' });
        return;
      }
      const result = await lookup(ip);
      sendJson(res, 200, { ok: true, data: result });
    } catch (error) {
      sendJson(res, 502, { ok: false, error: error.message, code: error.code || 'LOOKUP_FAILED' });
    }
    return;
  }

  if (urlPath === '/api/batch') {
    try {
      const raw = await readBody(req);
      let parsed;
      try {
        parsed = JSON.parse(raw || '{}');
      } catch {
        sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
        return;
      }

      const list = Array.isArray(parsed.ips) ? parsed.ips : [];
      const cleaned = [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))];

      if (!cleaned.length) {
        sendJson(res, 400, { ok: false, error: '请至少提供一个 IP' });
        return;
      }
      if (cleaned.length > MAX_BATCH) {
        sendJson(res, 400, { ok: false, error: `单次最多查询 ${MAX_BATCH} 个 IP` });
        return;
      }

      const invalid = cleaned.filter((ip) => !isValidIP(ip));
      if (invalid.length) {
        sendJson(res, 400, { ok: false, error: `以下不是合法 IP：${invalid.join('、')}`, code: 'INVALID_IP' });
        return;
      }

      const results = [];
      for (const ip of cleaned) {
        try {
          results.push({ ip, ok: true, data: await lookup(ip) });
        } catch (error) {
          results.push({ ip, ok: false, error: error.message });
        }
        if (cleaned.indexOf(ip) < cleaned.length - 1) {
          await new Promise((r) => setTimeout(r, BATCH_GAP_MS));
        }
      }
      sendJson(res, 200, { ok: true, count: results.length, results });
    } catch (error) {
      sendJson(res, 500, { ok: false, error: error.message });
    }
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    await serveStatic(req, res);
    return;
  }

  res.writeHead(405, { Allow: 'GET, HEAD, POST' }).end('Method Not Allowed');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error('');
    console.error(`  端口 ${PORT} 已被占用。`);
    console.error('  可能服务已在运行，请直接访问: http://127.0.0.1:' + PORT);
    console.error('  如需换端口: set PORT=9000 && node server\\server.js');
    console.error('');
    process.exit(1);
  }
  throw error;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`IP 查询服务已启动: http://127.0.0.1:${PORT}`);
});
