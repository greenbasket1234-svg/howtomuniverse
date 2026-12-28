/**
 * metaLeadSheets.mjs – 메타 잠재고객(리드)을 광고주 구글 시트에 누적해서 쌓는 데 쓰는 순수 함수 모음
 *
 * - 광고주(양식)마다 시트 주소, 탭 이름, 보낼 열을 정해 두면 새 리드만 시트 맨 아래에 붙입니다.
 * - 이미 보낸 리드는 리드 ID로 기억해(meta_lead_sheet_sent) 다시 보내지 않습니다.
 * - 리드는 개인정보라 이 파일의 함수는 값을 로그에 남기지 않습니다. 기록에는 건수만 남깁니다.
 * - 시트에는 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)으로 씁니다. 광고주 시트를 그 계정 이메일에 편집자로 공유해야 합니다.
 */
import crypto from 'node:crypto';
import { formatKst, kstToday, PLATFORM_LABEL } from './metaLeads.mjs';

/** 처리 기록(activity_logs.action) */
export const META_LEADS_SHEET_SYNC_ACTION = 'meta_leads_sheet_sync';

/** 자동으로 보내는 시각(한국 시간, 매시 몇 분) */
export const SHEET_SYNC_MINUTES = [10, 40];

/** 시트 탭 기본 이름 */
export const DEFAULT_SHEET_NAME = '메타 잠재고객';

/** 한 번에 고를 수 있는 열 최대 개수 */
export const MAX_SHEET_COLUMNS = 40;

/** 양식 질문 말고 고를 수 있는 기본 열 */
export const SHEET_STANDARD_COLUMNS = [
  { key: 'created', label: '접수 시각' },
  { key: 'campaign', label: '캠페인' },
  { key: 'adset', label: '광고 세트' },
  { key: 'ad', label: '광고' },
  { key: 'organic', label: '유입' },
  { key: 'platform', label: '플랫폼' },
  { key: 'lead_id', label: '리드 ID' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** 시트 주소나 ID에서 스프레드시트 ID만 꺼냅니다. 맞지 않으면 null. */
export function parseSpreadsheetId(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : null;
}

/** 탭 이름 정리(비어 있으면 기본 이름, 시트가 허용하지 않는 글자는 뺍니다). */
export function normalizeSheetName(name) {
  const s = String(name ?? '').replace(/[[\]*?:/\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
  return s || DEFAULT_SHEET_NAME;
}

/** 'YYYY-MM-DD' 형식인지 */
export function isKstDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00+09:00`));
}

/**
 * 이 양식에서 고를 수 있는 열. 접수 시각, 양식 질문들, 그 밖의 기본 열 순서.
 * @param {{ key: string, label: string }[]} questions
 */
export function sheetColumnOptions(questions) {
  const q = (Array.isArray(questions) ? questions : [])
    .filter(x => x?.key)
    .map(x => ({ key: `q:${x.key}`, label: String(x.label || x.key) }));
  return [SHEET_STANDARD_COLUMNS[0], ...q, ...SHEET_STANDARD_COLUMNS.slice(1)];
}

/**
 * 고른 열을 정리합니다. 이 양식에 없는 열은 빼고, 순서는 고른 순서대로, 중복은 한 번만.
 * @returns {string[]}
 */
export function normalizeSheetColumns(keys, questions) {
  const allowed = new Set(sheetColumnOptions(questions).map(c => c.key));
  const out = [];
  for (const k of Array.isArray(keys) ? keys : []) {
    const key = String(k ?? '');
    if (allowed.has(key) && !out.includes(key)) out.push(key);
    if (out.length >= MAX_SHEET_COLUMNS) break;
  }
  return out;
}

/** 시트 맨 윗줄(제목 줄) */
export function sheetHeader(columns, questions) {
  const labels = new Map(sheetColumnOptions(questions).map(c => [c.key, c.label]));
  return (columns || []).map(k => labels.get(k) || (k.startsWith('q:') ? k.slice(2) : k));
}

/** 리드 1건(normalizeLead 결과)을 시트 한 줄로. 모두 글자로 넣습니다. */
export function leadSheetRow(lead, columns, questions = []) {
  return (columns || []).map(k => {
    if (k.startsWith('q:')) {
      const v = String(lead?.answers?.[k.slice(2)] ?? '');
      // 전화번호는 82를 빼고 010 형태로 넣어요(사용자 요청). 글자 그대로(RAW) 쓰므로 앞의 0도 남아요.
      return isPhoneField(k, questions) ? formatPhoneAs(v, 'local') : v;
    }
    switch (k) {
      case 'created': return formatKst(lead?.createdTime);
      case 'campaign': return String(lead?.campaignName ?? '');
      case 'adset': return String(lead?.adsetName ?? '');
      case 'ad': return String(lead?.adName ?? '');
      case 'organic': return lead?.isOrganic ? '자연 유입' : '광고';
      case 'platform': return PLATFORM_LABEL[lead?.platform] || String(lead?.platform ?? '');
      case 'lead_id': return String(lead?.id ?? '');
      default: return '';
    }
  });
}

/** 시트 범위 표기('탭 이름'!A1). 탭 이름 안의 작은따옴표는 두 번 씁니다. */
export function a1Range(sheetName, cells = 'A1') {
  return `'${String(sheetName).replace(/'/g, "''")}'!${cells}`;
}

/**
 * 이번에 Meta에서 읽을 기간. 처음이면 시작일부터, 다음부터는 마지막으로 보낸 날의 3일 전부터 오늘까지
 * (늦게 잡히는 리드를 놓치지 않게 조금 겹쳐 읽고, 이미 보낸 리드는 리드 ID로 거릅니다).
 * @returns {{ from: string, to: string }}
 */
export function syncWindow(startDate, lastRunAt, now = Date.now()) {
  const today = kstToday(now);
  let from = isKstDate(startDate) ? startDate : today;
  const lastMs = lastRunAt ? Date.parse(lastRunAt) : NaN;
  if (Number.isFinite(lastMs)) {
    const overlap = kstToday(lastMs - 3 * DAY_MS);
    if (overlap > from) from = overlap;
  }
  if (from > today) from = today;
  return { from, to: today };
}

/** 아직 보내지 않은 리드만, 오래된 것부터(시트 아래로 쌓이게). */
export function newLeadsInOrder(leads, sentIds) {
  const sent = sentIds instanceof Set ? sentIds : new Set(sentIds || []);
  return (Array.isArray(leads) ? leads : [])
    .filter(l => l?.id && !sent.has(String(l.id)))
    .sort((a, b) => String(a.createdTime).localeCompare(String(b.createdTime)));
}

/**
 * 환경변수에서 구글 서비스 계정을 읽습니다.
 * GOOGLE_SERVICE_ACCOUNT_JSON(키 파일 내용 그대로) 또는 GOOGLE_SHEETS_CLIENT_EMAIL + GOOGLE_SHEETS_PRIVATE_KEY.
 * @returns {{ clientEmail: string, privateKey: string, clientId: string } | null}
 */
export function serviceAccountFromEnv(env) {
  let clientEmail = '';
  let privateKey = '';
  let clientId = '';
  const raw = String(env?.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    try {
      const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
      clientEmail = String(j?.client_email || '');
      privateKey = String(j?.private_key || '');
      clientId = String(j?.client_id || ''); // 도메인 전체 위임(회사 메일)에 등록하는 숫자 ID
    } catch { /* 형식이 틀리면 아래에서 null */ }
  } else {
    clientEmail = String(env?.GOOGLE_SHEETS_CLIENT_EMAIL || '');
    privateKey = String(env?.GOOGLE_SHEETS_PRIVATE_KEY || '');
  }
  privateKey = privateKey.replace(/\\n/g, '\n');
  if (!clientEmail.includes('@') || !privateKey.includes('PRIVATE KEY')) return null;
  return { clientEmail, privateKey, clientId };
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** 구글 OAuth 토큰 교환에 쓰는 서명된 JWT(서비스 계정). 권한 범위는 기본이 시트, GA4는 읽기 전용 범위를 넘깁니다. */
export function serviceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000), scope = 'https://www.googleapis.com/auth/spreadsheets', subject = '') {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.clientEmail,
    scope,
    ...(subject ? { sub: subject } : {}), // 도메인 전체 위임: 이 회사 계정으로 읽습니다
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(sa.privateKey))}`;
}

/** 구글 시트 API 오류를 사용자가 할 일로 바꿔 말합니다. */
export function sheetErrorMessage(status, message, clientEmail) {
  if (status === 403 || status === 404) {
    return `시트를 열 수 없어요. 시트를 ${clientEmail || '서비스 계정 이메일'}에 편집자로 공유했는지, 주소가 맞는지 확인해 주세요.`;
  }
  if (status === 429) return '구글 시트 요청이 잠시 많아요. 다음 차례에 다시 보내요.';
  return `구글 시트 오류(${status || '연결 실패'}): ${String(message || '').slice(0, 200)}`;
}

/** 구글 시트가 잠깐 응답하지 못할 때(429·5xx·연결 끊김) 같은 요청을 다시 보내기 전 기다리는 시간 */
export const SHEET_RETRY_DELAYS_MS = [2000, 5000, 10000];

/** 잠깐 뒤 다시 보내면 될 오류인지(요청이 많음, 구글 쪽 일시 오류, 연결 실패) */
export function isRetryableSheetStatus(status) {
  const n = Number(status);
  if (!status || !Number.isFinite(n)) return true;
  return n === 429 || (n >= 500 && n <= 599);
}

/**
 * 같은 요청을 두 번 보내도 결과가 같은 호출인지. 읽기(GET), 정해진 칸에 쓰기(values PUT),
 * 여러 정해진 칸에 쓰기(values:batchUpdate)는 다시 보내도 같은 칸을 같은 값으로 덮어쓸 뿐이라 줄이 겹치지 않아요.
 * 탭 만들기·줄 늘리기(:batchUpdate)는 두 번 하면 결과가 달라지니 다시 보내지 않습니다.
 */
export function isRepeatableSheetCall(method, pathAndQuery) {
  const m = String(method || '').toUpperCase();
  if (m === 'GET' || m === 'PUT') return true;
  if (m === 'POST') return /\/values:batchUpdate(\?|$)/.test(String(pathAndQuery || ''));
  return false;
}

// ============================================================
// 이미 쓰는 시트에 맞춰 넣기(제목 줄 짝짓기)
// ------------------------------------------------------------
// 시트 첫 줄(제목 줄)을 읽어 각 열에 넣을 리드 항목을 이름으로 짝지어 주고(마케터가 바꿀 수 있음),
// 짝지은 열에만 값을 넣습니다. 짝이 없는 열(상담 결과처럼 사람이 쓰는 열)은 건드리지 않습니다.
// 날짜·플랫폼·전화번호는 시트에 이미 있는 값 모양을 보고 같은 모양으로 넣습니다.
// ============================================================

/** 시트 모양 선택지 */
export const CREATED_FORMATS = ['h', 'hh', 'date'];
export const PLATFORM_FORMATS = ['code', 'ko'];
export const PHONE_FORMATS = ['digits', 'plus', 'local', 'local-dash'];
export const DEFAULT_MATCH_FORMATS = { created: 'hh', platform: 'ko', phone: 'local' };

const norm = (s) => String(s ?? '').toLowerCase().replace(/[\s?？!.,:;()[\]{}'"`·\-_/]+/g, '');

/** 기본 열마다 시트 제목으로 흔히 쓰는 말 */
const FIELD_HINTS = {
  created: ['날짜', '일시', '접수', '접수시각', '접수일', '등록일', '신청일', '시간', 'date', 'time', 'created'],
  platform: ['플랫폼', '매체', '채널', 'platform'],
  campaign: ['캠페인', 'campaign'],
  adset: ['광고세트', 'adset'],
  ad: ['광고명', '소재', '광고', 'adname'],
  organic: ['유입', '유입경로'],
  lead_id: ['리드id', 'leadid', '리드번호'],
};
/** 양식 질문 종류(또는 key)별로 흔히 쓰는 제목 */
const QUESTION_HINTS = [
  { test: (q) => q.type === 'FULL_NAME' || /name/.test(q.key) && !/company|job/.test(q.key), words: ['이름', '성함', '성명', '고객명', 'name', 'fullname'] },
  { test: (q) => q.type === 'PHONE' || /phone/.test(q.key), words: ['전화번호', '전화', '연락처', '휴대폰', '핸드폰', '휴대전화', 'phone', 'phonenumber', 'mobile'] },
  { test: (q) => q.type === 'CITY' || q.key === 'city', words: ['도시', '지역', '거주지', '거주지역', '시', 'city', 'region'] },
  { test: (q) => q.type === 'EMAIL' || /email/.test(q.key), words: ['이메일', '메일', 'email'] },
];

/** 전화번호 질문인지 */
export function isPhoneField(key, questions) {
  if (!String(key).startsWith('q:')) return false;
  const k = key.slice(2);
  const q = (questions || []).find(x => x.key === k);
  return q?.type === 'PHONE' || /phone/.test(k);
}

/**
 * 시트 제목 줄의 각 열에 어울리는 리드 항목을 고릅니다(없으면 null). 한 항목은 한 열에만.
 * @param {string[]} header
 * @param {{ key: string, label: string, type?: string }[]} questions
 * @returns {(string | null)[]}
 */
export function suggestSheetMapping(header, questions) {
  const options = sheetColumnOptions(questions);
  const qs = (questions || []).filter(q => q?.key);
  const used = new Set();
  const score = (h, key) => {
    const nh = norm(h);
    if (!nh) return 0;
    if (key.startsWith('q:')) {
      const q = qs.find(x => x.key === key.slice(2));
      if (!q) return 0;
      const nl = norm(q.label || q.key);
      if (nl && nl === nh) return 100;
      if (nl && nh.length >= 2 && (nl.includes(nh) || nh.includes(nl))) return 80;
      for (const hint of QUESTION_HINTS) {
        if (hint.test({ key: q.key, type: q.type || '' }) && hint.words.some(w => norm(w) === nh)) return 90;
        if (hint.test({ key: q.key, type: q.type || '' }) && hint.words.some(w => norm(w).length >= 2 && nh.includes(norm(w)))) return 60;
      }
      return 0;
    }
    const words = (FIELD_HINTS[key] || []).map(norm);
    if (words.includes(nh)) return 90;
    if (words.some(w => w.length >= 2 && nh.includes(w))) return 50;
    return 0;
  };
  const pairs = [];
  (header || []).forEach((h, i) => options.forEach(o => { const s = score(h, o.key); if (s) pairs.push({ i, key: o.key, s }); }));
  pairs.sort((a, b) => b.s - a.s || a.i - b.i);
  const out = (header || []).map(() => null);
  for (const p of pairs) {
    if (out[p.i] || used.has(p.key)) continue;
    out[p.i] = p.key; used.add(p.key);
  }
  return out;
}

/** 시트 값 모양 알아보기: 마지막으로 채워진 줄의 값으로 날짜·플랫폼·전화번호 모양을 고릅니다. */
export function detectMatchFormats(rows, mapping, questions) {
  const formats = { ...DEFAULT_MATCH_FORMATS };
  const body = (rows || []).slice(1).filter(r => Array.isArray(r) && r.some(v => String(v ?? '').trim()));
  const sampleFor = (idx) => {
    for (let r = body.length - 1; r >= 0 && r >= body.length - 20; r -= 1) {
      const v = String(body[r]?.[idx] ?? '').trim();
      if (v) return v;
    }
    return '';
  };
  (mapping || []).forEach((key, idx) => {
    if (!key) return;
    const v = sampleFor(idx);
    if (!v) return;
    if (key === 'created') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) formats.created = 'date';
      else if (/^\d{4}-\d{2}-\d{2} \d:\d{2}/.test(v)) formats.created = 'h';
      else formats.created = 'hh';
    } else if (key === 'platform') {
      formats.platform = /^(fb|ig|an|ms|wa)$/i.test(v) ? 'code' : 'ko';
    } else if (isPhoneField(key, questions)) {
      // 전화번호는 82를 빼고 010 형태가 기본이에요(사용자 요청). 시트가 010-0000-0000처럼 하이픈을 쓰면 하이픈만 따라가요.
      formats.phone = /^0\d{1,2}-/.test(v) ? 'local-dash' : 'local';
    }
  });
  return formats;
}

/** 모양 선택지만 남깁니다. */
export function normalizeMatchFormats(f) {
  return {
    created: CREATED_FORMATS.includes(f?.created) ? f.created : DEFAULT_MATCH_FORMATS.created,
    platform: PLATFORM_FORMATS.includes(f?.platform) ? f.platform : DEFAULT_MATCH_FORMATS.platform,
    phone: PHONE_FORMATS.includes(f?.phone) ? f.phone : DEFAULT_MATCH_FORMATS.phone,
  };
}

/**
 * 짝짓기 정리: 열 개수는 제목 줄과 같게, 이 양식에 없는 항목은 비우고, 한 항목은 한 열에만.
 * @returns {(string | null)[]}
 */
export function normalizeSheetMapping(mapping, header, questions) {
  const allowed = new Set(sheetColumnOptions(questions).map(c => c.key));
  const used = new Set();
  return (header || []).map((_, i) => {
    const key = Array.isArray(mapping) ? mapping[i] : null;
    if (typeof key !== 'string' || !allowed.has(key) || used.has(key)) return null;
    used.add(key);
    return key;
  });
}

/** 접수 시각을 시트 모양으로(한국 시간). h: 2026-12-10 0:01:46, hh: 2026-12-10 00:01:46, date: 2026-12-10 */
export function formatCreatedAs(iso, fmt) {
  const full = formatKst(iso);
  if (!full) return '';
  if (fmt === 'date') return full.slice(0, 10);
  if (fmt === 'h') return `${full.slice(0, 10)} ${String(Number(full.slice(11, 13)))}${full.slice(13)}`;
  return full;
}

/** 전화번호를 시트 모양으로. 한국 번호가 아니면 받은 그대로. */
export function formatPhoneAs(raw, fmt) {
  const s = String(raw ?? '').trim();
  const d = s.replace(/\D/g, '');
  let national = '';
  if (d.startsWith('82') && (s.startsWith('+') || d.length >= 11)) national = `0${d.slice(2).replace(/^0/, '')}`;
  else if (d.startsWith('0')) national = d;
  if (!national || national.length < 9 || national.length > 11) return s;
  if (fmt === 'plus') return `+82${national.slice(1)}`;
  if (fmt === 'digits') return `82${national.slice(1)}`;
  if (fmt === 'local') return national;
  if (national.startsWith('02')) return national.replace(/^(02)(\d{3,4})(\d{4})$/, '$1-$2-$3');
  return national.replace(/^(0\d{2})(\d{3,4})(\d{4})$/, '$1-$2-$3');
}

/** 시트가 값을 해석해 넣는(USER_ENTERED) 모드에서 수식·숫자로 바뀌면 안 되는 값은 앞에 '를 붙여 글자로 둡니다. */
function asText(v) {
  const s = String(v ?? '');
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

/**
 * 리드 1건을 시트 제목 줄 순서대로. 짝이 없는 열은 null(시트에서 건드리지 않음), 끝쪽 null은 뺍니다.
 * @returns {(string | null)[]}
 */
export function matchedSheetRow(lead, mapping, formats, questions) {
  const f = normalizeMatchFormats(formats);
  const row = (mapping || []).map(key => {
    if (!key) return null;
    if (key === 'created') return formatCreatedAs(lead?.createdTime, f.created);
    if (key === 'platform') return f.platform === 'code' ? asText(String(lead?.platform ?? '')) : asText(PLATFORM_LABEL[lead?.platform] || String(lead?.platform ?? ''));
    if (key === 'lead_id') return `'${String(lead?.id ?? '')}`;
    if (isPhoneField(key, questions)) {
      const p = formatPhoneAs(lead?.answers?.[key.slice(2)], f.phone);
      // 0으로 시작하는 번호는 숫자로 바뀌면 0이 사라지니 글자로 둡니다.
      return /^0/.test(p) || p.startsWith('+') ? `'${p}` : p;
    }
    return asText(leadSheetRow(lead, [key])[0]);
  });
  while (row.length && row[row.length - 1] === null) row.pop();
  return row;
}

/** 접수 시각 칸 비교용('2026-12-10 0:01:46'과 '2026-12-10 00:01:46'을 같게) */
export function createdKey(value) {
  const m = String(value ?? '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return '';
  const p = (x) => String(Number(x)).padStart(2, '0');
  return `${m[1]}-${p(m[2])}-${p(m[3])} ${p(m[4])}:${m[5]}:${m[6] ?? '00'}`;
}

/** 시트에 쓸 다음 줄 번호(1부터). 어느 열이든 값이 있는 마지막 줄 다음. */
export function nextEmptyRow(rows) {
  let last = 0;
  (rows || []).forEach((r, i) => { if (Array.isArray(r) && r.some(v => String(v ?? '').trim())) last = i + 1; });
  return Math.max(last + 1, 2);
}

/** 시트 날짜 숫자(일련번호, 시트 시간대 기준) → createdKey 모양 */
export function serialToCreatedKey(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 20000 || n > 80000) return '';
  const ms = Math.round((n - 25569) * 86400000 / 1000) * 1000;
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

/** 시트 칸 값(글자 또는 날짜 일련번호) → createdKey */
export function cellCreatedKey(v) {
  return typeof v === 'number' ? serialToCreatedKey(v) : createdKey(v);
}

/** 제목 줄 끝쪽 빈 칸 정리 */
export function trimHeader(row) {
  const h = (row || []).map(v => String(v ?? '').trim());
  while (h.length && !h[h.length - 1]) h.pop();
  return h;
}
