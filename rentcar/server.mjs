// 장기렌트 견적·상담 신청 사이트 서버 (homepage/ 와 같은 방식의 별도 서비스)
//  - public/ 정적 파일, POST /api/recommend(AI 차 추천), /api/check(AI 견적서 점검), /api/lead(상담 신청)
//  - HTML의 {{>이름}} 은 partials/이름.html 로 바꿔 보냅니다.
//  - 신청은 유니버스와 같은 DB의 rentcar_leads 에 저장하고, 유니버스 > 하우투카 > 상담 DB에서 봅니다.
//  - 신청을 실제로 받으려면 LEADS_OPEN=1과 DATABASE_URL이 필요합니다.
//  - 켜진 제휴 업체가 없으면 하우투엠이 직접 상담하는 신청으로 받고, 제3자 제공 동의는 받지 않습니다.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiReady, checkQuote, normalizeCheck, recommend } from './ai.mjs';
import {
  PARTNER_LIST_SQL, canHaveChildren, confirmContract, createPartner, digitsPhone, isSelfReferral, isValidPhone, isValidRefCode,
  parseIntro, valueGap, refCodeFromCookie, refCookieHeader, setContractStatus, updatePartner,
} from './referral.mjs';
import { decodeResult, leadPicks, resultText } from './public/result.js';
import { FINDER } from './public/match.js';
import { leadTouches } from './touch.mjs';
import { CHOICES, CONSENT_VERSION, estimate, isKnownModel, modelLabel, quote } from './public/catalog.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(dir, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SITE_NAME = process.env.SITE_NAME || '하우투카';
const LEADS_OPEN = process.env.LEADS_OPEN === '1';
/** 카카오톡 오픈채팅방 주소. 비어 있거나 오픈채팅 주소가 아니면 신청서에 오픈채팅 버튼이 나오지 않습니다. */
const OPENCHAT_URL = /^https:\/\/open\.kakao\.com\/[\w/-]+$/.test((process.env.OPENCHAT_URL || '').trim()) ? process.env.OPENCHAT_URL.trim() : '';
/** 부업(추천 파트너) 관리자 API 토큰. 설정하지 않으면 관리자 API는 503으로 막힙니다. */
const REFERRAL_ADMIN_TOKEN = process.env.REFERRAL_ADMIN_TOKEN || '';
/** 사이트 전체에서 하루에 AI를 부르는 횟수 한도(요금 보호, 서버를 다시 켜면 0부터). 넘으면 규칙으로 답합니다. */
const AI_DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 300;
/** 이름·연락처 보관 기간. 동의 문구와 같아야 합니다. 3개월로 동의받은 예전 신청(consent_version에 -draft가 있는 것)은 3개월을 지킵니다. */
const RETENTION_SQL = `CASE WHEN consent_version LIKE '%-draft%' THEN interval '3 months' ELSE interval '1 year' END`;
const SOURCE_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'campaign_id', 'adgroup_id', 'ad_id', 'n_media', 'n_keyword', 'gclid', 'fbclid', 'ttclid'];

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://www.googletagmanager.com https://connect.facebook.net; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.facebook.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://www.facebook.com https://www.google-analytics.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const SITE_URL = 'https://car.howtom.co.kr';
/** 검색에 알릴 화면. 파트너·관리 화면은 넣지 않습니다. */
const SITEMAP_PATHS = ['/', '/check', '/cars', '/fuel'];
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

/** 링크를 공유했을 때 나오는 미리보기. 그림은 public/og/<이름>.jpg (1200x630)이고, 여기 없는 화면은 첫 화면 것을 씁니다. 그림을 바꾸면 OG_VERSION을 올려 주세요. */
const OG_VERSION = 1;
const OG = {
  index: ['home', '차, 어떻게 고르고 렌트해요? | 하우투카', '가족, 용도, 월 예산을 적으면 예산에 맞는 차와 예상 월 납입금을 골라 드려요.'],
  check: ['check', '받은 렌트 견적서, 빠진 조건 찾기 | 하우투카', '견적서를 넣으면 AI가 빠진 조건과 업체에 물어볼 질문을 정리해 드려요.'],
  cars: ['cars', '차종과 옵션, 고르는 대로 계산 | 하우투카', '차와 옵션을 고르면 차량 가격과 예상 월 납입금이 바로 나와요.'],
  fuel: ['fuel', '연료비까지 더하면 어떤 차가 유리할까? | 하우투카', '1년에 타는 거리로 가솔린, 하이브리드, 전기차의 월 렌트료와 연료비를 비교해요.'],
};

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
  // 유니버스 > 하우투카 > 상담 DB에서 신청 받기를 끌 수 있습니다.
  if ((await db.query('SELECT leads_paused FROM rentcar_settings WHERE id = 1')).rows[0]?.leads_paused) return { open: false, partners: [] };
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
  // 연락받기 좋은 시간은 고객이 직접 적을 수도 있습니다.
  const contactTime = clean(d.contactTime, 30);
  if (!contactTime) return { error: '연락받기 좋은 시간을 알려 주세요.' };
  for (const [key, list] of Object.entries(CHOICES)) if (key !== 'contactTime' && !list.includes(d[key])) return { error: '상담 조건을 다시 골라 주세요.' };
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
    // 빠진 항목 키(missing)와 함께, 상담사가 볼 수 있게 항목별 상태와 읽은 내용(items)도 남깁니다.
    check = { car: c.car, monthly: c.monthly, months: c.months, prepay: c.prepay, deposit: c.deposit, missing: Object.keys(c.items).filter(k => c.items[k].state !== 'ok'),
      unclear: Object.keys(c.items).filter(k => c.items[k].state === 'check'), items: c.items };
  }
  // 고객이 화면에서 본 추정 조건. 금액은 서버가 다시 계산해서 남깁니다.
  let seen = null;
  const e = d.estimate;
  if (car.sum && e && [36, 48, 60].includes(e.months) && [0, 10, 20, 30].includes(e.prepayPct)
    && [0, 10, 20].includes(e.depositPct) && [10000, 20000, 30000].includes(e.km)) {
    const est = estimate(car.sum, e);
    if (est) seen = { months: e.months, prepayPct: e.prepayPct, depositPct: e.depositPct, km: e.km,
      monthlyManwon: Math.round(est.monthly * 10) / 10, totalManwon: Math.round(est.total) };
  }
  const picks = car.sum ? leadPicks(d.picks, d.undecided === true ? null : d.selection, seen) : null;
  // 첫 화면에서 고른 조건. 정해 둔 값만 남깁니다.
  const finder = {};
  for (const k of Object.keys(FINDER)) if (FINDER[k].includes(d.finder?.[k])) finder[k] = d.finder[k];
  // AI 대화는 신청할 때 보낸 것만 남깁니다(최근 8번, 질문·답 각 600자).
  const talk = entry === 'ai' && Array.isArray(d.talkLog)
    ? d.talkLog.slice(-8).map(t => ({ q: clean(t?.q, 600), a: clean(t?.a, 600) })).filter(t => t.q) : [];
  return { value: { name, phone, contactTime, car, picks, source, entry, need: entry === 'ai' ? clean(d.need, 1000) || null : null, check, seen, marketing: d.agreeMarketing === true,
    finder: Object.keys(finder).length ? finder : null, talk: talk.length ? talk : null, touches: leadTouches(d.touches) } };
}

async function readJson(req, limit) {
  try { const d = JSON.parse(await readBody(req, limit)); return d && typeof d === 'object' ? d : null; } catch { return null; }
}

async function handleAi(req, res, kind) {
  if (rateLimited('ai', clientIp(req), 15)) return sendJson(res, 429, { error: '잠시 후 다시 시도해 주세요.' });
  // 사진은 브라우저에서 줄여서 보내고, PDF는 4MB까지 받습니다(base64로 늘어나 약 5.5MB).
  const d = await readJson(req, kind === 'check' ? 6 * 1024 * 1024 : undefined);
  if (!d) return sendJson(res, 400, { error: '내용이 너무 길거나 파일이 커요. 4MB 이하로 줄여서 다시 시도해 주세요.' });
  if (kind === 'recommend') {
    const needs = (Array.isArray(d.needs) ? d.needs : []).map(n => clean(n, 600)).filter(Boolean).slice(-6);
    if (!needs.length) return sendJson(res, 400, { error: '필요한 차를 한 줄만 적어 주세요.' });
    return sendJson(res, 200, await recommend(needs, (Array.isArray(d.current) ? d.current : []).slice(0, 4), d.view, aiReady() && aiAllowed(), (Array.isArray(d.asked) ? d.asked : []).slice(-4).map(a => clean(a, 200)).filter(Boolean)));
  }
  const text = String(d.text ?? '').trim().slice(0, 5000);
  const image = ['image/jpeg', 'image/png', 'image/webp'].includes(d.image?.type) && /^[A-Za-z0-9+/]+=*$/.test(d.image.data || '') ? { type: d.image.type, data: d.image.data } : null;
  // PDF는 base64로 받고, 앞부분이 PDF 표시(%PDF → JVBERi)인지 확인합니다. 파일은 저장하지 않아요.
  const pdf = typeof d.pdf === 'string' && d.pdf.startsWith('JVBERi') && /^[A-Za-z0-9+/]+=*$/.test(d.pdf) ? d.pdf : null;
  if (!text && !image && !pdf) return sendJson(res, 400, { error: '견적 내용을 붙여 넣거나 사진·PDF를 올려 주세요.' });
  const r = await checkQuote(text, image, aiReady() && aiAllowed(), pdf);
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
    if (!state.open) return sendJson(res, 503, { error: '지금은 상담 신청을 받지 않아요.' });
    const { value: v, error } = parseLead(d, state.partners);
    if (error) return sendJson(res, 400, { error });
    // 화면을 열어 둔 사이 동의 문구가 바뀌었으면 새 문구로 다시 동의받습니다.
    if (d.consentVersion !== CONSENT_VERSION) return sendJson(res, 409, { error: '동의 내용이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.' });
    // 고객이 본 업체 목록과 지금 목록이 다르면 동의를 다시 받습니다.
    const shown = Array.isArray(d.partnerIds) ? d.partnerIds.map(String).join() : '';
    if (shown !== state.partners.map(p => p.id).join()) return sendJson(res, 409, { error: '상담 업체 목록이 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요.' });
    const db = await getPool();
    // 부업 추천 귀속: 본문이 보낸 코드가 먼저, 없으면 링크를 눌렀을 때 생긴 쿠키(30일)를 봅니다.
    // 켜진 파트너가 아니거나 신청자가 파트너 본인이면 귀속하지 않습니다.
    const refCode = clean(d.source?.ref, 30) || refCodeFromCookie(req.headers.cookie) || '';
    let refPartnerId = null; let refParentId = null;
    if (isValidRefCode(refCode)) {
      const { rows } = await db.query(
        `SELECT p.id, p.phone, up.id AS parent_id, up.phone AS parent_phone FROM referral_partners p
           LEFT JOIN referral_partners up ON up.id = p.parent_id AND up.active WHERE p.code=$1 AND p.active`, [refCode]);
      if (rows[0] && !isSelfReferral(v.phone, rows[0].phone)) {
        refPartnerId = rows[0].id;
        // 위 파트너 본인이 아래 파트너 링크로 신청하면 위 파트너 차액은 잡지 않습니다.
        if (rows[0].parent_id && !isSelfReferral(v.phone, rows[0].parent_phone)) refParentId = rows[0].parent_id;
      }
    }
    if (refPartnerId) v.source.ref = refCode;
    const { rows: [saved] } = await db.query(
      `INSERT INTO rentcar_leads (name, phone, customer_type, term, km, timing, contact_channel, contact_time, car, engine, trim, options, price_manwon, price_date, source,
         consent_version, consent_partners, marketing_agreed, ip, user_agent, entry, need, quote_check, monthly_budget, prepay_plan, estimate_seen, ref_partner_id, ai_picks,
         contract_type, finder, ai_talk, ref_parent_id, duplicate)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,
         EXISTS (SELECT 1 FROM rentcar_leads WHERE phone=$2 AND created_at > now() - interval '30 days'))
       RETURNING id`,
      [v.name, v.phone, d.who, d.term, d.km, d.timing, d.contactChannel, v.contactTime, v.car.car, v.car.engine, v.car.trim, JSON.stringify(v.car.extras), v.car.sum, v.car.date,
        JSON.stringify(v.source), CONSENT_VERSION, JSON.stringify(state.partners), v.marketing, ip, clean(req.headers['user-agent'], 300), v.entry, v.need, v.check && JSON.stringify(v.check), d.monthlyBudget, d.prepayPlan, v.seen && JSON.stringify(v.seen), refPartnerId, v.picks && JSON.stringify(v.picks),
        d.contractType, v.finder && JSON.stringify(v.finder), v.talk && JSON.stringify(v.talk), refParentId]);
    // 광고 유입은 따로 저장합니다. 실패해도 신청은 받은 것으로 둡니다.
    try {
      for (const [touch, t] of v.touches) {
        await db.query(
          `INSERT INTO rentcar_lead_touches (lead_id, touch, media, utm_source, utm_medium, utm_campaign, utm_content, utm_term, campaign_id, adgroup_id, ad_id, keyword, click_id, params, referrer, landing, touched_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT DO NOTHING`,
          [saved.id, touch, t.media, t.utm_source, t.utm_medium, t.utm_campaign, t.utm_content, t.utm_term, t.campaign_id, t.adgroup_id, t.ad_id, t.keyword, t.click_id, JSON.stringify(t.params), t.referrer, t.landing, t.touched_at]);
      }
    } catch (e) { console.error('[rentcar] 유입 저장 실패:', e.code || e.message); }
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    // 개인정보가 로그에 남지 않게 오류 이름만 적습니다.
    console.error('[rentcar] 신청 저장 실패:', e.code || e.message);
    return sendJson(res, 500, { error: '접수하지 못했어요. 잠시 후 다시 시도해 주세요.' });
  }
}

/* ── 부업(추천 파트너) ──
   파트너는 자기 코드 링크(?ref=코드)를 공유하고, 그 링크로 들어온 상담이 계약까지 되면
   사람마다 다르게 정한 조건(정액 또는 회사 수수료의 %)으로 수수료를 받습니다.
   파트너 화면에는 고객 이름·전화번호를 절대 내보내지 않습니다. */

const num = v => Number(v ?? 0);
const partnerView = p => ({
  id: Number(p.id), code: p.code, name: p.name, phone: p.phone, active: p.active,
  commissionType: p.commission_type, commissionValue: num(p.commission_value),
  parentId: p.parent_id ? Number(p.parent_id) : null, createdAt: p.created_at, link: `/?ref=${p.code}`,
});

/** 파트너 한 사람이 전용 화면에서 등록할 수 있는 아래 파트너 수 */
const MAX_CHILDREN = 50;

/** 관리자 토큰 확인. 토큰을 설정하지 않았으면 관리자 API 자체를 막습니다. */
function adminGate(req, res) {
  if (!REFERRAL_ADMIN_TOKEN) { sendJson(res, 503, { error: '관리자 토큰(REFERRAL_ADMIN_TOKEN)이 설정되지 않았어요.' }); return false; }
  const given = Buffer.from(String(req.headers['x-admin-token'] || ''));
  const want = Buffer.from(REFERRAL_ADMIN_TOKEN);
  if (given.length !== want.length || !timingSafeEqual(given, want)) { sendJson(res, 401, { error: '관리자 토큰이 맞지 않아요.' }); return false; }
  return true;
}

/** 파트너 본인 조회: 내 링크, 클릭·신청·계약 수, 지급 예정/완료액, 계약 목록(고객 정보 없음) */
async function handlePartner(req, res, url) {
  const token = clean(url.searchParams.get('token'), 100);
  if (!token) return sendJson(res, 400, { error: '토큰이 필요해요.' });
  const db = await getPool();
  if (!db) return sendJson(res, 503, { error: '아직 준비 중이에요.' });
  const { rows } = await db.query('SELECT p.*, up.name AS parent_name FROM referral_partners p LEFT JOIN referral_partners up ON up.id = p.parent_id WHERE p.token=$1', [token]);
  const p = rows[0];
  if (!p) return sendJson(res, 404, { error: '링크를 다시 확인해 주세요.' });
  const [clicks, leads, sums, contracts, month, progress, children] = await Promise.all([
    db.query('SELECT count(*)::int AS n FROM referral_clicks WHERE partner_id=$1', [p.id]),
    db.query('SELECT count(*)::int AS n FROM rentcar_leads WHERE ref_partner_id=$1', [p.id]),
    db.query(
      `SELECT count(*) FILTER (WHERE status <> 'cancelled')::int AS contracts,
              coalesce(sum(payout_amount) FILTER (WHERE status = 'pending'), 0)::bigint AS pending,
              coalesce(sum(payout_amount) FILTER (WHERE status = 'paid'), 0)::bigint AS paid,
              (SELECT coalesce(sum(parent_payout_amount), 0)::bigint FROM referral_contracts WHERE parent_partner_id=$1 AND parent_status = 'pending') AS share_pending,
              (SELECT coalesce(sum(parent_payout_amount), 0)::bigint FROM referral_contracts WHERE parent_partner_id=$1 AND parent_status = 'paid') AS share_paid
         FROM referral_contracts WHERE partner_id=$1`, [p.id]),
    db.query(
      `SELECT c.id, c.payout_amount, c.status, c.contracted_at, c.paid_at, l.car, NULL AS child_name
         FROM referral_contracts c JOIN rentcar_leads l ON l.id = c.lead_id WHERE c.partner_id=$1
       UNION ALL
       SELECT c.id, c.parent_payout_amount, c.parent_status, c.contracted_at, c.parent_paid_at, l.car, k.name
         FROM referral_contracts c JOIN rentcar_leads l ON l.id = c.lead_id JOIN referral_partners k ON k.id = c.partner_id WHERE c.parent_partner_id=$1
        ORDER BY contracted_at DESC LIMIT 100`, [p.id]),
    db.query(
      `SELECT
         (SELECT count(*)::int FROM referral_clicks WHERE partner_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS clicks,
         (SELECT count(*)::int FROM rentcar_leads WHERE ref_partner_id=$1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS leads,
         (SELECT count(*)::int FROM referral_contracts WHERE partner_id=$1 AND status <> 'cancelled' AND contracted_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS contracts,
         (SELECT coalesce(sum(CASE WHEN partner_id=$1 THEN payout_amount ELSE parent_payout_amount END),0)::bigint FROM referral_contracts WHERE (partner_id=$1 OR parent_partner_id=$1) AND status <> 'cancelled' AND contracted_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS amount`, [p.id]),
    db.query(
      `SELECT l.car, l.created_at, (c.id IS NOT NULL AND c.status <> 'cancelled') AS contracted
         FROM rentcar_leads l LEFT JOIN referral_contracts c ON c.lead_id = l.id
        WHERE l.ref_partner_id=$1 ORDER BY l.created_at DESC LIMIT 20`, [p.id]),
    db.query(
      `SELECT k.name, k.code, k.active, k.commission_value,
         (SELECT count(*)::int FROM referral_clicks c WHERE c.partner_id = k.id) AS clicks,
         (SELECT count(*)::int FROM rentcar_leads l WHERE l.ref_partner_id = k.id) AS leads,
         (SELECT count(*)::int FROM referral_contracts c WHERE c.partner_id = k.id AND c.status <> 'cancelled') AS contracts,
         (SELECT coalesce(sum(parent_payout_amount), 0)::bigint FROM referral_contracts c WHERE c.partner_id = k.id AND c.parent_partner_id = $1 AND c.parent_status <> 'cancelled') AS my_amount
         FROM referral_partners k WHERE k.parent_id=$1 ORDER BY k.id`, [p.id]),
  ]);
  const list = contracts.rows;
  return sendJson(res, 200, {
    name: p.name, code: p.code, active: p.active,
    commissionType: p.commission_type, commissionValue: num(p.commission_value),
    link: `/?ref=${p.code}`,
    intro: { gender: p.gender, ageGroup: p.age_group, agree: Boolean(p.intro_agreed_at) },
    companies: (await siteState()).partners.map(c => c.name),
    clicks: clicks.rows[0].n, leads: leads.rows[0].n,
    contractCount: sums.rows[0].contracts,
    pendingAmount: num(sums.rows[0].pending) + num(sums.rows[0].share_pending),
    paidAmount: num(sums.rows[0].paid) + num(sums.rows[0].share_paid),
    parentName: p.parent_name, canAddChildren: canHaveChildren(p),
    children: children.rows.map(k => childView(k, p)),
    month: { clicks: month.rows[0].clicks, leads: month.rows[0].leads, contracts: month.rows[0].contracts, amount: num(month.rows[0].amount) },
    progress: progress.rows.map(l => ({ car: l.car, createdAt: l.created_at, contracted: l.contracted })),
    contracts: list.map(c => ({
      id: Number(c.id), car: c.car, payoutAmount: num(c.payout_amount), status: c.status,
      contractedAt: c.contracted_at, paidAt: c.paid_at, childName: c.child_name,
    })),
  });
}

/** 위 파트너에게 보여 주는 아래 파트너. 전화번호와 전용 링크 토큰은 넣지 않습니다. */
const childView = (k, parent) => ({
  name: k.name, active: k.active, link: `/?ref=${k.code}`,
  value: num(k.commission_value), myValue: valueGap(parent.commission_value, k.commission_value),
  clicks: k.clicks ?? 0, leads: k.leads ?? 0, contracts: k.contracts ?? 0, myAmount: num(k.my_amount),
});

/** 파트너가 전용 화면에서 자기 몫을 나눠 아래 파트너를 등록합니다. 아래 파트너의 전용 링크는 이때 한 번만 보여 줍니다. */
async function handlePartnerChild(req, res) {
  if (rateLimited('partner-child', clientIp(req), 20)) return sendJson(res, 429, { error: '잠시 후 다시 시도해 주세요.' });
  const d = await readJson(req);
  const token = clean(d?.token, 100);
  if (!token) return sendJson(res, 400, { error: '토큰이 필요해요.' });
  if (d.agree !== true) return sendJson(res, 400, { error: '등록할 분의 동의를 받았는지 확인해 주세요.' });
  const db = await getPool();
  if (!db) return sendJson(res, 503, { error: '아직 준비 중이에요.' });
  const me = (await db.query('SELECT * FROM referral_partners WHERE token=$1', [token])).rows[0];
  if (!me) return sendJson(res, 404, { error: '링크를 다시 확인해 주세요.' });
  if (!canHaveChildren(me)) return sendJson(res, 403, { error: '지금은 다른 분을 등록할 수 없어요. 하우투엠에 문의해 주세요.' });
  if (isValidPhone(d.phone) && (await db.query('SELECT 1 FROM referral_partners WHERE phone=$1', [digitsPhone(d.phone)])).rowCount) {
    return sendJson(res, 409, { error: '이 번호로는 등록할 수 없어요. 이미 파트너인 분이라면 하우투엠에 문의해 주세요.' });
  }
  if ((await db.query('SELECT count(*)::int AS n FROM referral_partners WHERE parent_id=$1', [me.id])).rows[0].n >= MAX_CHILDREN) {
    return sendJson(res, 400, { error: `한 분이 ${MAX_CHILDREN}명까지 등록할 수 있어요. 더 필요하면 하우투엠에 문의해 주세요.` });
  }
  const r = await createPartner(db, { name: clean(d.name, 30), phone: d.phone, commissionType: me.commission_type, commissionValue: d.value, parentId: me.id });
  if (r.error) return sendJson(res, r.status, { error: r.error });
  return sendJson(res, 201, { child: { ...childView(r.row, me), partnerLink: `/partner?token=${r.row.token}` } });
}

/** 파트너가 고른 성별·나이대와 소개 인사 동의를 저장합니다. 동의를 거두면 지웁니다. */
async function handlePartnerIntro(req, res) {
  if (rateLimited('partner-intro', clientIp(req), 20)) return sendJson(res, 429, { error: '잠시 후 다시 시도해 주세요.' });
  const d = await readJson(req);
  const token = clean(d?.token, 100);
  if (!token) return sendJson(res, 400, { error: '토큰이 필요해요.' });
  const { value: v, error } = parseIntro(d);
  if (error) return sendJson(res, 400, { error });
  const db = await getPool();
  if (!db) return sendJson(res, 503, { error: '아직 준비 중이에요.' });
  const r = await db.query(
    'UPDATE referral_partners SET gender=$2, age_group=$3, intro_agreed_at=CASE WHEN $4::boolean THEN now() END WHERE token=$1',
    [token, v.gender, v.ageGroup, v.agree]);
  return r.rowCount ? sendJson(res, 200, v) : sendJson(res, 404, { error: '링크를 다시 확인해 주세요.' });
}

async function handleAdminReferral(req, res, pathname) {
  if (!adminGate(req, res)) return;
  const db = await getPool();
  if (!db) return sendJson(res, 503, { error: 'DB가 연결되지 않았어요.' });
  const partnerId = pathname.match(/^\/api\/admin\/referral\/partners\/(\d+)$/)?.[1];
  const contractId = pathname.match(/^\/api\/admin\/referral\/contracts\/(\d+)$/)?.[1];

  if (pathname === '/api/admin/referral/partners' && req.method === 'GET') {
    const { rows } = await db.query(PARTNER_LIST_SQL);
    return sendJson(res, 200, {
      partners: rows.map(p => ({
        ...partnerView(p), token: p.token, clicks: p.clicks, leads: p.leads, contracts: p.contracts,
        pendingAmount: num(p.pending_amount), paidAmount: num(p.paid_amount), parentName: p.parent_name,
      })),
    });
  }

  if (pathname === '/api/admin/referral/partners' && req.method === 'POST') {
    const d = await readJson(req);
    if (!d) return sendJson(res, 400, { error: '잘못된 요청이에요.' });
    const r = await createPartner(db, { ...d, name: clean(d.name, 30), code: clean(d.code, 30) });
    if (r.error) return sendJson(res, r.status, { error: r.error });
    return sendJson(res, 201, { partner: { ...partnerView(r.row), token: r.row.token } });
  }

  if (partnerId && req.method === 'PATCH') {
    const d = await readJson(req);
    if (!d) return sendJson(res, 400, { error: '잘못된 요청이에요.' });
    const r = await updatePartner(db, partnerId, d);
    if (r.error) return sendJson(res, r.status, { error: r.error });
    return sendJson(res, 200, { partner: { ...partnerView(r.row), token: r.row.token } });
  }

  if (pathname === '/api/admin/referral/leads' && req.method === 'GET') {
    const { rows } = await db.query(
      `SELECT l.id, l.created_at, l.name, l.car, p.name AS partner_name, p.code AS partner_code, up.name AS parent_name,
              c.id AS contract_id, c.payout_amount, c.status AS contract_status, c.parent_payout_amount, c.parent_status
         FROM rentcar_leads l
         JOIN referral_partners p ON p.id = l.ref_partner_id
         LEFT JOIN referral_contracts c ON c.lead_id = l.id
         LEFT JOIN referral_partners up ON up.id = coalesce(c.parent_partner_id, l.ref_parent_id)
        ORDER BY l.created_at DESC LIMIT 200`);
    return sendJson(res, 200, {
      leads: rows.map(l => ({
        id: Number(l.id), createdAt: l.created_at, name: l.name, car: l.car,
        partnerName: l.partner_name, partnerCode: l.partner_code,
        contractId: l.contract_id ? Number(l.contract_id) : null,
        payoutAmount: l.payout_amount === null ? null : num(l.payout_amount),
        contractStatus: l.contract_status,
        parentName: l.parent_name, parentPayoutAmount: l.parent_payout_amount === null ? null : num(l.parent_payout_amount), parentStatus: l.parent_status,
      })),
    });
  }

  if (pathname === '/api/admin/referral/contracts' && req.method === 'POST') {
    const d = await readJson(req);
    if (!d) return sendJson(res, 400, { error: '잘못된 요청이에요.' });
    const leadId = Number(d.leadId);
    if (!Number.isInteger(leadId) || leadId <= 0) return sendJson(res, 400, { error: '신청 번호를 확인해 주세요.' });
    const r = await confirmContract(db, { leadId, companyCommission: d.companyCommission, memo: clean(d.memo, 200) });
    if (r.error) return sendJson(res, r.status, { error: r.error });
    const c = r.row;
    return sendJson(res, 201, {
      contract: {
        id: Number(c.id), leadId: Number(c.lead_id), partnerId: Number(c.partner_id),
        companyCommission: num(c.company_commission), payoutAmount: num(c.payout_amount),
        commissionType: c.commission_type, commissionValue: num(c.commission_value),
        parentPayoutAmount: c.parent_payout_amount === null ? null : num(c.parent_payout_amount),
        status: c.status, contractedAt: c.contracted_at,
      },
    });
  }

  if (contractId && req.method === 'PATCH') {
    const d = await readJson(req);
    const r = await setContractStatus(db, contractId, d?.status, d?.target);
    if (r.error) return sendJson(res, r.status, { error: r.error });
    const c = r.row;
    return sendJson(res, 200, { contract: { id: Number(c.id), status: c.status, payoutAmount: num(c.payout_amount), paidAt: c.paid_at } });
  }

  return sendJson(res, 404, { error: '없는 주소예요.' });
}

/**
 * 추천 링크(?ref=코드)로 들어오면 클릭을 세고 30일 쿠키를 심습니다.
 * 정적 파일 응답에 붙일 Set-Cookie 값을 돌려줍니다. 유효하지 않은 코드는 무시합니다.
 */
async function referralClickCookie(url) {
  const code = clean(url.searchParams.get('ref'), 30);
  if (!isValidRefCode(code)) return null;
  try {
    const db = await getPool();
    if (!db) return null;
    const { rows } = await db.query('SELECT id FROM referral_partners WHERE code=$1 AND active', [code]);
    if (!rows[0]) return null;
    // 클릭 집계만 남깁니다. IP 등 개인정보는 저장하지 않습니다.
    await db.query('INSERT INTO referral_clicks (partner_id) VALUES ($1)', [rows[0].id]);
    return refCookieHeader(code);
  } catch (e) {
    console.error('[rentcar] 추천 클릭 기록 실패:', e.code || e.message);
    return null;
  }
}

/** 보관 기간이 지난 신청에서 개인정보를 지웁니다. 건수·차종 통계는 남깁니다. */
async function eraseExpired() {
  try {
    const db = await getPool();
    if (!db) return;
    const r = await db.query(
      `UPDATE rentcar_leads SET name='', phone='', ip=NULL, user_agent=NULL, memo=NULL, need=NULL, quote_check=NULL, ai_talk=NULL, source=source - 'gclid' - 'fbclid' - 'ttclid', erased_at=now()
        WHERE erased_at IS NULL AND created_at < now() - ${RETENTION_SQL}`);
    // 광고 클릭 ID도 지웁니다. 매체·캠페인은 개인을 알아볼 수 없는 통계로 남깁니다.
    await db.query(`UPDATE rentcar_lead_touches t SET click_id=NULL FROM rentcar_leads l WHERE l.id=t.lead_id AND l.erased_at IS NOT NULL AND t.click_id IS NOT NULL`);
    // 업체가 적은 상담 메모에도 개인정보가 있을 수 있어 같이 지웁니다. 상담 상태는 통계로 남깁니다.
    await db.query('UPDATE rentcar_consults c SET memo=NULL FROM rentcar_leads l WHERE l.id=c.lead_id AND l.erased_at IS NOT NULL AND c.memo IS NOT NULL');
    if (r.rowCount) console.log(`[rentcar] 보관 기간이 지난 신청 ${r.rowCount}건의 개인정보를 지웠습니다.`);
  } catch (e) { console.error('[rentcar] 개인정보 정리 실패:', e.code || e.message); }
}

// 차량 이미지는 GitHub 스냅샷 푸시가 텍스트 파일만 지원해 base64 텍스트(.webp.b64)로 저장합니다.
// /cars/<이름>.webp 요청이 오면 디코딩해 image/webp로 보냅니다. 디코딩 결과는 메모리에 캐시합니다.
const carImageCache = new Map();
async function serveCarImage(req, res, pathname) {
  const name = pathname.slice('/cars/'.length);
  if (!/^[a-z0-9][a-z0-9_-]*\.webp$/.test(name)) { res.writeHead(404, HEADERS); return res.end('Not found'); }
  let buf = carImageCache.get(name);
  if (!buf) {
    try {
      const b64 = await readFile(path.join(PUBLIC_DIR, 'cars', `${name}.b64`), 'utf8');
      buf = Buffer.from(b64.replace(/\s/g, ''), 'base64');
    } catch { res.writeHead(404, HEADERS); return res.end('Not found'); }
    if (carImageCache.size >= 200) carImageCache.clear();
    carImageCache.set(name, buf);
  }
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=604800', ...(LEADS_OPEN ? {} : { 'X-Robots-Tag': 'noindex' }) });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

/** 결과 공유 그림(/share/<주소>.jpg). 그리지 못하면 첫 화면 미리보기 그림으로 보냅니다. */
const cardCache = new Map();
async function serveCard(req, res, code) {
  const result = decodeResult(code);
  if (!result) { res.writeHead(404, HEADERS); return res.end('Not found'); }
  let buf = cardCache.get(code);
  if (!buf) {
    try {
      if (rateLimited('card', clientIp(req), 60)) throw new Error('too_many');
      const { drawCard } = await import('./card.mjs'); buf = await drawCard(result);
    } catch (e) { console.error('[rentcar] 공유 그림 실패:', e.message); res.writeHead(302, { ...HEADERS, Location: `/og/home.jpg?v=${OG_VERSION}`, 'Cache-Control': 'no-store' }); return res.end(); }
    if (cardCache.size >= 200) cardCache.delete(cardCache.keys().next().value);
    cardCache.set(code, buf);
  }
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

async function serveStatic(req, res, pathname, setCookie = null, shareCode = null) {
  const cookie = setCookie ? { 'Set-Cookie': setCookie } : {};
  if (pathname.startsWith('/cars/') && pathname.endsWith('.webp')) return serveCarImage(req, res, pathname);
  if (pathname === '/apple-touch-icon.png') {
    // 홈 화면 아이콘(iOS). 이미지도 텍스트로 보관해 base64(.png.b64)로 저장합니다.
    try {
      const b64 = await readFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png.b64'), 'utf8');
      const buf = Buffer.from(b64.replace(/\s/g, ''), 'base64');
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    } catch { res.writeHead(404, HEADERS); return res.end('Not found'); }
  }
  if (pathname === '/og.png') {
    try {
      const b64 = await readFile(path.join(PUBLIC_DIR, 'og.png.b64'), 'utf8');
      const buf = Buffer.from(b64.replace(/\s/g, ''), 'base64');
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    } catch { res.writeHead(404, HEADERS); return res.end('Not found'); }
  }
  if (pathname === '/robots.txt') {
    // 정식으로 열기 전에는 검색에 나오지 않게 합니다.
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end(LEADS_OPEN ? `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
  }
  if (pathname === '/sitemap.xml') {
    const urls = SITEMAP_PATHS.map((p) => `<url><loc>${SITE_URL}${p}</loc></url>`).join('');
    res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/xml; charset=utf-8' });
    return res.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
  }
  const file = path.normalize(path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : path.extname(pathname) ? pathname : `${pathname}.html`));
  const type = MIME[path.extname(file)];
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !type) { res.writeHead(404, HEADERS); return res.end('Not found'); }
  let buf;
  try { buf = await readFile(file); } catch { res.writeHead(404, HEADERS); return res.end('Not found'); }
  if (type.startsWith('text/html')) {
    let html = buf.toString('utf8');
    for (const [tag, name] of [...html.matchAll(/\{\{>([a-z]+)\}\}/g)]) html = html.replace(tag, await readFile(path.join(dir, 'partials', `${name}.html`), 'utf8'));
    const page = path.basename(file, '.html');
    const ogPage = Object.hasOwn(OG, page) ? page : 'index';
    const [ogImage, ogTitle, ogDesc] = OG[ogPage];
    const shared = page === 'index' && shareCode ? decodeResult(shareCode) : null;
    if (shared) {
      const t = resultText(shared);
      html = html.replaceAll('{{OG_TITLE}}', t.title).replaceAll('{{OG_DESC}}', t.desc).replaceAll('{{OG_IMAGE}}', `${SITE_URL}/share/${shareCode}.jpg`).replaceAll('{{OG_URL}}', `${SITE_URL}/?r=${shareCode}`);
    }
    html = html.replaceAll('{{OG_TITLE}}', ogTitle).replaceAll('{{OG_DESC}}', ogDesc)
      .replaceAll('{{OG_IMAGE}}', `${SITE_URL}/og/${ogImage}.jpg?v=${OG_VERSION}`).replaceAll('{{OG_URL}}', `${SITE_URL}/${ogPage === 'index' ? '' : ogPage}`);
    html = html.replaceAll('{{CANONICAL}}', `${SITE_URL}/${page === 'index' ? '' : page}`);
    buf = Buffer.from(html.replaceAll('{{SITE}}', SITE_NAME.replace(/[<>&"]/g, '')));
  }
  res.writeHead(200, { ...HEADERS, ...cookie, 'Content-Type': type, 'Cache-Control': pathname.startsWith('/cars/') ? 'public, max-age=604800' : 'no-cache', ...(LEADS_OPEN ? {} : { 'X-Robots-Tag': 'noindex' }) });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const { pathname } = url;
    if (pathname === '/health') return sendJson(res, 200, { ok: true });
    if (pathname === '/api/lead') return req.method === 'POST' ? await handleLead(req, res) : sendJson(res, 405, {});
    if (pathname === '/api/recommend' || pathname === '/api/check') return req.method === 'POST' ? await handleAi(req, res, pathname.slice(5)) : sendJson(res, 405, {});
    if (pathname === '/api/partner') return req.method === 'GET' ? await handlePartner(req, res, url) : req.method === 'POST' ? await handlePartnerIntro(req, res) : sendJson(res, 405, {});
    if (pathname === '/api/partner/children') return req.method === 'POST' ? await handlePartnerChild(req, res) : sendJson(res, 405, {});
    if (pathname.startsWith('/api/admin/referral/')) return await handleAdminReferral(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, {});
    if (pathname === '/api/site') return sendJson(res, 200, { ...await siteState(), ai: aiReady(), openchat: OPENCHAT_URL });
    if (pathname.startsWith('/share/') && pathname.endsWith('.jpg')) return await serveCard(req, res, pathname.slice(7, -4));
    // 추천 링크로 들어온 첫 화면에서만 클릭을 세고 쿠키를 심습니다.
    const setCookie = req.method === 'GET' && url.searchParams.has('ref') ? await referralClickCookie(url) : null;
    return await serveStatic(req, res, decodeURIComponent(pathname), setCookie, url.searchParams.get('r'));
  } catch (e) {
    console.error('[rentcar]', e.code || e.message);
    if (!res.headersSent) sendJson(res, 500, { error: '문제가 생겼어요. 잠시 후 다시 시도해 주세요.' });
  }
}).listen(PORT, () => console.log(`${SITE_NAME} on :${PORT} (신청 ${LEADS_OPEN ? '받음' : '받지 않음'}, AI ${aiReady() ? '켜짐' : '꺼짐'})`));

void eraseExpired();
setInterval(eraseExpired, 6 * 3_600_000).unref();
