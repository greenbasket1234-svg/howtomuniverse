// 네이버웍스 게시판 백업(지출요청·연차) → 유니버스 지출요청·연차 기록으로 바꾸기.
// 브라우저가 백업 zip의 글을 읽어 { boardId, postId, title, date, author, fields, extra } 로 보내면
// 여기서 회사·금액·받는 곳·날짜·종류를 뽑습니다. 백업에는 댓글이 없어 처리 결과를 알 수 없으므로
// 예전 글은 모두 "완료"/"승인"된 기록으로 넣습니다(서버에서). 첨부 파일은 가져오지 않습니다.
import { weekdaysBetween } from './hr.mjs';

export const HR_IMPORT_MAX = 6000;

const clean = (v, max = 200) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
const oneLine = (v, max = 200) => clean(v, max * 4).replace(/\s+/g, ' ').trim().slice(0, max);
const textOf = f => (!f ? '' : Array.isArray(f.text) ? f.text.join('\n') : String(f.text ?? '')).trim();
const fieldOf = (post, prefix) => (Array.isArray(post?.fields) ? post.fields : []).find(f => String(f?.label || '').replace(/\s+/g, '').startsWith(prefix.replace(/\s+/g, '')));
const pad = n => String(n).padStart(2, '0');
const validYmd = (y, m, d) => {
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  const s = `${y}-${pad(m)}-${pad(d)}`;
  const t = new Date(`${s}T00:00:00Z`);
  return t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? s : '';
};
/** "2026.12.11", "2026.1.5 (월)", "2026-01-05" → "2026-01-05" */
export function boardDate(v) {
  const m = String(v || '').match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  return m ? validYmd(Number(m[1]), Number(m[2]), Number(m[3])) : '';
}
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// 게시판 안내문(모든 글에 붙는 "* 이 게시판의 처리 담당자는…" 같은 줄)은 빼요.
const isNotice = line => /^\*\s*(이 게시판|휴가\/연차|지출요청|처리 담당|요청 시|요청시|제목은)/.test(line) || /처리\s*담당자는|증빙서류는\s*지출된/.test(line);

// ---- 금액 ----
/** "1,218,000", "1.427.000원", "50만원", "69,300원 (vat포함)" → 원. 못 읽으면 null */
export function parseWon(raw) {
  const s = String(raw ?? '').replace(/\s+/g, '').replace(/^[￦₩\\]/, '');
  const man = s.match(/^(\d+(?:[.,]\d+)?)만(\d[\d,]*)?원?/);
  if (man) {
    const n = Math.round(Number(man[1].replace(',', '.')) * 10000) + (man[2] ? Number(man[2].replace(/,/g, '')) : 0);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const m = s.match(/^(\d{1,3}(?:[.,]\d{3})+|\d+)/);
  if (!m) return null;
  const n = Number(m[1].replace(/[.,]/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? n : null;
}
const NUM = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d{4,}|\d+(?:[.,]\d+)?\s*만(?:\s*\d[\d,]*)?)`;
const TOTAL_RE = new RegExp(String.raw`(총\s*금액|총액|총\s*합계|합계|총\s*입금\s*(?:요청\s*)?금액|입금\s*요청\s*금액|정산\s*(?:요청\s*)?금액|결제\s*금액|청구\s*금액|총)\s*[:：]?\s*${NUM}\s*원?`);
const AMOUNT_RE = new RegExp(String.raw`금액\s*[:：]?\s*${NUM}\s*원?`);
const VENDOR_LINE_RE = new RegExp(String.raw`^([가-힣A-Za-z][가-힣A-Za-z()·&\s]{0,24}?)\s*[-:：]?\s*${NUM}\s*원?\s*$`);
const WON_RE = new RegExp(String.raw`(?:[￦₩]\s*${NUM}|${NUM}\s*원)`);
const BARE_RE = /(?:^|\s)(\d{1,3}(?:,\d{3})+)(?=\s|$)/;

/** 자유 글(그린바스켓 게시판)에서 금액과 받는 곳 뽑기 */
export function amountFromText(lines) {
  const ls = lines.map(l => oneLine(l, 300)).filter(Boolean);
  for (const l of ls) { const m = l.match(TOTAL_RE); if (m) { const n = parseWon(m[2]); if (n) return { amount: n, payees: [] }; } }
  // "채운 119,000원" 같은 거래처 줄이 있으면 더해요.
  const vendors = [];
  for (const l of ls) {
    const m = l.match(VENDOR_LINE_RE);
    if (!m) continue;
    const name = m[1].trim();
    if (/금액|합계|부가세|vat|세금|단가|수량|배송|택배/i.test(name)) continue;
    const n = parseWon(m[2]);
    if (n) vendors.push({ name, amount: n });
  }
  if (vendors.length) return { amount: vendors.reduce((s, v) => s + v.amount, 0), payees: [...new Set(vendors.map(v => v.name))] };
  for (const l of ls) { const m = l.match(AMOUNT_RE); if (m) { const n = parseWon(m[1]); if (n) return { amount: n, payees: [] }; } }
  for (const l of ls) { const m = l.match(WON_RE); if (m) { const n = parseWon(m[1] || m[2]); if (n) return { amount: n, payees: [] }; } }
  for (const l of ls) { if (/\d{2,}-\d{2,}-\d{2,}/.test(l)) continue; const m = l.match(BARE_RE); if (m) { const n = parseWon(m[1]); if (n) return { amount: n, payees: [] }; } }
  return { amount: null, payees: [] };
}

// ---- 어떤 게시판의 글인가 ----
const isLeavePost = p => !!(fieldOf(p, '휴가/연차/반차') || fieldOf(p, '신청날짜'));
function titleCompany(title) {
  const t = String(title || '');
  if (/그린\s*바스켓|안나앤/i.test(t)) return 'greenbasket';
  if (/하우투엠|howtom/i.test(t)) return 'howtom';
  return '';
}

// ---- 지출요청 ----
function expenseFromPost(p, boardCompany) {
  const title = oneLine(p.title, 200) || '(제목 없음)';
  const company = titleCompany(title) || boardCompany || 'etc';
  const requestedOn = boardDate(p.date);
  const extra = (Array.isArray(p.extra) ? p.extra : []).map(l => clean(l, 2000)).filter(l => l && !isNotice(l));
  const content = fieldOf(p, '내용');
  const amountField = fieldOf(p, '금액');
  const payeeField = fieldOf(p, '은행');
  const proofField = fieldOf(p, '증빙');
  let amount = null;
  let payee = '';
  const detail = [];
  if (content || amountField || payeeField) {
    // 하우투엠 게시판 양식: 내용 / 금액 / 은행&계좌&예금주(or카드결제) / 증빙서류공유
    const amountText = textOf(amountField);
    amount = parseWon(amountText) ?? amountFromText([amountText]).amount;
    payee = clean(textOf(payeeField), 500);
    if (textOf(content)) detail.push(textOf(content));
    if (amountText && amountText.replace(/[\d,.\s원]/g, '')) detail.push(`금액 메모: ${oneLine(amountText, 200)}`);
    const proof = (proofField?.selected || []).filter(Boolean).join(' · ');
    if (proof) detail.push(`증빙: ${oneLine(proof, 200)}`);
    if (amount === null) amount = amountFromText(extra).amount;
  } else {
    const found = amountFromText(extra);
    amount = found.amount;
    payee = found.payees.join(', ').slice(0, 500);
  }
  if (extra.length) detail.push(extra.join('\n'));
  return {
    postId: String(p.postId), company, title, amount, payee, detail: clean(detail.join('\n\n'), 5000),
    requestedBy: oneLine(p.author, 100), requestedOn,
  };
}

// ---- 연차 ----
const KIND_FROM_CHOICE = [
  [/오전\s*반차/, 'am'],
  [/오후\s*반차/, 'pm'],
  [/반차/, 'pm'],
];
/** 신청 글의 "6/9 ~ 6/11", "8월 12일 ~ 8월14일", "23, 24, 25" 같은 끝나는 날 찾기 */
export function leaveEndFromText(startOn, text) {
  if (!startOn) return '';
  const [y, sm, sd] = startOn.split('-').map(Number);
  const s = String(text || '').replace(/\s+/g, ' ');
  const pick = (m, d) => {
    const mm = m || sm;
    let yy = y;
    if (mm < sm) yy += 1; // 12월 → 1월
    const end = validYmd(yy, mm, d);
    if (!end || end <= startOn) return '';
    return (Date.parse(end) - Date.parse(startOn)) / 86400000 <= 31 ? end : '';
  };
  // "26.06.09(화) ~ 26.06.11(목)" 처럼 연도가 붙은 끝날
  let m = s.match(/[~∼～\-–]\s*(?:\d{2,4}\s*[./]\s*)(\d{1,2})\s*[./]\s*(\d{1,2})/);
  if (m) { const e = pick(Number(m[1]), Number(m[2])); if (e) return e; }
  m = s.match(/[~∼～\-–]\s*(?:(\d{1,2})\s*(?:월|\/|\.)\s*)?(\d{1,2})\s*(?:일|\(|$| |까지|,)/);
  if (m) { const e = pick(m[1] ? Number(m[1]) : 0, Number(m[2])); if (e) return e; }
  // "23, 24, 25 휴가"
  m = s.match(/(\d{1,2})\s*(?:일)?\s*,\s*(\d{1,2})(?:\s*(?:일)?\s*,\s*(\d{1,2}))*/);
  if (m) {
    const days = s.slice(m.index, m.index + m[0].length).match(/\d{1,2}/g).map(Number);
    if (days[0] === sd) { const e = pick(0, days[days.length - 1]); if (e) return e; }
  }
  return '';
}
/** 신청날짜 칸이 비었을 때 글 속 "6/7 ~ 6/9"에서 시작일 찾기(글 쓴 해 기준) */
function startFromText(postedOn, text) {
  if (!postedOn) return '';
  const m = String(text || '').match(/(\d{1,2})\s*(?:월|\/|\.)\s*(\d{1,2})/);
  if (!m) return '';
  let s = validYmd(Number(postedOn.slice(0, 4)), Number(m[1]), Number(m[2]));
  if (s && s < addDays(postedOn, -60)) s = validYmd(Number(postedOn.slice(0, 4)) + 1, Number(m[1]), Number(m[2]));
  return s;
}

// 글쓴이가 사람 이름이면 그 이름을, 아니면 이름 칸을 써요(이름 칸에 제목을 적은 글이 있어요).
const looksLikeName = v => /^[가-힣]{2,5}$/.test(v);
function personName(author, nameField) {
  const a = oneLine(author, 50).replace(/\s+/g, '');
  if (looksLikeName(a)) return a;
  const n = oneLine(nameField, 50);
  return n || a || '(이름 없음)';
}

function leaveFromPost(p) {
  const postedOn = boardDate(p.date);
  const nameField = textOf(fieldOf(p, '이름'));
  const choiceField = fieldOf(p, '휴가/연차/반차');
  const choice = [...(choiceField?.selected || []), textOf(choiceField)].filter(Boolean).join(' ');
  const reasonText = oneLine(textOf(fieldOf(p, '사유')), 500);
  const proxy = oneLine(textOf(fieldOf(p, '업무대리인')).replace(/\n+/g, ', '), 200);
  const extra = (Array.isArray(p.extra) ? p.extra : []).map(l => oneLine(l, 500)).filter(l => l && !isNotice(l));
  const allText = [choice, reasonText, ...extra].join(' ');
  let startOn = boardDate(textOf(fieldOf(p, '신청날짜')));
  if (!startOn) startOn = startFromText(postedOn, allText) || postedOn;
  if (!startOn) return null;
  let kind = 'full';
  for (const [re, k] of KIND_FROM_CHOICE) if (re.test(choice)) { kind = k; break; }
  let endOn = startOn;
  let days;
  if (kind === 'full') {
    endOn = leaveEndFromText(startOn, allText) || startOn;
    days = weekdaysBetween(startOn, endOn) || 1;
  } else days = 0.5;
  const isVacation = /휴가/.test(choice) && !/연차/.test(choice);
  const reasonParts = [];
  if (isVacation) reasonParts.push('휴가');
  if (/^반차$/.test(choice.trim())) reasonParts.push('반차(오전·오후 표시 없음)');
  if (reasonText && reasonText !== '휴가') reasonParts.push(reasonText);
  if (extra.length) reasonParts.push(extra.join(' / '));
  if (proxy) reasonParts.push(`업무대리인: ${proxy}`);
  return {
    postId: String(p.postId), userName: personName(p.author, nameField), author: oneLine(p.author, 50),
    kind, startOn, endOn, days, reason: clean(reasonParts.join(' · '), 1000), requestedOn: postedOn, title: oneLine(p.title, 200),
  };
}

/** 게시판 글 목록 → { expenses, leaves, skipped } */
export function boardPostsToHr(posts) {
  const list = (Array.isArray(posts) ? posts : []).filter(p => p && p.postId && /^\d{6,}$/.test(String(p.postId)));
  // 게시판마다 제목 머리말로 회사를 정해요(머리말 없는 글은 그 게시판에서 가장 많은 회사).
  const votes = new Map();
  for (const p of list) {
    if (isLeavePost(p)) continue;
    const c = titleCompany(p.title);
    if (!c) continue;
    const v = votes.get(p.boardId) || {};
    v[c] = (v[c] || 0) + 1;
    votes.set(p.boardId, v);
  }
  const boardCompany = id => {
    const v = votes.get(id);
    if (!v) return '';
    return Object.entries(v).sort((a, b) => b[1] - a[1])[0][0];
  };
  const expenses = [];
  const leaves = [];
  const skipped = [];
  const seen = new Set();
  for (const p of list) {
    const id = String(p.postId);
    if (seen.has(id)) continue;
    seen.add(id);
    if (isLeavePost(p)) {
      const l = leaveFromPost(p);
      if (l) leaves.push(l); else skipped.push({ postId: id, title: oneLine(p.title, 100) });
    } else {
      expenses.push(expenseFromPost(p, boardCompany(p.boardId)));
    }
  }
  return { expenses, leaves, skipped };
}

/** "설수빈 사원", "이선훈팀장" → "설수빈" (직함 떼기) */
export function bareName(v) {
  return String(v || '').replace(/\s+/g, ' ').trim()
    .replace(/\s*(사원|주임|대리|과장|차장|부장|팀장|실장|매니저|이사|상무|전무|대표(이사)?|님)+$/g, '').trim();
}

/**
 * 넣을 줄 정하기. existing: 이미 들어간 게시판 글 번호 Set, staff: [{ key, name }],
 * today: 'YYYY-MM-DD', recentDays: 이 날수 안에 올라온 글은 처리 전(요청됨)으로 넣어요(0이면 모두 완료·승인).
 */
export function planHrImport(parsed, { existing = new Set(), staff = [], today, recentDays = 0 } = {}) {
  const byName = new Map();
  for (const s of staff) {
    const n = bareName(s.name);
    if (!n) continue;
    byName.set(n, byName.has(n) && byName.get(n) !== s.key ? null : s.key); // 같은 이름이 둘이면 연결하지 않아요
  }
  const keyOf = name => byName.get(bareName(name)) || null;
  const cutoff = recentDays > 0 && today ? addDays(today, -recentDays) : '';
  const isRecent = d => !!(cutoff && d && d >= cutoff);
  const expenses = parsed.expenses.filter(e => !existing.has(e.postId)).map(e => ({
    ...e, requestedByKey: keyOf(e.requestedBy), status: isRecent(e.requestedOn) ? 'requested' : 'done',
  }));
  const leaves = parsed.leaves.filter(l => !existing.has(l.postId)).map(l => ({
    ...l, userName: bareName(l.userName) || l.userName, userKey: keyOf(l.userName) || keyOf(l.author), status: isRecent(l.requestedOn) ? 'requested' : 'approved',
  }));
  const already = parsed.expenses.length + parsed.leaves.length - expenses.length - leaves.length;
  const people = [...new Set([...expenses.map(e => e.requestedBy), ...leaves.map(l => l.userName)].filter(Boolean))];
  const unmatched = people.filter(n => !keyOf(n));
  return { expenses, leaves, already, unmatched };
}
