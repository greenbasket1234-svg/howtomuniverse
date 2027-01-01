/**
 * 운영 기획안 본문(마크다운)을 화면 조각으로 바꿉니다. HTML로 만들지 않고 글자 그대로 React가 그리게 해서,
 * 본문에 태그나 스크립트가 들어 있어도 실행되지 않습니다.
 */
export type PlanInline = { text: string; bold?: boolean; href?: string };
export type PlanListItem = { text: PlanInline[]; checked?: boolean; depth: number };
export type PlanBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: PlanInline[] }
  | { type: 'paragraph'; lines: PlanInline[][] }
  | { type: 'quote'; lines: PlanInline[][] }
  | { type: 'list'; ordered: boolean; items: PlanListItem[] }
  | { type: 'table'; head: PlanInline[][]; rows: PlanInline[][][]; numeric: boolean[] }
  | { type: 'rule' };

const unescape = (s: string) => s.replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1');

/** 굵게(**)와 링크만 읽습니다. 링크는 http(s)만 허용하고, 그 밖의 주소는 글자만 남깁니다. */
export function parseInline(source: string): PlanInline[] {
  const out: PlanInline[] = [];
  const pattern = /(?<!\\)\*\*(.+?)(?<!\\)\*\*|(?<!\\)\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const m of source.matchAll(pattern)) {
    if (m.index > at) out.push({ text: unescape(source.slice(at, m.index)) });
    if (m[1] !== undefined) out.push(...parseInline(m[1]).map(part => ({ ...part, bold: true })));
    else out.push(/^https?:\/\//i.test(m[3]) ? { text: unescape(m[2]), href: m[3] } : { text: unescape(m[2]) });
    at = m.index + m[0].length;
  }
  if (at < source.length) out.push({ text: unescape(source.slice(at)) });
  return out;
}

const splitRow = (line: string) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim());
const isDivider = (line: string | undefined) => Boolean(line && line.includes('-') && line.includes('|') && splitRow(line).every(cell => /^:?-+:?$/.test(cell)));
const LIST = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** 금액·비율·배수처럼 숫자로 시작하는 짧은 칸. 이런 칸이 모인 열은 오른쪽으로 맞춥니다. */
const NUMERIC = /^(?:약\s*)?[₩+-]?\d[\d,.]*\s*(?:%|원|배|개|건|억.*|만.*)?(?:\s*\(.*\))?$/;
const plain = (parts: PlanInline[]) => parts.map(p => p.text).join('').trim();

export function parsePlan(source: string): PlanBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: PlanBlock[] = [];
  let i = 0;
  const startsBlock = (n: number) => HEADING.test(lines[n]) || LIST.test(lines[n]) || /^\s*>/.test(lines[n]) || RULE.test(lines[n]) || (lines[n].includes('|') && isDivider(lines[n + 1]));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    const heading = line.match(HEADING);
    if (heading) { blocks.push({ type: 'heading', level: Math.min(heading[1].length, 3) as 1 | 2 | 3, text: parseInline(heading[2]) }); i += 1; continue; }
    if (RULE.test(line)) { blocks.push({ type: 'rule' }); i += 1; continue; }
    if (line.includes('|') && isDivider(lines[i + 1])) {
      const head = splitRow(line).map(parseInline);
      const rows: PlanInline[][][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i += 1) {
        const cells = splitRow(lines[i]);
        rows.push(head.map((_, c) => parseInline(cells[c] ?? '')));
      }
      const numeric = head.map((_, c) => {
        const filled = rows.map(row => plain(row[c])).filter(cell => cell && cell !== '-');
        return c > 0 && filled.length > 0 && filled.filter(cell => NUMERIC.test(cell)).length > filled.length / 2;
      });
      blocks.push({ type: 'table', head, rows, numeric });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: PlanInline[][] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i += 1) { const t = lines[i].replace(/^\s*>\s?/, ''); if (t.trim()) quote.push(parseInline(t)); }
      blocks.push({ type: 'quote', lines: quote });
      continue;
    }
    const first = line.match(LIST);
    if (first) {
      const ordered = first[3] !== undefined;
      const items: PlanListItem[] = [];
      for (; i < lines.length; i += 1) {
        // 항목 사이 빈 줄은 넘기고, 다음 항목이 이어지면 같은 목록으로 봅니다.
        if (!lines[i].trim()) { if (lines[i + 1]?.match(LIST)) continue; break; }
        const m = lines[i].match(LIST);
        if (!m) { if (/^\s+/.test(lines[i]) && items.length) { items[items.length - 1].text.push({ text: ' ' }, ...parseInline(lines[i].trim())); continue; } break; }
        const depth = Math.min(Math.floor(m[1].replace(/\t/g, '    ').length / 2), 3);
        if (depth === 0 && (m[3] !== undefined) !== ordered) break;
        const task = m[4].match(/^\[([ xX])\]\s+(.*)$/);
        items.push({ text: parseInline(task ? task[2] : m[4]), depth, ...(task ? { checked: task[1] !== ' ' } : {}) });
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const para: PlanInline[][] = [parseInline(line.trim())];
    for (i += 1; i < lines.length && lines[i].trim() && !startsBlock(i); i += 1) para.push(parseInline(lines[i].trim()));
    blocks.push({ type: 'paragraph', lines: para });
  }
  return blocks;
}
