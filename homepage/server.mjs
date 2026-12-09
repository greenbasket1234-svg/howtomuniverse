// HOWTOM 회사 홈페이지 서버
// - public/ 폴더의 정적 파일을 그대로 보여줍니다.
// - POST /api/inquiry 로 들어온 상담 신청을 저장합니다.
//   * DATABASE_URL 이 있으면 homepage_inquiries 테이블에 저장 (Universe와 같은 DB를 써도 됩니다)
//   * INQUIRY_WEBHOOK_URL 이 있으면 슬랙/디스코드 등 웹훅으로 알림
//   * 둘 다 없어도 Railway 로그(Deploy Logs)에는 항상 남습니다.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const WEBHOOK_URL = process.env.INQUIRY_WEBHOOK_URL || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

// ---------- DB (선택) ----------
let pool = null;
async function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (pool) return pool;
  const { default: pg } = await import('pg');
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 2,
    ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
  });
  await pool.query(`CREATE TABLE IF NOT EXISTS homepage_inquiries (
    id BIGSERIAL PRIMARY KEY,
    company TEXT NOT NULL,
    phone TEXT NOT NULL,
    budget TEXT,
    message TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  return pool;
}

// ---------- 간단한 도배 방지 (IP당 10분에 5건) ----------
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 5;
}

function clean(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleInquiry(req, res) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  if (rateLimited(ip)) return sendJson(res, 429, { ok: false, error: '잠시 후 다시 시도해 주세요.' });

  let data;
  try {
    data = JSON.parse(await readBody(req));
  } catch {
    return sendJson(res, 400, { ok: false, error: '잘못된 요청입니다.' });
  }
  // 봇 차단용 숨은 필드: 사람은 비워 둡니다.
  if (data.website) return sendJson(res, 200, { ok: true });

  const inquiry = {
    company: clean(data.company, 100),
    phone: clean(data.phone, 40),
    budget: clean(data.budget, 40),
    message: clean(data.message, 2000),
  };
  if (!inquiry.company || !/^[0-9+\-\s()]{8,20}$/.test(inquiry.phone)) {
    return sendJson(res, 400, { ok: false, error: '회사명과 연락처를 확인해 주세요.' });
  }

  console.log('[inquiry]', new Date().toISOString(), JSON.stringify(inquiry));

  let saved = false;
  try {
    const db = await getPool();
    if (db) {
      await db.query(
        'INSERT INTO homepage_inquiries (company, phone, budget, message, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6)',
        [inquiry.company, inquiry.phone, inquiry.budget, inquiry.message, ip, clean(req.headers['user-agent'], 300)],
      );
      saved = true;
    }
  } catch (err) {
    console.error('[inquiry] DB 저장 실패:', err.message);
  }

  try {
    if (WEBHOOK_URL) {
      const text = `새 상담 신청\n회사: ${inquiry.company}\n연락처: ${inquiry.phone}\n월 예산: ${inquiry.budget || '-'}\n내용: ${inquiry.message || '-'}`;
      await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, content: text }),
        signal: AbortSignal.timeout(5000),
      });
      saved = true;
    }
  } catch (err) {
    console.error('[inquiry] 웹훅 전송 실패:', err.message);
  }

  if (!saved && (process.env.DATABASE_URL || WEBHOOK_URL)) {
    return sendJson(res, 500, { ok: false, error: '접수 중 문제가 생겼어요. 전화나 이메일로 연락 부탁드립니다.' });
  }
  return sendJson(res, 200, { ok: true });
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }

  let target = filePath;
  try {
    const s = await stat(target);
    if (s.isDirectory()) target = path.join(target, 'index.html');
  } catch {
    // 없는 주소는 홈으로 (예: 예전 사이트 링크)
    res.writeHead(302, { Location: '/' });
    return res.end();
  }
  try {
    const buf = await readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/health') return sendJson(res, 200, { ok: true });
    if (req.url === '/api/inquiry') {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false });
      return await handleInquiry(req, res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return await serveStatic(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { ok: false });
  }
});

server.listen(PORT, () => console.log(`HOWTOM homepage on :${PORT}`));
