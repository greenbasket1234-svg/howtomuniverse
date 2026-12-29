/**
 * 사내 채팅 멘션 → 할 일 제안(AI 없이 규칙으로만, 비용 없음).
 * "땡큐파머스 대방어 셋팅해주세요 @윤지영" → 제목 '땡큐파머스 대방어 셋팅', 담당 윤지영, 마감 없음
 * 부탁하는 말이나 마감("까지")이 있을 때만 제안해요. 놓친 것은 메시지 메뉴 '할 일로 만들기'로 올리면 돼요.
 */
import { addDays, weekStart, weekdayOf } from '../calendar/calendarApi';

export type MentionTask = { title: string; note: string; assignees: string[]; dueOn: string | null; dueTime: string | null };

const MENTION_ALL = 'all';
const TITLE_MAX = 200;
const NOTE_MAX = 2000;
/** 이 시간 안에 보낸 메시지에만 제안해요(예전 대화에 카드가 줄줄이 뜨지 않게) */
export const SUGGEST_WINDOW_MS = 24 * 3600 * 1000;

const REQUEST_RE = /주세요|주십시오|주시[면겠길]|줘|부탁|바랍니다|바라요|하세요|해야|요망|까지/;
const UNTIL = '(?:\\s*(?:까지|안에|안으로|이내)(?:로|는)?)';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pad = (n: number) => String(n).padStart(2, '0');
const validDay = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

/** 월·일만 적은 날짜: 올해가 지났으면 내년(반년 안일 때만). 그보다 지난 날짜는 마감으로 보지 않아요. */
function monthDay(today: string, m: number, d: number) {
  const y = Number(today.slice(0, 4));
  const now = validDay(y, m, d);
  if (now && now >= today) return now;
  const next = validDay(y + 1, m, d);
  return next && next <= addDays(today, 183) ? next : null;
}

type Found = { index: number; length: number; value: string };

function findDate(text: string, today: string): Found | null {
  const rules: Array<[RegExp, (m: RegExpExecArray) => string | null]> = [
    [/(?:내일\s?)?모레/, () => addDays(today, 2)],
    [/내일|명일/, () => addDays(today, 1)],
    [/오늘|금일/, () => today],
    [/(\d{1,2})\s?월\s?(\d{1,2})\s?일/, m => monthDay(today, Number(m[1]), Number(m[2]))],
    // 1/5 는 '까지'가 붙을 때만(1/2 크기 같은 말과 헷갈리지 않게)
    [new RegExp(`(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?![\\d/])(?=[^\\n]{0,12}까지)`), m => monthDay(today, Number(m[1]), Number(m[2]))],
    [/(이번\s?주|금주|다음\s?주|차주)\s?([월화수목금토일])요일/, m => addDays(weekStart(today), (/다음|차주/.test(m[1]) ? 7 : 0) + '월화수목금토일'.indexOf(m[2]))],
    [/(?<!매주\s?)([월화수목금토일])요일/, m => addDays(today, ('일월화수목금토'.indexOf(m[1]) - weekdayOf(today) + 7) % 7)],
    [new RegExp(`(이번\\s?주|금주|다음\\s?주|차주)(?=${UNTIL})`), m => addDays(weekStart(today), (/다음|차주/.test(m[1]) ? 7 : 0) + 4)],
    [/(?<![\d월]\s?)(\d{1,2})일(?=\s?까지)/, m => {
      const y = Number(today.slice(0, 4)); const mo = Number(today.slice(5, 7)); const d = Number(m[1]);
      const now = validDay(y, mo, d);
      return now && now >= today ? now : validDay(mo === 12 ? y + 1 : y, mo === 12 ? 1 : mo + 1, d);
    }],
  ];
  for (const [re, toDay] of rules) {
    const hit = re.exec(text);
    if (!hit) continue;
    const value = toDay(hit);
    // 이미 지난 날(이번 주 월요일 등)은 마감으로 넣지 않아요.
    return value && value >= today ? { index: hit.index, length: hit[0].length, value } : null;
  }
  return null;
}

function findTime(text: string): Found | null {
  const hit = /(오전|오후|낮|저녁|밤)?\s?(\d{1,2})\s?시(?!간)(?:\s?(반|(\d{1,2})\s?분))?/.exec(text) || null;
  const colon = hit ? null : /(오전|오후)?\s?(?<!\d)(\d{1,2}):([0-5]\d)(?!\d)/.exec(text);
  const m = hit || colon;
  if (!m) return null;
  let h = Number(m[2]);
  const min = hit ? (hit[3] === '반' ? 30 : Number(hit[4] || 0)) : Number(colon![3]);
  const half = m[1] || '';
  if (h > 24 || min > 59) return null;
  if (half === '오전') { if (h === 12) h = 0; }
  else if (half) { if (h < 12) h += 12; }
  // 오전·오후를 안 적었으면 업무 시간으로 봐요: 1~7시는 오후
  else if (hit && h >= 1 && h <= 7) h += 12;
  if (h > 23) return null;
  return { index: m.index, length: m[0].length, value: `${pad(h)}:${pad(min)}` };
}

/** 글에서 마감을 찾아요. '~까지'로 적은 마감은 제목에서 빼고, '내일 미팅 자료'처럼 내용의 일부면 그대로 둬요. */
export function parseDue(text: string, today: string, nowTime: string): { dueOn: string | null; dueTime: string | null; rest: string } {
  const date = findDate(text, today);
  const time = findTime(text);
  // 시간만 적었으면 오늘. 이미 지난 시간이면 마감으로 보지 않아요.
  const dueOn = date?.value || (time && time.value > nowTime ? today : null);
  const dueTime = dueOn && time ? time.value : null;
  if (!dueOn) return { dueOn: null, dueTime: null, rest: text };
  const spans = [date, dueTime ? time : null].filter((x): x is Found => Boolean(x)).sort((a, b) => a.index - b.index);
  const start = spans[0].index;
  const last = spans[spans.length - 1];
  const end = last.index + last.length;
  // 날짜와 시간이 붙어 있고 바로 뒤에 '까지'가 올 때만 통째로 빼요. (괄호 요일 '1/5(화)까지'도)
  const gapOk = spans.length < 2 || /^\s*(?:\([월화수목금토일]\))?\s*$/.test(text.slice(spans[0].index + spans[0].length, last.index));
  const tail = new RegExp(`^\\s*(?:\\([월화수목금토일]\\))?${UNTIL}`).exec(text.slice(end));
  if (!gapOk || !tail) return { dueOn, dueTime, rest: text };
  return { dueOn, dueTime, rest: `${text.slice(0, start)} ${text.slice(end + tail[0].length)}` };
}

/** 끝의 인사·부탁 말을 빼서 제목답게: '대방어 셋팅해주세요' → '대방어 셋팅' */
export function tidyTitle(line: string) {
  let s = line.replace(/\s+/g, ' ').trim();
  const trimEnd = (v: string) => v.replace(/[\s.,!~^ㅎㅋㅠ]+$/, '');
  s = trimEnd(trimEnd(s).replace(/\s*(?:감사합니다|감사해요|고맙습니다|고마워요?)$/, ''));
  s = s.replace(/^[\s,.:·-]+/, '');
  const cut = trimEnd(s.replace(/\s*(?:좀\s?)?(?:을|를)?\s*(?:(?:진행\s?)?부탁\s?(?:드려요|드립니다|드릴게요|드리겠습니다|해요|합니다)?|(?:해|하여)\s?(?:주세요|주십시오|줘요?|주시기\s?바랍니다)|바랍니다)$/, ''));
  // '정해주세요'처럼 줄이면 뜻이 사라지는 말은 그대로 둬요.
  const lastWord = cut.split(' ').pop() || '';
  return lastWord.length >= 2 ? cut : s;
}

/**
 * 이 메시지로 할 일을 제안할까. 제안할 게 없으면 null.
 * members: 지금 이 방 사람. mentions: 서버가 찾은 부른 사람(user_key). @전체만 있으면 담당자를 정할 수 없어 제안하지 않아요.
 */
export function mentionTaskFrom({ body, mentions, members, createdAt }: { body: string; mentions?: string[]; members: Array<{ key: string; name: string }>; createdAt: string | null }): MentionTask | null {
  const people = (mentions || []).filter(k => k !== MENTION_ALL).map(k => members.find(m => m.key === k)).filter((m): m is { key: string; name: string } => Boolean(m?.name));
  if (!people.length || !createdAt) return null;
  const kst = new Date(new Date(createdAt).getTime() + 9 * 3600 * 1000).toISOString();
  const names = [...people.map(p => p.name), '전체'].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  const text = body.replace(new RegExp(`@(?:${names})(?:\\s?(?:대표|이사|실장|부장|차장|팀장|과장|대리|주임|매니저|사원)?님|\\s?씨(?=[\\s,.]|$))?(?:께서|한테|에게|께)?`, 'g'), ' ');
  if (!REQUEST_RE.test(text)) return null;
  const { dueOn, dueTime, rest } = parseDue(text, kst.slice(0, 10), kst.slice(11, 16));
  const lines = rest.split('\n').map(tidyTitle).filter(Boolean);
  if (!lines.length) return null;
  const title = lines[0].slice(0, TITLE_MAX);
  const original = body.trim();
  const note = lines.length > 1 || lines[0].length > TITLE_MAX ? original.slice(0, NOTE_MAX) : '';
  return { title, note, assignees: people.map(p => p.key), dueOn, dueTime };
}

// '안 할래요'를 누른 메시지는 이 기기에 기억해 다시 묻지 않아요.
const DISMISS_KEY = 'hchat_task_suggest_off';
export function dismissedSuggestions(): string[] {
  try { const v = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
export function dismissSuggestion(id: string): string[] {
  const next = [...dismissedSuggestions().filter(x => x !== id), id].slice(-200);
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* 저장이 막힌 브라우저: 이번 화면에서만 숨겨요 */ }
  return next;
}
