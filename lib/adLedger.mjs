/**
 * 광고주 > 광고계정 장부
 * ------------------------------------------------------------------
 * 네이버웍스 게시판("광고관리")에 한 줄씩 올리던 광고계정 등록을 서버에 옮긴 장부입니다.
 * 유니버스에 등록한 광고주(advertisers)와는 따로 관리합니다. 유니버스를 쓰지 않는 광고주도
 * 많아서, 장부 한 줄은 광고계정 하나이고 필요할 때만 유니버스 광고주와 연결(advertiser_id)합니다.
 *
 * 게시판 제목 형식: 매체 / 광고주(회사명이나 로그인 ID) / 광고주 계정 아이디 / yes(세금계산서 받음) / 영업 경로 / 수수료
 *   예) 네이버 / 주식회사 수림굴비 / 1933239 / yes / 아토모스 / 이선훈 수수료지급
 *       GFA / (주)아트뮤코리아 / barewall (208737) / 1809312 / yes / 이상근 / 이주연 개인지급
 */

export const LEDGER_PARTNER_KINDS = ['agency', 'internal', 'freelancer', 'unknown'];
export const LEDGER_PARTNER_KIND_LABEL = { agency: '대대행사', internal: '내부 영업자', freelancer: '프리랜서', unknown: '미분류' };
export const LEDGER_COMMISSION_MODES = ['none', 'fee', 'personal', 'business'];
export const LEDGER_COMMISSION_LABEL = { none: '없음', fee: '수수료 지급', personal: '개인지급', business: '사업자지급' };
/** 세금계산서 칸: yes(받음) · no(안 받음) · delegated(게시판의 "위임") */
export const LEDGER_TAX_MODES = ['yes', 'no', 'delegated'];
export const LEDGER_TAX_LABEL = { yes: '받음', no: '안 받음', delegated: '위임' };
export const LEDGER_STATUSES = ['active', 'stopped'];
export const LEDGER_STATUS_LABEL = { active: '운영 중', stopped: '중지' };
export const LEDGER_HISTORY_ACTIONS = ['ad_ledger_created', 'ad_ledger_updated', 'ad_ledger_deleted', 'ad_ledger_imported', 'ad_ledger_cleaned', 'ad_ledger_partner_saved', 'ad_ledger_partner_deleted'];
export const LEDGER_HISTORY_PAGE_SIZE = 50;
export const LEDGER_IMPORT_MAX = 5000;

/** 장부를 볼 수 있는 사람: 광고주 계정이 아닌, 전체 광고주를 맡은 회사 직원(대표 포함)이고 광고주 보기·관리 권한이 있을 때. */
export function canViewLedger(user, hasPermission) {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  if (user.advertiserIds !== null && user.advertiserIds !== undefined) return false;
  return Boolean(hasPermission(user, 'advertisers.view') || hasPermission(user, 'advertisers.manage'));
}
/** 고치기: 위 조건 + 광고주 관리 권한 */
export function canEditLedger(user, hasPermission) {
  if (!canViewLedger(user, hasPermission)) return false;
  return Boolean(user.isOwner || hasPermission(user, 'advertisers.manage'));
}

function clean(value, max) {
  // 게시판 글에 섞여 들어오는 보이지 않는 글자(폭 없는 공백 등)도 지웁니다.
  return String(value ?? '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/[\u0000-\u001f\u007f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

const MEDIA_ALIASES = [
  [/^(네이버|naver|네이버\s*검색|네이버\s*sa)$/i, '네이버'],
  [/^(gfa|네이버\s*gfa|성과형\s*디스플레이)$/i, 'GFA'],
  [/^(advoost|adboost|애드부스트|어드부스트)$/i, 'advoost'],
  [/^(구글|google|google\s*ads|구글\s*애즈)$/i, '구글'],
  [/^(메타|meta|facebook|페이스북|인스타그램|instagram)$/i, 'Meta'],
  [/^(카카오|kakao|카카오\s*모먼트|kakao\s*moment|카카오모먼트)$/i, '카카오'],
  [/^(카카오\s*브랜드\s*검색|카카오\s*브검)$/i, '카카오 브랜드검색'],
  [/^(카카오\s*키워드)$/i, '카카오 키워드'],
  [/^(adn\s*아크로스|아크로스)$/i, 'ADN 아크로스'],
  [/^(네이버\s*glad\s*\(?gfa\)?|glad)$/i, 'GFA'],
  [/^(크리테오|criteo)$/i, '크리테오'],
  [/^(모비온|mobon)$/i, '모비온'],
  [/^(당근|daangn|당근마켓|karrot)$/i, '당근'],
  [/^(틱톡|tiktok)$/i, '틱톡'],
];
/** 매체 이름을 같은 표기로 맞춥니다(모르는 매체는 적은 그대로). */
function normalizeOneMedia(v) {
  for (const [re, label] of MEDIA_ALIASES) if (re.test(v)) return label;
  return v;
}
export function normalizeMedia(value) {
  const v = clean(value, 60);
  // "페이스북,구글"처럼 여러 매체가 한 칸에 있으면 각각 맞춰서 ", "로 잇습니다.
  const many = v.split(/\s*[,+&]\s*/).filter(Boolean);
  if (many.length > 1) return [...new Set(many.map(normalizeOneMedia))].join(', ').slice(0, 40);
  return normalizeOneMedia(v).slice(0, 40);
}
/** 게시판 매체 칸 → { media, note }. "페이스북10%"처럼 뒤에 붙은 %는 메모로 옮깁니다. */
export function splitMediaCell(value) {
  const v = clean(value, 60);
  const m = v.match(/^(.*?)\s*(\d+(?:\.\d+)?\s*%)\s*$/);
  if (m && m[1]) return { media: normalizeMedia(m[1]), note: `매체 칸: ${v}` };
  return { media: normalizeMedia(v), note: '' };
}

/** 수수료 칸 → { mode, recipient }. "X"·"없음"은 없음, "이선훈 수수료지급"은 수수료 지급, "이주연 개인지급"은 개인지급. */
export function parseCommission(text) {
  const v = clean(text, 100);
  if (!v || /^(x|-|없음|no|n|해당\s*없음|미지급)$/i.test(v)) return { mode: 'none', recipient: '', known: true };
  let m = v.match(/^(.*?)\s*개인\s*지급$/);
  if (m) return { mode: 'personal', recipient: m[1].trim(), known: true };
  m = v.match(/^(.*?)\s*사업자\s*지급$/);
  if (m) return { mode: 'business', recipient: m[1].trim(), known: true };
  m = v.match(/^(.*?)\s*수수료\s*(지급)?$/);
  if (m) return { mode: 'fee', recipient: m[1].trim(), known: true };
  // 이름만 적혀 있으면(예: "최시윤") 그 사람에게 수수료 지급으로 봅니다.
  if (/^[가-힣]{2,4}$/.test(v)) return { mode: 'fee', recipient: v, known: true, guessed: true };
  // 읽기 어려운 문구는 메모로 옮겨 원래 글이 남게 합니다.
  if (/^(x|-)(\s|\(|$)/i.test(v)) return { mode: 'none', recipient: '', known: false, note: `수수료 칸: ${v}` };
  m = v.match(/^([가-힣]{2,4})\s*\((.+)\)$/);
  if (m) return { mode: 'fee', recipient: m[1], known: false, note: `수수료 칸: ${v}` };
  return { mode: 'fee', recipient: '', known: false, note: `수수료 칸: ${v}` };
}

// 세금계산서 칸에 실제로 적힌 값: yes(가끔 yas), 위임, 발행완료, no, x, -
const YES = /^(yes|yas|yse|y|o|예|네|발행|발행\s*완료|ㅇ)$/i;
const NO = /^(no|n|x|-|아니오|아니요|미발행|ㄴ)$/i;
const DELEGATED = /^위임$/;
const isFlag = v => YES.test(v) || NO.test(v) || DELEGATED.test(v);
const taxModeOf = v => (DELEGATED.test(v) ? 'delegated' : YES.test(v) ? 'yes' : 'no');
const ASCII_ID = /^[\x21-\x7e]+(\s*\(\d+\))?$/; // 공백 없는 영문·숫자 ID (뒤에 "(208737)" 같은 번호 허용)

/** 게시판 목록을 복사하면 따라오는 "이선훈 · 2026. 12. 18 · 읽음 2" 줄 */
const META_LINE = /^(.+?)\s*[·•∙]\s*(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?(\s*[·•∙].*)?$/;

/** 게시판 제목 한 줄을 장부 칸으로 나눕니다. 나눌 수 없으면 null.
 *  기본 형식: 매체 / 광고주 [/ 로그인 ID] / 계정 아이디 / 세금계산서(yes·위임·x) / 영업 경로 / 수수료
 *  세금계산서 칸을 기준으로 앞(광고주·계정)과 뒤(영업 경로·수수료)를 나눕니다. */
export function parseBoardTitle(line) {
  const text = clean(String(line ?? '').replace(/^[\s•·*●○◦–]+/, ''), 400);
  if (!text.includes('/')) return null;
  const parts = text.split('/').map(p => clean(p, 200));
  if (parts.length < 3) return null;
  const warnings = [];
  const { media, note: mediaNote } = splitMediaCell(parts[0]);
  // 세금계산서 칸 찾기: 보통 끝에서 세 번째, 수수료가 빠진 줄은 끝에서 두 번째.
  // yes·위임처럼 분명한 값을 먼저 찾고, x·- 는 수수료 칸과 헷갈리므로 그 자리에 있을 때만 씁니다.
  const strong = v => YES.test(v) || DELEGATED.test(v);
  const order = [parts.length - 3, parts.length - 2];
  for (let i = parts.length - 4; i >= 2; i -= 1) order.push(i);
  let flagIdx = order.find(i => i >= 2 && strong(parts[i])) ?? -1;
  if (flagIdx < 0) flagIdx = [parts.length - 3, parts.length - 2].find(i => i >= 2 && isFlag(parts[i])) ?? -1;
  let nameParts; let accountNo = ''; let taxMode = 'no'; let partner = ''; let commissionText = '';
  if (flagIdx >= 2) {
    taxMode = taxModeOf(parts[flagIdx]);
    const before = parts.slice(1, flagIdx);
    const after = parts.slice(flagIdx + 1);
    if (after.length === 1) {
      // 칸이 하나뿐이면: 수수료 문구(x, "… 수수료지급")인지, 영업 경로 이름인지 봅니다.
      const c = parseCommission(after[0]);
      if (c.known && !c.guessed) {
        commissionText = after[0];
        // "… / 아토모스 / yes / x"처럼 영업 경로가 세금계산서 칸 앞에 적힌 줄
        const prev = before[before.length - 1] || '';
        if (before.length >= 3 && /^[가-힣a-zA-Z()\s]{2,20}$/.test(prev) && /[가-힣]/.test(prev)) { partner = prev; before.pop(); }
        else warnings.push('영업 경로 칸이 없어요.');
      } else {
        partner = after[0];
        warnings.push('수수료 칸이 없어 "없음"으로 넣어요.');
      }
    } else {
      partner = after[0] || '';
      commissionText = after.slice(1).join(' / ');
    }
    if (before.length >= 2) { accountNo = before[before.length - 1]; nameParts = before.slice(0, -1); }
    else nameParts = before;
  } else {
    // 세금계산서 칸이 없으면: 매체 / 광고주 / 계정 아이디 / 영업 경로 / 수수료 순서로 읽습니다.
    nameParts = [parts[1]];
    accountNo = parts[2] || '';
    partner = parts[3] || '';
    commissionText = parts.slice(4).join(' / ');
    warnings.push('세금계산서 칸을 찾지 못해 "안 받음"으로 넣어요.');
  }
  nameParts = nameParts.filter(Boolean);
  let advertiserName = '';
  let loginId = '';
  if (nameParts.length >= 2) {
    // 맨 뒤가 영문 아이디면 로그인 ID, 나머지는 광고주 이름(이름 안의 / 는 살립니다).
    const last = nameParts[nameParts.length - 1];
    if (ASCII_ID.test(last) || /[a-z0-9_.-]+(:naver)?\s*\(\d+\)$/i.test(last)) { loginId = last; advertiserName = nameParts.slice(0, -1).join(' / '); }
    else advertiserName = nameParts.join(' / ');
  } else if (nameParts.length === 1) {
    advertiserName = nameParts[0];
    if (ASCII_ID.test(nameParts[0]) && !/^\d+$/.test(nameParts[0])) loginId = nameParts[0];
  }
  // 계정 아이디가 따로 없고 광고주 칸에 "(3241234)"나 "1889161"처럼 번호만 붙어 있으면 꺼내 씁니다.
  if (!accountNo) {
    const m = advertiserName.match(/^(.*?)\s*\(?\s*(\d{5,})\s*\)?$/);
    if (m && m[1]) { advertiserName = m[1].trim(); accountNo = m[2]; }
  }
  if (!advertiserName) warnings.push('광고주 이름이 비어 있어요.');
  accountNo = clean(accountNo, 60);
  if (/^-+$/.test(accountNo)) accountNo = '';
  if (!accountNo) warnings.push('계정 아이디가 비어 있어요.');
  const commission = parseCommission(commissionText);
  if (!commission.known) warnings.push(`수수료 칸 "${clean(commissionText, 40)}"은 메모에 옮겨요.`);
  if (!media) warnings.push('매체가 비어 있어요.');
  return {
    media,
    advertiserName: clean(advertiserName, 120),
    loginId: clean(loginId, 120),
    accountNo,
    taxMode,
    partnerName: clean(partner, 60),
    commissionMode: commission.mode,
    commissionRecipient: clean(commission.recipient, 60),
    memo: [mediaNote, commission.note].filter(Boolean).join(' · '),
    registeredBy: '',
    registeredOn: '',
    sourceText: text,
    warnings,
  };
}

/** 붙여 넣은 여러 줄 → 장부 줄 목록. 게시판의 "올린 사람 · 날짜" 줄은 바로 위 제목에 붙입니다. */
export function parseBoardPaste(text) {
  const rows = [];
  const skipped = [];
  const lines = String(text ?? '').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const meta = line.match(META_LINE);
    if (meta && !line.includes(' / ')) {
      const last = rows[rows.length - 1];
      if (last && !last.registeredOn) {
        last.registeredBy = clean(meta[1], 60);
        last.registeredOn = `${meta[2]}-${meta[3].padStart(2, '0')}-${meta[4].padStart(2, '0')}`;
      }
      continue;
    }
    const parsed = parseBoardTitle(line);
    if (parsed) rows.push(parsed);
    else skipped.push(clean(line, 120));
    if (rows.length >= LEDGER_IMPORT_MAX) break;
  }
  return { rows, skipped };
}

function validDate(v) {
  const s = clean(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? '' : s;
}

/** 화면·가져오기에서 받은 값 → 저장할 값. 잘못된 값이면 { error }. */
export function normalizeEntryInput(body) {
  const b = body || {};
  const media = normalizeMedia(b.media);
  const advertiserName = clean(b.advertiserName, 120);
  if (!media) return { error: '매체를 입력해 주세요.' };
  if (!advertiserName) return { error: '광고주 이름을 입력해 주세요.' };
  const commissionMode = LEDGER_COMMISSION_MODES.includes(b.commissionMode) ? b.commissionMode : 'none';
  const status = LEDGER_STATUSES.includes(b.status) ? b.status : 'active';
  const registeredOn = b.registeredOn ? validDate(b.registeredOn) : '';
  if (b.registeredOn && !registeredOn) return { error: '등록일 형식이 맞지 않아요(YYYY-MM-DD).' };
  const advertiserId = clean(b.advertiserId, 60);
  if (advertiserId && !/^[0-9a-f-]{36}$/i.test(advertiserId)) return { error: '연결할 유니버스 광고주가 올바르지 않아요.' };
  const partnerId = clean(b.partnerId, 60);
  if (partnerId && !/^[0-9a-f-]{36}$/i.test(partnerId)) return { error: '영업 경로가 올바르지 않아요.' };
  return {
    value: {
      media,
      advertiserName,
      loginId: clean(b.loginId, 120) || null,
      accountNo: clean(b.accountNo, 60) || null,
      taxMode: LEDGER_TAX_MODES.includes(b.taxMode) ? b.taxMode : (b.taxInvoice === true || b.taxInvoice === 'true' ? 'yes' : 'no'),
      partnerId: partnerId || null,
      commissionMode,
      commissionRecipient: commissionMode === 'none' ? null : (clean(b.commissionRecipient, 60) || null),
      status,
      memo: clean(b.memo, 1000) || null,
      registeredBy: clean(b.registeredBy, 60) || null,
      registeredOn: registeredOn || null,
      advertiserId: advertiserId || null,
    },
  };
}

export function normalizePartnerInput(body) {
  const name = clean(body?.name, 60);
  if (!name) return { error: '이름을 입력해 주세요.' };
  const kind = LEDGER_PARTNER_KINDS.includes(body?.kind) ? body.kind : 'unknown';
  return { value: { name, kind, note: clean(body?.note, 300) || null } };
}

/** DB 행 → 화면 값 */
export function entryFromRow(r) {
  // pg는 DATE를 서버 시간대의 자정 Date로 줍니다. 시간대와 상관없이 같은 날짜가 나오게 지역 날짜로 읽습니다.
  const day = v => {
    if (!v) return '';
    if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    return String(v).slice(0, 10);
  };
  return {
    id: String(r.id),
    media: r.media,
    advertiserName: r.advertiser_name,
    loginId: r.login_id || '',
    accountNo: r.account_no || '',
    taxMode: LEDGER_TAX_MODES.includes(r.tax_mode) ? r.tax_mode : (r.tax_invoice ? 'yes' : 'no'),
    partnerId: r.partner_id ? String(r.partner_id) : '',
    partnerName: r.partner_name || '',
    partnerKind: r.partner_kind || '',
    commissionMode: r.commission_mode || 'none',
    commissionRecipient: r.commission_recipient || '',
    status: r.status || 'active',
    memo: r.memo || '',
    registeredBy: r.registered_by || '',
    registeredOn: day(r.registered_on),
    advertiserId: r.advertiser_id ? String(r.advertiser_id) : '',
    advertiserLinkedName: r.linked_advertiser_name || '',
    source: r.source || 'manual',
    createdAt: r.created_at ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

const FIELD_LABEL = {
  media: '매체', advertiserName: '광고주', loginId: '로그인 ID', accountNo: '계정 아이디', taxMode: '세금계산서',
  partnerId: '영업 경로', commissionMode: '수수료', commissionRecipient: '수수료 받는 사람', status: '상태', memo: '메모',
  registeredBy: '등록한 사람', registeredOn: '등록일', advertiserId: '유니버스 연결',
};
/** 고친 칸 이름 목록(기록용). before: entryFromRow 값, after: normalizeEntryInput 값 */
export function changedFields(before, after) {
  const out = [];
  for (const key of Object.keys(FIELD_LABEL)) {
    const a = after[key] ?? '';
    const b = before[key] ?? '';
    if (String(a === null ? '' : a) !== String(b === null ? '' : b)) out.push(FIELD_LABEL[key]);
  }
  return out;
}

/** 장부 변경 기록 한 줄 → 화면 문장 */
export function describeLedgerHistory(row) {
  const d = (row && row.data) || {};
  const label = [d.media, d.advertiserName, d.accountNo].filter(Boolean).join(' · ');
  let title = row?.action || '';
  let detail = '';
  switch (row?.action) {
    case 'ad_ledger_created': title = `${label} 등록`; break;
    case 'ad_ledger_updated': title = `${label} 수정`; detail = Array.isArray(d.changes) ? d.changes.join(', ') : ''; break;
    case 'ad_ledger_deleted': title = `${label} 삭제`; break;
    case 'ad_ledger_imported': title = `게시판에서 ${d.count || 0}건 가져옴`; detail = d.skipped ? `같은 매체·계정 아이디가 있어 ${d.skipped}건 건너뜀` : ''; break;
    case 'ad_ledger_cleaned': title = `장부 정리: ${d.updated || 0}줄 고침, 같은 계정 ${d.merged || 0}줄 합침`; detail = d.partnersRemoved ? `쓰이지 않는 영업 경로 ${d.partnersRemoved}개 정리` : ''; break;
    case 'ad_ledger_partner_saved': title = `영업 경로 ${d.partnerName || ''} 저장`; detail = LEDGER_PARTNER_KIND_LABEL[d.kind] || ''; break;
    case 'ad_ledger_partner_deleted': title = `영업 경로 ${d.partnerName || ''} 삭제`; break;
    default: break;
  }
  return {
    id: String(row?.id ?? ''),
    createdAt: row?.createdAt ?? row?.created_at ?? null,
    action: row?.action || '',
    title: title.replace(/\s{2,}/g, ' ').trim(),
    detail,
    actor: d.actorName || '시스템',
  };
}

/** 엑셀 내려받기 표(머리줄 + 행). 모두 글자로 넣어 수식이 생기지 않게 합니다. */
export function ledgerExportTable(entries) {
  const head = ['매체', '광고주', '로그인 ID', '계정 아이디', '세금계산서', '영업 경로', '영업 경로 구분', '수수료', '수수료 받는 사람', '상태', '등록한 사람', '등록일', '유니버스 연결', '메모'];
  const safe = v => {
    const s = String(v ?? '');
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  };
  const rows = (entries || []).map(e => [
    e.media, e.advertiserName, e.loginId, e.accountNo, LEDGER_TAX_LABEL[e.taxMode] || '', e.partnerName,
    e.partnerName ? (LEDGER_PARTNER_KIND_LABEL[e.partnerKind] || '') : '', LEDGER_COMMISSION_LABEL[e.commissionMode] || '',
    e.commissionRecipient, LEDGER_STATUS_LABEL[e.status] || e.status, e.registeredBy, e.registeredOn, e.advertiserLinkedName, e.memo,
  ].map(safe));
  return [head, ...rows];
}

/**
 * 장부 정리 계획(저장은 하지 않음).
 * - 게시판에서 가져온 줄(source_text 있음)은 지금 읽는 방식으로 다시 읽습니다. 가져온 뒤 직접 고친 줄은 건드리지 않아요.
 * - 직접 넣은 줄은 매체 이름만 맞춥니다(뒤에 붙은 %는 메모로).
 * - 그 뒤 같은 매체·같은 계정 아이디(아이디가 없으면 같은 게시판 제목)인 줄을 하나로 합칩니다.
 * rows: DB 행(entryFromRow 형태 + sourceText, createdAt, updatedAt). 돌려주는 값: { updates, deletes, editedSkipped, partnerNames }
 */
export function planLedgerCleanup(rows) {
  const ms = v => (v ? new Date(v).getTime() : 0);
  const next = [];
  let editedSkipped = 0;
  for (const r of rows || []) {
    const edited = r.source === 'manual' || ms(r.updatedAt) - ms(r.createdAt) > 2000;
    let after = { ...r };
    if (r.sourceText && !edited) {
      const p = parseBoardTitle(r.sourceText);
      if (p) {
        after = {
          ...r,
          media: p.media, advertiserName: p.advertiserName, loginId: p.loginId, accountNo: p.accountNo, taxMode: p.taxMode,
          partnerName: p.partnerName, commissionMode: p.commissionMode, commissionRecipient: p.commissionMode === 'none' ? '' : p.commissionRecipient,
          memo: p.memo,
        };
      }
    } else {
      if (r.sourceText && edited) editedSkipped += 1;
      const { media, note } = splitMediaCell(r.media);
      after = { ...r, media, memo: note && !String(r.memo || '').includes(note) ? [r.memo, note].filter(Boolean).join(' · ') : r.memo };
    }
    next.push({ before: r, after });
  }
  // 같은 계정 합치기: 등록일 있는 줄 → 게시판에서 온 줄 → 먼저 넣은 줄 순으로 남깁니다.
  const groups = new Map();
  for (const n of next) {
    const a = n.after;
    const key = a.accountNo ? `a|${String(a.media).toLowerCase()}|${a.accountNo}` : (a.sourceText ? `t|${a.sourceText}` : `id|${a.id}`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  const score = n => (n.after.registeredOn ? 4 : 0) + (n.after.sourceText ? 2 : 0) + (n.after.advertiserId ? 1 : 0);
  const deletes = [];
  const keepers = [];
  for (const list of groups.values()) {
    list.sort((x, y) => score(y) - score(x) || ms(x.before.createdAt) - ms(y.before.createdAt));
    const [keep, ...rest] = list;
    if (rest.length) {
      // 합치는 줄의 메모 중 자동으로 붙인 "매체 칸:·수수료 칸:" 글은 남길 줄에 이미 있으므로 사람이 쓴 메모만 옮깁니다.
      const auto = m => /^(매체|수수료) 칸:/.test(m);
      const memos = [...new Set([keep.after.memo, ...rest.flatMap(x => String(x.after.memo || '').split(' · ')).filter(m => m && !auto(m))].filter(Boolean))];
      keep.after = {
        ...keep.after,
        memo: memos.join(' · ').slice(0, 1000),
        advertiserId: keep.after.advertiserId || rest.find(x => x.after.advertiserId)?.after.advertiserId || '',
        registeredOn: keep.after.registeredOn || rest.find(x => x.after.registeredOn)?.after.registeredOn || '',
        registeredBy: keep.after.registeredBy || rest.find(x => x.after.registeredBy)?.after.registeredBy || '',
      };
      for (const x of rest) deletes.push({ id: x.before.id, keepId: keep.before.id, label: [x.before.media, x.before.advertiserName, x.before.accountNo].filter(Boolean).join(' · ') });
    }
    keepers.push(keep);
  }
  const fields = ['media', 'advertiserName', 'loginId', 'accountNo', 'taxMode', 'partnerName', 'commissionMode', 'commissionRecipient', 'memo', 'advertiserId', 'registeredOn', 'registeredBy'];
  const updates = keepers
    .map(k => ({ id: k.before.id, before: k.before, after: k.after, changes: fields.filter(f => String(k.before[f] ?? '') !== String(k.after[f] ?? '')) }))
    .filter(u => u.changes.length);
  const partnerNames = [...new Set(updates.map(u => u.after.partnerName).filter(Boolean))];
  return { updates, deletes, editedSkipped, partnerNames };
}
