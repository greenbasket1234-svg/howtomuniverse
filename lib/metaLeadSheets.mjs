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
export function leadSheetRow(lead, columns) {
  return (columns || []).map(k => {
    if (k.startsWith('q:')) return String(lead?.answers?.[k.slice(2)] ?? '');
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
 * @returns {{ clientEmail: string, privateKey: string } | null}
 */
export function serviceAccountFromEnv(env) {
  let clientEmail = '';
  let privateKey = '';
  const raw = String(env?.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    try {
      const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
      clientEmail = String(j?.client_email || '');
      privateKey = String(j?.private_key || '');
    } catch { /* 형식이 틀리면 아래에서 null */ }
  } else {
    clientEmail = String(env?.GOOGLE_SHEETS_CLIENT_EMAIL || '');
    privateKey = String(env?.GOOGLE_SHEETS_PRIVATE_KEY || '');
  }
  privateKey = privateKey.replace(/\\n/g, '\n');
  if (!clientEmail.includes('@') || !privateKey.includes('PRIVATE KEY')) return null;
  return { clientEmail, privateKey };
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** 구글 OAuth 토큰 교환에 쓰는 서명된 JWT(서비스 계정, 시트 권한만). */
export function serviceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: sa.clientEmail,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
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
