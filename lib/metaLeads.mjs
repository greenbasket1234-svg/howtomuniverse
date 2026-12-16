/**
 * metaLeads.mjs – 메타 잠재고객(리드) 양식 응답 조회·내려받기용 순수 함수 모음
 *
 * 리드는 개인정보입니다. 이 파일의 함수는 값을 로그에 남기지 않고, 서버(server.mjs)도
 * 리드 내용은 console이나 activity_logs에 쓰지 않습니다(내려받기 기록에는 건수·양식만 남깁니다).
 */

/** 리드 조회에 필요한 Meta 권한(공식 문서 'Retrieving Leads' 기준) */
export const META_LEAD_PERMISSIONS = ['leads_retrieval', 'ads_management', 'pages_show_list', 'pages_read_engagement', 'pages_manage_ads'];

/** 한 번에 가져오는 리드 최대 건수(이보다 많으면 기간을 나눠 받도록 안내합니다). */
export const MAX_LEADS_PER_REQUEST = 10000;

/** 광고주 계정(포털)에게 이 메뉴를 열어줄 때 계약·구독 메뉴 key */
export const META_LEADS_MENU_KEY = 'meta-leads';

/** 내려받기 기록(activity_logs.action) */
export const META_LEADS_DOWNLOAD_ACTION = 'meta_leads_download';

/**
 * /me/permissions 응답에서 리드 조회에 필요한 권한 중 빠진 것을 돌려줍니다.
 * @param {{ data?: { permission?: string, status?: string }[] } | null | undefined} res
 */
export function missingLeadPermissions(res) {
  const granted = new Set((Array.isArray(res?.data) ? res.data : [])
    .filter(p => p && p.status === 'granted' && typeof p.permission === 'string')
    .map(p => p.permission));
  return META_LEAD_PERMISSIONS.filter(p => !granted.has(p));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD'(한국 시간) → 그날 0시의 Unix 초 */
export function kstDateToUnix(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00+09:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** 지금 기준 한국 날짜 'YYYY-MM-DD' */
export function kstToday(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 조회 기간을 정리합니다. 기본은 최근 30일(오늘 포함), to는 그날 끝까지 포함합니다.
 * @returns {{ from: string, to: string, fromTs: number, toTs: number } | { error: string }}
 */
export function normalizeLeadRange(from, to, now = Date.now()) {
  const today = kstToday(now);
  const toDate = typeof to === 'string' && to ? to : today;
  const fromDate = typeof from === 'string' && from ? from : kstToday(now - 29 * DAY_MS);
  const fromTs = kstDateToUnix(fromDate);
  const toStart = kstDateToUnix(toDate);
  if (fromTs === null || toStart === null) return { error: '날짜 형식이 맞지 않아요(YYYY-MM-DD).' };
  if (fromTs > toStart) return { error: '시작일이 종료일보다 늦어요.' };
  return { from: fromDate, to: toDate, fromTs, toTs: toStart + 24 * 60 * 60 };
}

/** Meta leads 엔드포인트의 filtering 파라미터(접수 시각 기준) */
export function leadTimeFilter(fromTs, toTs) {
  return JSON.stringify([
    { field: 'time_created', operator: 'GREATER_THAN_OR_EQUAL', value: fromTs },
    { field: 'time_created', operator: 'LESS_THAN', value: toTs },
  ]);
}

/** 양식(leadgen_form) 응답을 화면용으로 정리합니다. */
export function normalizeLeadForm(form, page) {
  const questions = (Array.isArray(form?.questions) ? form.questions : [])
    .map(q => ({ key: String(q?.key ?? ''), label: String(q?.label || q?.key || ''), type: String(q?.type ?? '') }))
    .filter(q => q.key);
  return {
    id: String(form?.id ?? ''),
    name: String(form?.name ?? ''),
    status: String(form?.status ?? ''),
    createdTime: form?.created_time ? String(form.created_time) : null,
    leadsCount: Number.isFinite(Number(form?.leads_count)) ? Number(form.leads_count) : null,
    pageId: String(page?.id ?? ''),
    pageName: String(page?.name ?? ''),
    questions,
  };
}

/** 리드 1건을 화면·파일용으로 정리합니다(질문 key → 답). */
export function normalizeLead(lead) {
  const answers = {};
  for (const f of Array.isArray(lead?.field_data) ? lead.field_data : []) {
    const key = String(f?.name ?? '');
    if (!key) continue;
    answers[key] = (Array.isArray(f?.values) ? f.values : []).map(v => String(v ?? '')).join(', ');
  }
  const consents = (Array.isArray(lead?.custom_disclaimer_responses) ? lead.custom_disclaimer_responses : [])
    .map(c => ({ key: String(c?.checkbox_key ?? ''), checked: c?.is_checked === true || c?.is_checked === '1' || c?.is_checked === 1 }))
    .filter(c => c.key);
  return {
    id: String(lead?.id ?? ''),
    createdTime: lead?.created_time ? String(lead.created_time) : '',
    answers,
    consents,
    campaignName: lead?.campaign_name ? String(lead.campaign_name) : '',
    adsetName: lead?.adset_name ? String(lead.adset_name) : '',
    adName: lead?.ad_name ? String(lead.ad_name) : '',
    isOrganic: lead?.is_organic === true,
    platform: lead?.platform ? String(lead.platform) : '',
  };
}

/**
 * 표·파일의 열 목록. 양식 질문 순서대로, 양식에 없지만 응답에 있는 항목은 뒤에 붙입니다.
 * @returns {{ key: string, label: string }[]}
 */
export function leadAnswerColumns(questions, leads) {
  const cols = [];
  const seen = new Set();
  for (const q of Array.isArray(questions) ? questions : []) {
    if (!q?.key || seen.has(q.key)) continue;
    seen.add(q.key); cols.push({ key: q.key, label: q.label || q.key });
  }
  for (const l of Array.isArray(leads) ? leads : []) {
    for (const key of Object.keys(l?.answers || {})) {
      if (seen.has(key)) continue;
      seen.add(key); cols.push({ key, label: key });
    }
  }
  return cols;
}

/** 'YYYY-MM-DD HH:mm:ss'(한국 시간) */
export function formatKst(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

export const PLATFORM_LABEL = { fb: '페이스북', ig: '인스타그램', an: '오디언스 네트워크', ms: '메신저' };

/**
 * 표(머리글 + 행)로 바꿉니다. 화면과 엑셀·CSV가 같은 열을 씁니다.
 * @returns {string[][]}
 */
export function leadTable(questions, leads) {
  const cols = leadAnswerColumns(questions, leads);
  const consentKeys = [...new Set((leads || []).flatMap(l => (l.consents || []).map(c => c.key)))];
  const header = ['접수 시각', ...cols.map(c => c.label), ...consentKeys.map(k => `동의: ${k}`), '캠페인', '광고 세트', '광고', '유입', '플랫폼', '리드 ID'];
  const rows = (leads || []).map(l => [
    formatKst(l.createdTime),
    ...cols.map(c => l.answers?.[c.key] ?? ''),
    ...consentKeys.map(k => { const c = (l.consents || []).find(x => x.key === k); return c ? (c.checked ? '동의' : '미동의') : ''; }),
    l.campaignName || '', l.adsetName || '', l.adName || '',
    l.isOrganic ? '자연 유입' : '광고',
    PLATFORM_LABEL[l.platform] || l.platform || '',
    l.id || '',
  ]);
  return [header, ...rows];
}

/**
 * CSV를 엑셀로 열 때 수식으로 실행되지 않게 막습니다(CSV 인젝션). 응답은 누구나 적을 수 있는 값이라
 * =, @, 탭, 캐리지리턴으로 시작하거나, +·-로 시작하면서 숫자·공백·하이픈·괄호·점 말고 다른 글자가 있으면
 * 앞에 작은따옴표를 붙입니다. 전화번호(+82 10-…)처럼 숫자뿐인 값은 수식이 될 수 없어 그대로 둡니다.
 * (엑셀 파일은 모든 칸을 글자로 저장하므로 이 처리가 필요 없습니다.)
 */
export function safeCell(value) {
  const s = String(value ?? '');
  if (/^[=@\t\r]/.test(s)) return `'${s}`;
  if (/^[+-]/.test(s) && !/^[+-][\d\s\-().]*$/.test(s)) return `'${s}`;
  return s;
}

/** CSV(엑셀에서 한글이 깨지지 않게 BOM 포함) */
export function toLeadCsv(table) {
  const esc = v => `"${safeCell(v).replace(/"/g, '""')}"`;
  return '﻿' + table.map(row => row.map(esc).join(',')).join('\r\n');
}

/** 파일 이름에 쓸 수 없는 글자를 뺍니다. */
export function safeFileName(name) {
  return String(name || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'leads';
}

/**
 * 광고주 계정(포털)이 이 메뉴를 쓸 수 있는지: 관리자 > 계약·구독에서 '메타 잠재고객' 메뉴를 열어준 경우만.
 * (광고주 1곳만 보는 팀원 계정은 포털 계정이 아니므로 이 확인 대상이 아닙니다.)
 */
export function portalLeadsMenuOpen(entitlements) {
  const keys = entitlements && Array.isArray(entitlements.menuKeys) ? entitlements.menuKeys : [];
  return keys.includes(META_LEADS_MENU_KEY);
}

/**
 * 광고주 계정이 메타 잠재고객(DB 데이터)을 쓸 수 있는지(2026-12-16 결정).
 * 유료 플랜(구독에 '자동화 사용')이 있으면 열리고, 플랜이 없어도 직원이 계약·구독에서 직접 열어준 경우는 그대로 열립니다.
 * 구독이 해지·일시 중지면 유료 플랜으로는 열리지 않습니다.
 */
export function portalLeadsAllowed(subscription) {
  const entitlements = subscription?.entitlements;
  if (portalLeadsMenuOpen(entitlements)) return true;
  const status = subscription?.status;
  return Boolean(entitlements && entitlements.automationEnabled === true && status !== 'cancelled' && status !== 'paused');
}

/** 광고주 계정이 잠긴 DB 데이터 메뉴에 들어왔을 때 서버가 돌려주는 안내 */
export const PORTAL_LEADS_PLAN_REQUIRED = '잠재고객 양식 자동 연동은 유료 플랜을 구독하면 쓸 수 있어요. 구독·플랜에서 상품을 확인하거나 담당 매니저에게 문의해 주세요.';

/** 광고 계정 ID를 act_ 형식으로 */
export function actId(accountId) {
  const id = String(accountId || '').trim();
  if (!id) return '';
  return id.startsWith('act_') ? id : `act_${id}`;
}

/** 광고 소재 목록에서 광고에 쓰인 페이지 ID를 모읍니다(promote_pages가 비었을 때 보조). */
export function pageIdsFromAds(ads) {
  const ids = new Set();
  for (const ad of Array.isArray(ads) ? ads : []) {
    const spec = ad?.creative?.object_story_spec;
    const pageId = spec?.page_id || ad?.creative?.actor_id;
    if (pageId) ids.add(String(pageId));
    const storyId = ad?.creative?.effective_object_story_id;
    if (!spec?.page_id && typeof storyId === 'string' && storyId.includes('_')) ids.add(storyId.split('_')[0]);
  }
  return [...ids];
}
