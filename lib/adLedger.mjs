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
/** 추가 수당(함께 관리) 기본 율(%) */
export const DEFAULT_BONUS_RATE = 1;
export const LEDGER_COMMISSION_MODES = ['none', 'fee', 'personal', 'business'];
export const LEDGER_COMMISSION_LABEL = { none: '없음', fee: '수수료 지급', personal: '개인지급', business: '사업자지급' };
/** 세금계산서 칸: yes(받음) · no(안 받음) · delegated(게시판의 "위임") */
export const LEDGER_TAX_MODES = ['yes', 'no', 'delegated'];
export const LEDGER_TAX_LABEL = { yes: '받음', no: '안 받음', delegated: '위임' };
export const LEDGER_STATUSES = ['active', 'stopped'];
export const LEDGER_STATUS_LABEL = { active: '운영 중', stopped: '중지' };
export const LEDGER_HISTORY_ACTIONS = ['ad_ledger_created', 'ad_ledger_updated', 'ad_ledger_deleted', 'ad_ledger_imported', 'ad_ledger_cleaned', 'ad_ledger_bonus_migrated', 'ad_ledger_partner_saved', 'ad_ledger_partner_deleted', 'ad_ledger_partner_ended', 'ad_ledger_partner_reopened',
  'ad_ledger_request_created', 'ad_ledger_request_done', 'ad_ledger_request_rejected', 'ad_ledger_request_deleted', 'ad_ledger_request_imported',
  'settlement_uploaded', 'settlement_closed', 'settlement_reopened', 'settlement_rates_saved', 'settlement_rates_imported'];
const REQUEST_KIND_NAME = { new: '신규·이관', change: '내용 변경', commission: '수수료지급', funds: '광고비 입출금' };
export const LEDGER_HISTORY_PAGE_SIZE = 50;
export const LEDGER_IMPORT_MAX = 5000;

/** 장부를 볼 수 있는 사람: 광고주 계정이 아닌, 전체 광고주를 맡은 회사 직원(대표 포함)이고 광고주 보기·관리 권한이 있을 때. */
export function canViewLedger(user, hasPermission) {
  if (!user || user.isAdvertiserAccount) return false;
  if (user.isOwner) return true;
  if (user.advertiserIds !== null && user.advertiserIds !== undefined) return false;
  return Boolean(hasPermission(user, 'advertisers.view') || hasPermission(user, 'advertisers.manage'));
}
/** 정산(업무 > 정산, 수수료율·지급·영업수당): 최고관리자(대표)와 '정산 담당'(settlement.manage) 권한이 있는 회사 직원만 */
export const SETTLEMENT_PERMISSION = 'settlement.manage';
export function canViewSettlement(user, hasPermission) {
  if (!canViewLedger(user, hasPermission)) return false;
  return Boolean(user.isOwner || hasPermission(user, SETTLEMENT_PERMISSION));
}
export const SETTLEMENT_HISTORY_ACTIONS = ['settlement_uploaded', 'settlement_closed', 'settlement_reopened', 'settlement_rates_saved', 'settlement_rates_imported'];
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
/** 백업 zip에서 읽을 때 붙이는 글 번호 "· 글 4070000000216499145" */
const POST_ID = /[·•∙]\s*글\s*(\d{6,30})/;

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

/**
 * 한 글 → 장부 줄 여러 개. 계정마다 한 줄이 원칙이라
 * - 매체 칸에 여러 매체("페이스북,구글")가 있으면 매체마다 한 줄,
 * - 광고주 칸에 "이름: 아이디(번호), 이름: 아이디(번호)"처럼 계정이 둘 이상이면 계정마다 한 줄로 나눕니다.
 * 나뉜 줄은 메모에 원래 글을 적어 둬요. part는 같은 글 안의 순서(0부터)입니다.
 */
export function expandBoardRow(row) {
  if (!row) return [];
  const pieces = [];
  // 계정 여러 개: "광주대성학원: heeasu(756744), 디퀀텀: azterran33(2899697) (아이디 2개)"
  const multi = [...String(row.advertiserName || '').matchAll(/([^,:]+?)\s*:\s*([A-Za-z0-9_.@-]+(?::naver)?)\s*\(\s*(\d+)\s*\)/g)];
  const accounts = multi.length >= 2
    ? multi.map(m => ({ advertiserName: clean(m[1], 120), loginId: clean(m[2], 120), accountNo: m[3] }))
    : [{ advertiserName: row.advertiserName, loginId: row.loginId, accountNo: row.accountNo }];
  const medias = String(row.media || '').split(/\s*,\s*/).filter(Boolean);
  const mediaList = medias.length > 1 ? medias : [row.media];
  const split = accounts.length > 1 || mediaList.length > 1;
  for (const a of accounts) {
    for (const m of mediaList) {
      const warnings = [...(row.warnings || [])].filter(w => !(a.accountNo && w.includes('계정 아이디가 비어')));
      const note = split ? `한 글에서 나눔: ${row.sourceText}` : '';
      if (split && mediaList.length > 1) warnings.push(`매체 ${mediaList.length}개가 한 글에 있어 매체마다 한 줄로 나눠요. 계정 아이디가 맞는지 확인해 주세요.`);
      pieces.push({ ...row, ...a, media: m, memo: [row.memo, note].filter(Boolean).join(' · '), warnings });
    }
  }
  return pieces.map((p, part) => ({ ...p, part }));
}

/** 붙여 넣은 여러 줄 → 장부 줄 목록. 게시판의 "올린 사람 · 날짜(· 글 번호)" 줄은 바로 위 글에 붙입니다. */
export function parseBoardPaste(text) {
  const rows = [];
  const skipped = [];
  const lines = String(text ?? '').split(/\r?\n/);
  let lastPost = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const meta = line.match(META_LINE);
    if (meta && !line.includes(' / ')) {
      const postId = (line.match(POST_ID) || [])[1] || '';
      for (const last of lastPost) {
        if (last.registeredOn) continue;
        last.registeredBy = clean(meta[1], 60);
        last.registeredOn = `${meta[2]}-${meta[3].padStart(2, '0')}-${meta[4].padStart(2, '0')}`;
        last.postId = postId;
      }
      continue;
    }
    const parsed = parseBoardTitle(line);
    if (parsed) { lastPost = expandBoardRow({ ...parsed, postId: '' }); rows.push(...lastPost); }
    else { lastPost = []; skipped.push(clean(line, 120)); }
    if (rows.length >= LEDGER_IMPORT_MAX) break;
  }
  return { rows, skipped };
}

/** 같은 글인지 견줄 때 쓰는 제목(보이지 않는 글자·띄어쓰기 차이 무시) */
export function sourceKey(text) {
  return clean(text, 400).replace(/\s+/g, '').toLowerCase();
}

/** 중복 의심: 같은 매체·같은 계정 아이디인 줄들의 id 모음. 지우지 않고 화면에 표시만 해요. */
export function duplicateIds(entries) {
  const byKey = new Map();
  for (const e of entries || []) {
    if (!e.accountNo) continue;
    const k = `${String(e.media).toLowerCase()}|${e.accountNo}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(e.id);
  }
  const out = new Set();
  for (const ids of byKey.values()) if (ids.length > 1) ids.forEach(id => out.add(id));
  return out;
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
  const businessNo = normalizeBusinessNo(b.businessNo);
  if (businessNo === null) return { error: '사업자등록번호는 숫자 10자리로 입력해 주세요(예: 123-45-67890).' };
  const commissionRate = normalizeRate(b.commissionRate);
  if (commissionRate === null) return { error: '수수료율은 0~100 사이 숫자로 입력해 주세요.' };
  const partnerRate = normalizeRate(b.partnerRate);
  if (partnerRate === null) return { error: '영업 경로 수수료율(계정 예외)은 0~100 사이 숫자로 입력해 주세요.' };
  // 추가 수당(함께 관리): 재대행사 계정을 회사가 함께 관리할 때 내부 영업자에게 매달 그 계정 매출의 율을 줘요.
  const bonusRecipient = clean(b.bonusRecipient, 60);
  const bonusRateIn = normalizeRate(b.bonusRate);
  if (bonusRateIn === null) return { error: '추가 수당율은 0~100 사이 숫자로 입력해 주세요.' };
  const bonusRate = bonusRecipient ? (bonusRateIn === '' ? DEFAULT_BONUS_RATE : bonusRateIn) : null;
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
      businessNo: businessNo || null,
      commissionRate: commissionMode === 'none' ? null : (commissionRate === '' ? null : commissionRate),
      partnerRate: partnerRate === '' ? null : partnerRate,
      bonusRecipient: bonusRecipient || null,
      bonusRate,
    },
  };
}

/** 사업자등록번호: 숫자 10자리 → 123-45-67890. 비어 있으면 '', 형식이 틀리면 null. */
export function normalizeBusinessNo(v) {
  const raw = clean(v, 40);
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

/** 수수료율(%): "5", "5%", "2.5" → 숫자. 비어 있으면 '', 범위 밖이면 null. */
export function normalizeRate(v) {
  if (v === undefined || v === null || v === '') return '';
  const m = String(v).replace(/,/g, '.').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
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
    businessNo: r.business_no || '',
    commissionRate: r.commission_rate === null || r.commission_rate === undefined ? '' : String(Number(r.commission_rate)),
    partnerRate: r.partner_rate === null || r.partner_rate === undefined ? '' : String(Number(r.partner_rate)),
    bonusRecipient: r.bonus_recipient || '',
    bonusRate: r.bonus_rate === null || r.bonus_rate === undefined ? '' : String(Number(r.bonus_rate)),
    source: r.source || 'manual',
    createdAt: r.created_at ?? null,
    updatedAt: r.updated_at ?? null,
  };
}

const FIELD_LABEL = {
  media: '매체', advertiserName: '광고주', loginId: '로그인 ID', accountNo: '계정 아이디', taxMode: '세금계산서',
  partnerId: '영업 경로', commissionMode: '수수료', commissionRecipient: '수수료 받는 사람', status: '상태', memo: '메모',
  registeredBy: '등록한 사람', registeredOn: '등록일', advertiserId: '유니버스 연결',
  businessNo: '사업자등록번호', commissionRate: '수수료율', partnerRate: '영업 경로 수수료율(예외)',
  bonusRecipient: '추가 수당 받는 사람', bonusRate: '추가 수당율',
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
    case 'ad_ledger_bonus_migrated': title = `추가 수당 칸으로 옮기기: ${d.count || 0}계정`; break;
    case 'ad_ledger_cleaned': title = `장부 정리: ${d.updated || 0}줄 고침${d.merged ? `, 같은 계정 ${d.merged}줄 합침` : ''}`; detail = d.partnersRemoved ? `쓰이지 않는 영업 경로 ${d.partnersRemoved}개 정리` : ''; break;
    case 'ad_ledger_partner_saved': title = `영업 경로 ${d.partnerName || ''} 저장`; detail = LEDGER_PARTNER_KIND_LABEL[d.kind] || ''; break;
    case 'ad_ledger_partner_ended': title = `영업 경로 ${d.partnerName || ''} 거래 종료`; break;
    case 'ad_ledger_partner_reopened': title = `영업 경로 ${d.partnerName || ''} 다시 시작`; break;
    case 'ad_ledger_partner_deleted': title = `영업 경로 ${d.partnerName || ''} 삭제`; break;
    case 'ad_ledger_request_created': title = `요청 등록: ${d.title || ''}`; detail = REQUEST_KIND_NAME[d.kind] || ''; break;
    case 'ad_ledger_request_done': title = `요청 처리 완료: ${d.title || ''}`; detail = d.applied || ''; break;
    case 'ad_ledger_request_rejected': title = `요청 반려: ${d.title || ''}`; detail = d.reason || ''; break;
    case 'ad_ledger_request_deleted': title = `요청 삭제: ${d.title || ''}`; break;
    case 'settlement_uploaded': title = `${d.month || ''} 정산 파일 올림: ${d.fileLabel || ''}`; detail = d.count ? `${d.count}줄` : ''; break;
    case 'settlement_closed': title = `${d.month || ''} 정산 마감`; break;
    case 'settlement_reopened': title = `${d.month || ''} 정산 마감 풀기`; break;
    case 'settlement_rates_saved': title = `영업 경로 ${d.partnerName || ''} 수수료율 저장`; break;
    case 'settlement_rates_imported': title = `수수료정산 파일에서 율 가져옴${d.fileName ? `: ${d.fileName}` : ''}`; detail = `영업 경로 ${d.partners || 0}곳 · 계정 ${d.entries || 0}개 빈 칸 채움`; break;
    case 'ad_ledger_request_imported': title = `게시판에서 요청 ${d.count || 0}건 가져옴`; detail = d.skipped ? `이미 있는 글 ${d.skipped}건은 그대로 둠` : ''; break;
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
  const head = ['매체', '광고주', '사업자등록번호', '로그인 ID', '계정 아이디', '세금계산서', '영업 경로', '영업 경로 구분', '수수료', '수수료 받는 사람', '수수료율(%)', '추가 수당 받는 사람', '추가 수당율(%)', '상태', '등록한 사람', '등록일', '유니버스 연결', '메모'];
  const safe = v => {
    const s = String(v ?? '');
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  };
  const rows = (entries || []).map(e => [
    e.media, e.advertiserName, e.businessNo, e.loginId, e.accountNo, LEDGER_TAX_LABEL[e.taxMode] || '', e.partnerName,
    e.partnerName ? (LEDGER_PARTNER_KIND_LABEL[e.partnerKind] || '') : '', LEDGER_COMMISSION_LABEL[e.commissionMode] || '',
    e.commissionRecipient, e.commissionRate, e.bonusRecipient || '', e.bonusRecipient ? e.bonusRate : '', LEDGER_STATUS_LABEL[e.status] || e.status, e.registeredBy, e.registeredOn, e.advertiserLinkedName, e.memo,
  ].map(safe));
  return [head, ...rows];
}

/**
 * 추가 수당 칸으로 옮기기 계획: 수수료 칸에 "내부 영업자 수수료지급"으로 들어간 계정(예: 아토모스 계정 + 이선훈 1%)을
 * 추가 수당(받는 사람·율)으로 옮기고 수수료 칸은 비워요. 율이 없으면 1%.
 */
export function planBonusMigration(entries, partners) {
  const internal = new Set((partners || []).filter(p => p.kind === 'internal').map(p => String(p.name || '').replace(/\s+/g, '').toLowerCase()));
  return (entries || []).filter(e => e.commissionMode === 'fee' && e.commissionRecipient && !e.bonusRecipient
      && internal.has(String(e.commissionRecipient).replace(/\s+/g, '').toLowerCase()))
    .map(e => ({
      id: e.id, label: [e.media, e.advertiserName, e.accountNo].filter(Boolean).join(' · '), partnerName: e.partnerName || '',
      recipient: e.commissionRecipient, rate: e.commissionRate === '' || e.commissionRate === null || e.commissionRate === undefined ? DEFAULT_BONUS_RATE : Number(e.commissionRate),
    }));
}

/**
 * 장부 정리 계획(저장은 하지 않음). 줄을 합치거나 지우지 않아요.
 * - 게시판에서 가져온 줄(source_text 있음)은 지금 읽는 방식으로 다시 읽습니다. 가져온 뒤 직접 고친 줄과,
 *   한 글이 여러 줄로 나뉘는 줄(백업 zip 다시 올리기로 채움)은 건드리지 않아요.
 * - 직접 넣은 줄은 매체 이름만 맞춥니다(뒤에 붙은 %는 메모로).
 * 돌려주는 값: { updates, deletes: [], editedSkipped, partnerNames }
 */
export function planLedgerCleanup(rows) {
  const ms = v => (v ? new Date(v).getTime() : 0);
  let editedSkipped = 0;
  const fields = ['media', 'advertiserName', 'loginId', 'accountNo', 'taxMode', 'partnerName', 'commissionMode', 'commissionRecipient', 'memo'];
  const updates = [];
  for (const r of rows || []) {
    const edited = r.source === 'manual' || ms(r.updatedAt) - ms(r.createdAt) > 2000;
    let after = null;
    if (r.sourceText && !edited) {
      const p = parseBoardTitle(r.sourceText);
      const parts = p ? expandBoardRow(p) : [];
      if (parts.length === 1) {
        const q = parts[0];
        after = { ...r, media: q.media, advertiserName: q.advertiserName, loginId: q.loginId, accountNo: q.accountNo, taxMode: q.taxMode,
          partnerName: q.partnerName, commissionMode: q.commissionMode, commissionRecipient: q.commissionMode === 'none' ? '' : q.commissionRecipient, memo: q.memo };
      }
    } else {
      if (r.sourceText && edited) editedSkipped += 1;
      const { media, note } = splitMediaCell(r.media);
      after = { ...r, media, memo: note && !String(r.memo || '').includes(note) ? [r.memo, note].filter(Boolean).join(' · ') : r.memo };
    }
    if (!after) continue;
    const changes = fields.filter(f => String(r[f] ?? '') !== String(after[f] ?? ''));
    if (changes.length) updates.push({ id: r.id, before: r, after, changes });
  }
  const partnerNames = [...new Set(updates.map(u => u.after.partnerName).filter(Boolean))];
  return { updates, deletes: [], editedSkipped, partnerNames };
}

/**
 * 백업 zip(또는 붙여넣기)을 장부와 맞춰 봅니다. 저장은 하지 않아요.
 * - 같은 글 번호·순서(postId·part)가 이미 있으면 그대로 둠(already)
 * - 글 번호 없이 들어간 예전 줄은 같은 제목(+같은 등록일)이면 그 글의 줄로 이어 붙임(link). 한 줄로 합쳐져 있던 글은 나머지 줄을 새로 넣음
 * - 붙여넣기처럼 글 번호가 없으면 같은 제목이 이미 있을 때만 그 글 전체를 건너뜀
 * 같은 매체·계정 아이디가 이미 있어도 건너뛰지 않아요(sameAccount로 중복 의심만 알려 줌).
 * existing: { id, media, accountNo, sourceText, registeredOn, postId, part, updatedAt, createdAt, source }
 * 돌려주는 값: { statuses: ['new'|'link'|'already'], sameAccount: [bool], inserts, links: [{ id, row, refresh }] }
 */
export function planBoardImport(rows, existing) {
  const ms = v => (v ? new Date(v).getTime() : 0);
  const byPost = new Set((existing || []).filter(e => e.postId).map(e => `${e.postId}#${e.part || 0}`));
  const legacy = new Map();
  for (const e of existing || []) {
    if (e.postId || !e.sourceText) continue;
    const k = sourceKey(e.sourceText);
    if (!legacy.has(k)) legacy.set(k, []);
    legacy.get(k).push(e);
  }
  // 글자가 깨진 채('�') 들어간 예전 줄: 깨진 자리를 아무 글자 1~3개로 보고 맞춰 봅니다.
  const garbled = [...legacy.values()].flat().filter(e => e.sourceText.includes('\ufffd')).map(e => ({
    e, re: new RegExp(`^${sourceKey(e.sourceText).split(/\ufffd+/).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.{1,3}')}$`),
  }));
  const plainTitles = new Set((existing || []).filter(e => e.sourceText).map(e => sourceKey(e.sourceText)));
  const plainDecision = new Map();
  const accounts = new Set((existing || []).filter(e => e.accountNo).map(e => `${String(e.media).toLowerCase()}|${e.accountNo}`));
  const statuses = [];
  const sameAccount = [];
  const inserts = [];
  const links = [];
  for (const r of rows) {
    let status = 'new';
    if (r.postId) {
      const key = `${r.postId}#${r.part || 0}`;
      if (byPost.has(key)) status = 'already';
      else {
        const cands = legacy.get(sourceKey(r.sourceText)) || [];
        // 등록일이 같은 줄을 먼저, 없으면 등록일이 비어 있는 줄을 씁니다(순서에 따라 결과가 달라지지 않게).
        let i = cands.findIndex(c => c.registeredOn && c.registeredOn === r.registeredOn);
        if (i < 0) i = cands.findIndex(c => !c.registeredOn || !r.registeredOn);
        let c = i >= 0 ? cands.splice(i, 1)[0] : null;
        if (!c) {
          const key = sourceKey(r.sourceText);
          const g = garbled.findIndex(x => !x.used && x.re.test(key) && (!x.e.registeredOn || !r.registeredOn || x.e.registeredOn === r.registeredOn));
          if (g >= 0) { garbled[g].used = true; c = garbled[g].e; const list = legacy.get(sourceKey(c.sourceText)); if (list) list.splice(list.indexOf(c), 1); }
        }
        if (c) {
          const untouched = c.source !== 'manual' && ms(c.updatedAt) - ms(c.createdAt) <= 2000;
          links.push({ id: c.id, row: r, refresh: untouched });
          status = 'link';
        }
        byPost.add(key);
      }
    } else {
      const k = sourceKey(r.sourceText);
      if (!plainDecision.has(k)) plainDecision.set(k, plainTitles.has(k) ? 'already' : 'new');
      status = plainDecision.get(k);
    }
    const acct = r.accountNo ? `${String(r.media).toLowerCase()}|${r.accountNo}` : '';
    sameAccount.push(Boolean(acct) && status === 'new' && accounts.has(acct));
    if (status === 'new') { inserts.push(r); if (acct) accounts.add(acct); }
    statuses.push(status);
  }
  return { statuses, sameAccount, inserts, links };
}
