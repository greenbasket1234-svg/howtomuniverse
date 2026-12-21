// 업무 > 정산 > 수수료율: 하우투엠이 만든 월 "수수료정산" 엑셀(송금list · 지급list · 사람마다 정산내역서 시트)에서
// 영업 경로 수수료율, 구분(재대행사·프리랜서·지원팀), 사업자/개인 지급, 계정 예외 율, 광고주 지급 받는 사람·율을 읽어
// 장부의 빈 칸만 채우는 계획을 만듭니다. 계좌번호·지급액은 읽지 않습니다.
import { mediaKeyOf } from './settlement.mjs';

const clean = (v, max = 200) => String(v ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = v => String(v ?? '').replace(/\D/g, '');
const squash = v => clean(v).replace(/\s+/g, '').replace(/^(㈜|\(주\)|주식회사)/, '').replace(/(㈜|\(주\)|주식회사)$/, '').toLowerCase();

/** "7%", "14.5%", "0.07"(엑셀 숫자), 7 → 7. 숫자가 아니면 null */
export function parsePercent(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round((v <= 1 ? v * 100 : v) * 1000) / 1000 : null;
  const s = String(v).replace(/[,\s]/g, '');
  const m = s.match(/^(-?\d+(?:\.\d+)?)(%)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Math.round((m[2] ? n : n <= 1 ? n * 100 : n) * 1000) / 1000;
}

/**
 * 지급구분 → { mediaKey, fee, special }
 * "네이버" → 네이버, "네이버_수"·"네이버/수" → 수수료 계정, "네이버_돌쇠네" → 계정 예외(돌쇠네), "네이버up" → 예외(비고에 계정 이름)
 * "카카오"는 정산서에서 카카오 키워드를 뜻합니다.
 */
export function parsePayLabel(label) {
  const raw = clean(label);
  if (!raw || /기본급|고정급|지급계|합계/.test(raw)) return null;
  let base = raw;
  let fee = false;
  let special = '';
  const parts = raw.split(/[_/]/).map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    base = parts[0];
    const rest = parts.slice(1).join(' ');
    if (rest === '수') fee = true; else special = rest;
  } else {
    const up = raw.match(/^(.+?)(up|UP|업)$/);
    if (up) { base = up[1]; special = 'up'; }
  }
  const b = base.replace(/\s/g, '');
  const kakaoAny = /^카카오$|^kakao$/i.test(b);
  const mediaKey = kakaoAny ? '카카오키워드' : mediaKeyOf(b, b);
  if (mediaKey === '기타' && !/기타/.test(b)) return null;
  return { label: raw, mediaKey, fee, special, ...(kakaoAny ? { kakaoAny: true } : {}) };
}

/** 정산서 비고의 계정 예외: "네이버 유로옴므, 무병장수 수수료up 14%", "네이버 돌쇠네 10%", "페이스북 유로옴므 계정 1% 수수료율 적용" */
export function parseRemarkExceptions(text) {
  const s = clean(text).replace(/^\*\s*/, '');
  const m = s.match(/^(네이버|naver|glad|gfa|advoost|카카오모먼트|카카오키워드|카카오|구글|크리테오|페이스북|메타|meta)\s+(.+?)\s*(?:계정)?\s*(?:수수료\S*)?\s*(-?\d+(?:\.\d+)?)\s*%/i);
  if (!m) return [];
  const label = parsePayLabel(m[1]);
  if (!label) return [];
  const names = m[2].replace(/계정|수수료\S*/g, ' ').split(/[,，·]/).map(x => clean(x)).filter(x => x.length >= 2 && !/직접|운영|건$/.test(x));
  return names.map(name => ({ mediaKey: label.mediaKey, name, rate: Number(m[3]) }));
}

/** 이름 칸 "박윤선    (크레티즈)", "㈜아토모스", 시트 이름 "신진수(위드)" → 이름 후보들 */
export function nameAliases(...values) {
  const out = new Set();
  for (const v of values) {
    const s = clean(v);
    if (!s) continue;
    const inner = [...s.matchAll(/\(([^)]+)\)/g)].map(x => x[1]);
    const outer = s.replace(/\([^)]*\)/g, ' ');
    for (const n of [outer, ...inner, s]) { const q = squash(n); if (q.length >= 2) out.add(q); }
  }
  return [...out];
}
const sameName = (aliases, name) => {
  const q = squash(name);
  if (q.length < 2) return false;
  return aliases.some(a => a === q || (q.length >= 3 && a.startsWith(q)) || (a.length >= 3 && q.startsWith(a)));
};

function headerAt(rows, need, from = 0) {
  for (let i = from; i < rows.length; i += 1) {
    const cells = (rows[i] || []).map(c => clean(c).replace(/\s/g, ''));
    if (need.every(n => cells.includes(n))) return { at: i, idx: n => cells.indexOf(n), lastIdx: n => cells.lastIndexOf(n) };
  }
  return null;
}

/** 지급list 시트: 사업자 지급 / 개인 지급 이름 → 'business' | 'personal' */
function readPayList(rows) {
  const modes = [];
  let mode = '';
  for (const r of rows) {
    const line = (r || []).map(c => clean(c)).join(' ');
    if (/사업자\s*지급/.test(line)) { mode = 'business'; continue; }
    if (/개인\s*지급/.test(line)) { mode = 'personal'; continue; }
    if (!mode) continue;
    const cells = (r || []).map(c => clean(c));
    if (/^\d+$/.test(cells[0] || '') && cells[1]) modes.push({ name: cells[1], mode });
  }
  return modes;
}

/** 사람(영업 경로·지급받는 사람) 정산내역서 시트 하나 */
function readPersonSheet(tab, rows) {
  const head = headerAt(rows, ['지급구분', '지급기준']);
  if (!head) return null;
  const cLabel = head.idx('지급구분');
  const cRate = head.idx('지급기준');
  let name = '';
  const lines = [];
  const remarks = [];
  let i = head.at + 1;
  for (; i < rows.length; i += 1) {
    const r = rows[i] || [];
    const first = clean(r[0]);
    if (/상세내역/.test(r.map(c => clean(c)).join(' '))) break;
    if (!name && first && !/지급|공제|성명/.test(first)) name = first;
    const label = parsePayLabel(r[cLabel]);
    const rate = parsePercent(r[cRate]);
    if (label && rate !== null) lines.push({ ...label, rate });
    for (let j = cRate + 1; j < r.length; j += 1) {
      const t = clean(r[j]);
      if (/%/.test(t) && /[가-힣a-z]/i.test(t) && !/^(소득세|주민세)$/.test(clean(r[j - 1]))) remarks.push(t);
    }
  }
  const details = [];
  const dh = headerAt(rows, ['구분', '팀', '담당자', 'Account'], i);
  if (dh) {
    const c = { media: dh.idx('구분'), team: dh.idx('팀'), owner: dh.idx('담당자'), acct: dh.idx('Account'), acctName: dh.idx('AccountName') };
    for (const r of rows.slice(dh.at + 1)) {
      const media = clean(r?.[c.media]);
      const owner = clean(r?.[c.owner]);
      if (!media || !owner || /세금계산서|위임/.test(media)) { if (/세금계산서|위임/.test((r || []).map(x => clean(x)).join(' '))) break; continue; }
      // "Account"·"Account Name" 칸은 파일마다 이름과 아이디가 바뀌어 있어 숫자인 쪽을 계정 아이디로 봅니다.
      const a = clean(r[c.acct], 120);
      const b = c.acctName >= 0 ? clean(r[c.acctName], 120) : '';
      const isId = v => /^[\d-]{3,}$/.test(v);
      const [accountNo, accountName] = isId(b) && !isId(a) ? [b, a] : [a, b];
      details.push({
        media, mediaKey: mediaKeyOf(media, media), team: clean(r[c.team]), owner, ownerBase: clean(owner.split('/')[0]), ownerFee: /\/\s*수$/.test(owner),
        accountNo: isId(accountNo) ? accountNo : '', accountName,
      });
    }
  }
  if (!lines.length) return null;
  const exceptions = remarks.flatMap(parseRemarkExceptions);
  return { tab, name: name || tab, aliases: nameAliases(name, tab), lines, remarks, exceptions, details };
}

/**
 * 엑셀 시트들([{ name, rows }]) → { payModes: [{name, mode}], people: [정산내역서] }.
 * 송금list(계좌번호)는 읽지 않습니다.
 */
export function parsePayoutWorkbook(sheets) {
  const out = { payModes: [], people: [] };
  for (const s of sheets || []) {
    const tab = clean(s?.name, 60);
    const rows = Array.isArray(s?.rows) ? s.rows : [];
    if (/송금/.test(tab)) continue;
    if (/지급\s*list|지급리스트|지급목록/i.test(tab)) { out.payModes.push(...readPayList(rows)); continue; }
    const person = readPersonSheet(tab, rows);
    if (person) out.people.push(person);
  }
  return out;
}

const TEAM_KIND = { 재대행사: 'agency', 프리랜서: 'freelancer', 지원팀: 'internal' };
const KIND_LABEL = { agency: '대대행사', freelancer: '프리랜서', internal: '내부 영업자', unknown: '미분류' };
const sameGroup = (a, b) => a === b || (/^카카오/.test(a) && /^카카오/.test(b));

/**
 * 장부(영업 경로·계정)에 넣을 값 계획. 이미 값이 있는 칸은 건드리지 않습니다.
 * 돌려주는 값: {
 *   partners: [{ id, name, sheet, set: { kind?, payMode?, rates? }, filled: [글], kept: [글] }],
 *   entries: [{ id, label, sheet, set: { partnerRate?, commissionRecipient?, commissionMode?, commissionRate? }, filled, kept }],
 *   notes: [글]  // 못 맞춘 시트·계정
 * }
 */
export function planRateImport(parsed, partners = [], entries = []) {
  const notes = [];
  const modeOf = person => {
    const hit = parsed.payModes.find(p => sameName(person.aliases, p.name) || nameAliases(p.name).some(a => sameName(person.aliases, a)));
    return hit?.mode || '';
  };
  // 사람(담당자 이름) → 팀, 모든 시트의 상세내역에서
  const teamOf = new Map();
  for (const p of parsed.people) for (const d of p.details) if (d.team && !teamOf.has(squash(d.ownerBase))) teamOf.set(squash(d.ownerBase), d.team);

  const partnerPlans = new Map();
  const partnerPlan = p => {
    if (!partnerPlans.has(p.id)) partnerPlans.set(p.id, { id: p.id, name: p.name, sheet: '', set: {}, filled: [], kept: [], rates: { ...(p.rates || {}) } });
    return partnerPlans.get(p.id);
  };
  const entryPlans = new Map();
  const entryPlan = e => {
    if (!entryPlans.has(e.id)) entryPlans.set(e.id, { id: e.id, label: [e.media, e.advertiserName, e.accountNo].filter(Boolean).join(' · '), sheet: '', set: {}, filled: [], kept: [] });
    return entryPlans.get(e.id);
  };
  const entriesByAccount = acct => { const d = digits(acct); return d ? entries.filter(e => digits(e.accountNo) === d) : []; };
  const partnerOfName = name => partners.find(p => sameName(nameAliases(p.name), name) || sameName([squash(name)], p.name));

  // 1) 영업 경로 구분: 상세내역의 팀(재대행사·프리랜서·지원팀)
  for (const p of partners) {
    const team = [...teamOf.entries()].find(([n]) => sameName([n], p.name))?.[1];
    const kind = TEAM_KIND[team];
    if (!kind) continue;
    const plan = partnerPlan(p);
    if (!p.kind || p.kind === 'unknown') { plan.set.kind = kind; plan.filled.push(`구분 ${KIND_LABEL[kind]}`); }
    else if (p.kind !== kind) plan.kept.push(`구분은 ${KIND_LABEL[p.kind]} 그대로(파일은 ${team})`);
  }

  for (const person of parsed.people) {
    const partner = partners.find(p => sameName(person.aliases, p.name));
    const mode = modeOf(person);
    const ownRows = person.details.filter(d => sameName(person.aliases, d.ownerBase));
    const payeeRows = person.details.filter(d => !sameName(person.aliases, d.ownerBase));

    // 2) 영업 경로 수수료율 표(시트 사람이 장부의 영업 경로일 때)
    if (partner) {
      const plan = partnerPlan(partner);
      plan.sheet = person.tab;
      if (!partnerPlans.get(partner.id).set.kind && (!partner.kind || partner.kind === 'unknown') && !ownRows.length && mode) {
        const kind = mode === 'personal' ? 'freelancer' : 'agency';
        plan.set.kind = kind; plan.filled.push(`구분 ${KIND_LABEL[kind]}`);
      }
      if (mode) {
        if (!partner.payMode) { plan.set.payMode = mode; plan.filled.push(mode === 'business' ? '사업자 지급' : '개인 지급(3.3%)'); }
        else if (partner.payMode !== mode) plan.kept.push(`지급 방식은 ${partner.payMode === 'business' ? '사업자' : '개인'} 그대로`);
      }
      // 정산서의 "카카오"는 키워드·모먼트 둘 다(모먼트 줄이 따로 없을 때)
      const rateLines = person.lines.filter(l => !l.special).flatMap(l => (l.kakaoAny && !person.lines.some(x => x.mediaKey === '카카오모먼트' && x.fee === l.fee)
        ? [l, { ...l, mediaKey: '카카오모먼트' }] : [l]));
      for (const line of rateLines) {
        const field = line.fee ? 'feeRate' : 'rate';
        const cur = plan.rates[line.mediaKey]?.[field];
        const label = `${line.mediaKey}${line.fee ? ' 수수료 계정' : ''} ${line.rate}%`;
        if (cur === undefined || cur === null || cur === '') {
          plan.rates[line.mediaKey] = { ...(plan.rates[line.mediaKey] || {}), [field]: line.rate };
          plan.set.rates = plan.rates;
          plan.filled.push(label);
        } else if (Number(cur) !== line.rate) plan.kept.push(`${line.mediaKey}${line.fee ? ' 수수료 계정' : ''} ${cur}% 그대로(파일 ${line.rate}%)`);
      }
      // 3) 계정 예외 율: "네이버_돌쇠네 10%", 비고 "네이버 유로옴므, 무병장수 수수료up 14%"
      const special = [];
      for (const ex of [...person.lines.filter(l => l.special && l.special !== 'up').map(l => ({ mediaKey: l.mediaKey, name: l.special, rate: l.rate })), ...person.exceptions]) {
        if (!special.some(x => x.mediaKey === ex.mediaKey && squash(x.name) === squash(ex.name))) special.push(ex);
      }
      for (const ex of special) {
        const hits = entries.filter(e => String(e.partnerId) === String(partner.id) && sameGroup(mediaKeyOf(e.media), ex.mediaKey) && squash(e.advertiserName).includes(squash(ex.name)));
        if (!hits.length) { notes.push(`${person.tab}: ${ex.mediaKey} "${ex.name}" ${ex.rate}% 예외에 맞는 장부 계정이 없어요.`); continue; }
        for (const e of hits) {
          const ep = entryPlan(e);
          ep.sheet = person.tab;
          if (e.partnerRate === '' || e.partnerRate === null || e.partnerRate === undefined) { ep.set.partnerRate = ex.rate; ep.filled.push(`영업 경로 ${partner.name} 예외 ${ex.rate}%`); }
          else if (Number(e.partnerRate) !== ex.rate) ep.kept.push(`영업 경로 예외 ${e.partnerRate}% 그대로(파일 ${ex.rate}%)`);
        }
      }
    } else if (ownRows.length || !payeeRows.length) {
      notes.push(`${person.tab}: 장부 영업 경로에 "${person.name}"이(가) 없어 수수료율 표에는 넣지 않았어요.`);
    }

    // 4) 광고주 지급(다른 사람이 담당하는 계정에서 이 사람이 받는 수수료): 계정 아이디로 장부 계정을 찾아 받는 사람·율 채우기
    const known = entries.map(e => clean(e.commissionRecipient)).find(r => r && (sameName(person.aliases, r) || nameAliases(r).some(a => sameName(person.aliases, a))));
    const shortName = known || clean(person.name.replace(/\([^)]*\)/g, ' ')) || person.tab;
    for (const d of payeeRows) {
      const hits = entriesByAccount(d.accountNo).filter(e => sameGroup(mediaKeyOf(e.media), d.mediaKey));
      // "네이버_다방 7%"처럼 계정 이름이 붙은 줄이 있으면 그 계정엔 그 율
      const named = person.lines.find(l => l.special && l.special !== 'up' && sameGroup(l.mediaKey, d.mediaKey)
        && [d.accountName, ...hits.map(e => e.advertiserName)].some(n => squash(n).includes(squash(l.special))));
      const line = named || person.lines.find(l => !l.special && !l.fee && sameGroup(l.mediaKey, d.mediaKey)) || person.lines.find(l => !l.special && sameGroup(l.mediaKey, d.mediaKey));
      if (!hits.length) { notes.push(`${person.tab}: ${d.media} ${d.accountName || d.accountNo} 계정이 장부에 없어요.`); continue; }
      for (const e of hits) {
        const ep = entryPlan(e);
        if (ep.seen?.has(person.tab)) continue;
        (ep.seen ||= new Set()).add(person.tab);
        ep.sheet = person.tab;
        const recipient = clean(e.commissionRecipient);
        const isMe = recipient && (sameName(person.aliases, recipient) || nameAliases(recipient).some(a => sameName(person.aliases, a)));
        if (recipient && !isMe) {
          // 장부에 다른 사람이 적혀 있음: 내부 영업자(영업수당)면 이 사람이 따로 받는 것이라 율만 알려 줌
          const internal = partnerOfName(recipient)?.kind === 'internal' || teamOf.get(squash(recipient)) === '지원팀';
          ep.kept.push(internal
            ? `받는 사람 칸에 영업수당 ${recipient}이(가) 있어 ${shortName} ${line ? `${line.rate}%` : ''} 지급은 넣지 못했어요`
            : `받는 사람은 ${recipient} 그대로(파일은 ${shortName})`);
          continue;
        }
        if (!recipient) {
          ep.set.commissionRecipient = shortName;
          ep.filled.push(`받는 사람 ${shortName}`);
          if (!e.commissionMode || e.commissionMode === 'none') {
            ep.set.commissionMode = mode === 'business' ? 'business' : 'personal';
            ep.filled.push(mode === 'business' ? '사업자지급' : '개인지급');
          }
        }
        if (line) {
          if (e.commissionRate === '' || e.commissionRate === null || e.commissionRate === undefined) { ep.set.commissionRate = line.rate; ep.filled.push(`지급 수수료율 ${line.rate}%`); }
          else if (Number(e.commissionRate) !== line.rate) ep.kept.push(`지급 수수료율 ${e.commissionRate}% 그대로(파일 ${line.rate}%)`);
        }
      }
    }
  }
  const partnersOut = [...partnerPlans.values()].filter(p => p.filled.length || p.kept.length).map(({ rates, ...p }) => p);
  const entriesOut = [...entryPlans.values()].filter(e => e.filled.length || e.kept.length).map(({ seen, ...e }) => e);
  return { partners: partnersOut, entries: entriesOut, notes: [...new Set(notes)] };
}
