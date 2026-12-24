// 장기렌트 견적·상담 신청 사이트 서버 (homepage/ 와 같은 방식의 별도 서비스)
//  - public/ 정적 파일, POST /api/recommend(AI 차 추천), /api/check(AI 견적서 점검), /api/lead(상담 신청)
//  - HTML의 {{>이름}} 은 partials/이름.html 로 바꿔 보냅니다.
//  - 신청은 유니버스와 같은 DB의 rentcar_leads 에 저장하고, 유니버스 > 하우투카 > 상담 DB에서 봅니다.
//  - 신청을 실제로 받으려면 LEADS_OPEN=1과 DATABASE_URL이 필요합니다.
//  - 켜진 제휴 업체가 없으면 하우투엠이 직접 상담하는 신청으로 받고, 제3자 제공 동의는 받지 않습니다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiReady, checkQuote, normalizeCheck, recommend } from './ai.mjs';
import { CHOICES, CONSENT_VERSION, isKnownModel, modelLabel, quote } from './public/catalog.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(dir, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SITE_NAME = process.env.SITE_NAME || '하우투카';
const LEADS_OPEN = process.env.LEADS_OPEN === '1';
/** 사이트 전체에서 하루에 AI를 부르는 횟수 한도(요금 보호, 서버를 다시 켜면 0부터). 넘으면 규칙으로 답합니다. */
const AI_DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 300;
/** 이름·연락처 보관 기간. 동의 문구와 같아야 합니다. 3개월로 동의받은 예전 신청(consent_version에 -draft가 있는 것)은 3개월을 지킵니다. */
const RETENTION_SQL = `CASE WHEN consent_version LIKE '%-draft%' THEN interval '3 months' ELSE interval '1 year' END`;
const SOURCE_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'n_media', 'n_keyword', 'gclid', 'fbclid'];

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

let poolPromise = null;
function getPool() {
  if (!process.env.DATABASE_URL) return Promise.resolve(null);
  poolPromise ??= (async () => {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 10_000,
      ssl: process.env.PGSSL === 'disable' ? false : { rejectUnauthorized: false },
    });
    pool.on('error', e => console.error('[rentcar] DB 연결 오류:', e.message));
    try { await pool.query(await readFile(path.join(dir, 'schema.sql'), 'utf8')); } catch (e) { await pool.end(); throw e; }
    return pool;
  })().catch(e => { poolPromise = null; throw e; });
  return poolPromise;
}

function sendJson(res, status, body) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

async function siteState() {
  if (!LEADS_OPEN) return { open: false, partners: [] };
  const db = await getPool();
  if (!db) return { open: false, partners: [] };
  const { rows } = await db.query('SELECT id::text AS id, name FROM rentcar_partners WHERE active ORDER BY id');
  return { open: true, partners: rows };
}

// 도배 방지: IP당 10분에 신청 5건, AI 15건
const hits = new Map();
const WINDOW = 10 * 60_000;
function rateLimited(kind, ip, max) {
  const now = Date.now(); const key = `${kind}|${ip}`;
  const list = (hits.get(key) || []).filter(t => now - t < WINDOW);
  if (list.length >= max) return true;
  list.push(now); hits.set(key, list);
  return false;
}
setInterval(() => { for (const [k, l] of hits) if (Date.now() - l[l.length - 1] > WINDOW) hits.delete(k); }, WINDOW).unref();
const clientIp = req => clean(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress, 64);

let aiDay = ''; let aiCount = 0;
function aiAllowed() {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  if (day !== aiDay) { aiDay = day; aiCount = 0; }
  return ++aiCount <= AI_DAILY_LIMIT;
}

async function readBody(req, limit = 16 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('too_large'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

/** 견적서에서 차종을 찾지 못한 신청 */
const ANY_CAR = '차종 상담';

/** 신청 내용 검사. 가격은 브라우저가 보낸 값을 믿지 않고 다시 계산합니다. */
function parseLead(d, partners) {
  const name = clean(d.name, 20); const phone = String(d.phone ?? '').replace(/\D/g, '');
  if (!name) return { error: '이름을 적어 주세요.' };
  if (!/^01\d{8,9}$/.test(phone)) return { error: '휴대폰 번호를 확인해 주세요.' };
  for (const [key, list] of Object.entries(CHOICES)) if (!list.includes(d[key])) return { error: '상담 조건을 다시 골라 주세요.' };
  if (d.agreeCollect !== true || (partners.length > 0 && d.agreeShare !== true)) return { error: '필수 동의를 확인해 주세요.' };
  let car;
  if (d.model !== undefined) {
    if (d.model !== ANY_CAR && !isKnownModel(d.model)) return { error: '차종을 다시 골라 주세요.' };
    car = { car: modelLabel(d.model), engine: null, trim: null, extras: [], sum: null, date: null };
  } else {
    car = quote(d.selection);
    if (!car) return { error: '선택한 옵션을 다시 확인해 주세요.' };
  }
  const source = {};
  for (const k of SOURCE_KEYS) { const v = clean(d.source?.[k], 200); if (v) source[k] = v; }
  const entry = ['ai', 'check'].includes(d.entry) ? d.entry : 'quote';
  let check = null;
  if (entry === 'check' && d.check) {
    const c = normalizeCheck(d.check);
    check = { car: c.car, monthly: c.monthly, months: c.months, prepay: c.prepay, deposit: c.deposit, missing: Object.keys(c.items).filter(k => c.items[k].state !== 'ok') };
  }
  return { value: { name, phone, car, source, entry, need: entry === 'ai' ? clean(d.need, 1000) || null : null, check, marketing: d.agreeMarketing === true } };
}

async function readJson(req, limit) {
  try { const d = JSON.parse(await readBody(req, limit)); return d && typeof d === 'object' ? d : null; } catch { return null; }
}

async function handleAi(req, res, kind) {
  if (rateLimited('ai', clientIp(req), 15)) return sendJson(res, 429, { error: '잠시 후 다시 시도해 주세요.' });
  // 사진은 브라우저에서 줄여서 보내므로 5MB면 충분합니다.
  const d = await readJson(req, kind === 'check' ? 5 * 1024 * 1024 : undefined);
  if (!d) return sendJson(res, 400, { error: '내용이 너무 길거나 사진이 커요. 줄여서 다시 시도해 주세요.' });
  if (kind === 'recommend') {
    const needs = (Array.isArray(d.needs) ? d.needs : []).map(n => clean(n, 600)).filter(Boolean).slice(-6);
    if (!needs.length) return sendJson(res, 400, { error: '필요한 차를 한 줄만 적어 주세요.' });
    return sendJson(res, 200, await recommend(needs, (Array.isArray(d.current) ? d.current : []).slice(0, 3), aiReady() && aiAllowed()));
  }
  const text = String(d.text ?? '').trim().slice(0, 5000);
  const image = ['image/jpeg', 'image/png', 'image/webp'].includes(d.image?.type) && /^[A-Za-z0-9+/]+=*$/.test(d.image.data || '') ? { type: d.image.type, data: d.image.data } : null;
  if (!text && !image) return sendJson(res, 400, { error: '견적 내용을 붙여 넣거나 사진을 올려 주세요.' });
  const r = await checkQuote(text, image, aiReady() && aiAllowed());
  if (r.error) return sendJson(res, 503, r);
  return r.isQuote ? sendJson(res, 200, r) : sendJson(res, 422, { error: '견적서로 보이지 않아요. 월 납입금과 계약 기간이 나온 내용을 넣어 주세요.' });
}

async function handleLead(req, res) {
  const ip = clientIp(req);
  if (rateLimited('lead', ip, 5)) return sendJson(res, 429, { error: '잠시 후 다시 시도해 주세요.' });
  const d = await readJson(req);
  if (!d) return sendJson(res, 400, { error: '잘못된 요청이에요.' });
  if (d.website) return sendJson(res, 200, { ok: true }); // 봇만 채우는 숨은 칸
  try {
    const state = await siteState();
    if (!state.open) return sendJson(res, 503, { error: '아직 상담 신청을 받지 않아요.' });
    const { value: v, error } = parseLead(d, state.partners);
    if (error) return sendJson(res, 400, { error });
    // 화면을 열어 둔 사이 동의 문구가 바뀌었으면 새 문구로 다시 동의받습니다.
    if (d.consentVersion !== CONSENT_VERSION) return sendJson(res, 409, { error: '동의 내용이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.' });
    // 고객이 본 업체 목록과 지금 목록이 다르면 동의를 다시 받습니다.
    const shown = Array.isArray(d.partnerIds) ? d.partnerIds.map(String).join() : '';
    if (shown !== state.partners.map(p => p.id).join()) return sendJson(res, 409, { error: '상담 업체 목록이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.' });
    const db = await getPool();
    await db.query(
      `INSERT INTO rentcar_leads (name, phone, customer_type, term, km, timing, car, engine, trim, options, price_manwon, price_date, source,
         consent_version, consent_partners, marketing_agreed, ip, user_agent, entry, need, quote_check, duplicate)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
         EXISTS (SELECT 1 FROM rentcar_leads WHERE phone=$2 AND created_at > now() - interval '30 days'))`,
      [v.name, v.phone, d.who, d.term, d.km, d.timing, v.car.car, v.car.engine, v.car.trim, JSON.stringify(v.car.extras), v.car.sum, v.car.date,
        JSON.stringify(v.source), CONSENT_VERSION, JSON.stringify(state.partners), v.marketing, ip, clean(req.headers['user-agent'], 300), v.entry, v.need, v.check && JSON.stringify(v.check)]);
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    // 개인정보가 로그에 남지 않게 오류 이름만 적습니다.
    console.error('[rentcar] 신청 저장 실패:', e.code || e.message);
    return sendJson(res, 500, { error: '접수하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
}

/** 보관 기간이 지난 신청에서 개인정보를 지웁니다. 건수·차종 통계는 남깁니다. */
async function eraseExpired() {
  try {
    const db = await getPool();
    if (!db) return;
    const r = await db.query(
      `UPDATE rentcar_leads SET name='', phone='', ip=NULL, user_agent=NULL, memo=NULL, need=NULL, quote_check=NULL, source=source - 'gclid' - 'fbclid', erased_at=now()
        WHERE erased_at IS NULL AND created_at < now() - ${RETENTION_SQL}`);
    // 업체가 적은 상담 메모에도 개인정보가 있을 수 있어 같이 지웁니다. 상담 상태는 통계로 남깁니다.
    await db.query('UPDATE rentcar_consults c SET memo=NULL FROM rentcar_leads l WHERE l.id=c.lead_id AND l.erased_at IS NOT NULL AND c.memo IS NOT NULL');
    if (r.rowCount) console.log(`[rentcar] 보관 기간이 지난 신청 ${r.rowCount}건의 개인정보를 지웠습니다.`);
  } catch (e) { console.error('[rentcar] 개인정보 정리 실패:', e.code || e.message); }
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/robots.txt') {
    // 정식으로 열기 전에는 검색에 나오지 않게 합니다.
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(LEADS_OPEN ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n');
  }
  const file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : path.extname(pathname) ? pathname : `${pathname}.html`));
  const type = MIME[path.extname(file)];
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !type) { res.writeHead(404, HEADERS); return res.end('Not found'); }
  let buf;
  try { buf = await readFile(file); } catch { res.writeHead(404, HEADERS); return res.end('Not found'); }
  if (type.startsWith('text/html')) {
    let html = buf.toString('utf8');
    for (const [tag, name] of [...html.matchAll(/\{\{>([a-z]+)\}\}/g)]) html = html.replace(tag, await readFile(path.join(dir, 'partials', `${name}.html`), 'utf8'));
    buf = Buffer.from(html.replaceAll('{{SITE}}', SITE_NAME.replace(/[<>&"]/g, '')));
  }
  res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache', ...(LEADS_OPEN ? {} : { 'X-Robots-Tag': 'noindex' }) });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname === '/health') return sendJson(res, 200, { ok: true });
    if (pathname === '/api/lead') return req.method === 'POST' ? await handleLead(req, res) : sendJson(res, 405, {});
    if (pathname === '/api/recommend' || pathname === '/api/check') return req.method === 'POST' ? await handleAi(req, res, pathname.slice(5)) : sendJson(res, 405, {});
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, {});
    if (pathname === '/api/site') return sendJson(res, 200, { ...await siteState(), ai: aiReady() });
    return await serveStatic(req, res, decodeURIComponent(pathname));
  } catch (e) {
    console.error('[rentcar]', e.code || e.message);
    if (!res.headersSent) sendJson(res, 500, { error: '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' });
  }
}).listen(PORT, () => console.log(`${SITE_NAME} on :${PORT} (신청 ${LEADS_OPEN ? '받음' : '받지 않음'}, AI ${aiReady() ? '켜짐' : '꺼짐'})`));

void eraseExpired();
setInterval(eraseExpired, 6 * 3_600_000).unref();
