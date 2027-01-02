/**
 * adPlanShare.mjs – 운영 기획안 공유 링크: 로그인 없이 보는 페이지(/plan/<토큰>)
 *
 * - 공개한 제목·본문만 보입니다. 수정 중인 내용, 내부 메모, 직원 이름은 넣지 않습니다.
 * - 주소를 아는 사람은 누구나 볼 수 있으므로 토큰을 길게 만들고, 검색엔진에는 잡히지 않게 합니다.
 * - 카카오톡은 자바스크립트를 실행하지 않고 제목을 읽으므로, 서버가 제목을 넣은 HTML을 바로 만듭니다.
 */
import crypto from 'node:crypto';
import { parsePlan } from './planMarkdown.mjs';

export const SHARE_PATH = /^\/plan\/([A-Za-z0-9_-]{32})\/?$/;
export const newShareToken = () => crypto.randomBytes(24).toString('base64url');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inline = parts => parts.map(p => {
  const text = p.href ? `<a href="${esc(p.href)}" target="_blank" rel="noopener noreferrer">${esc(p.text)}</a>` : esc(p.text);
  return p.bold ? `<strong>${text}</strong>` : text;
}).join('');
const lines = list => list.map(inline).join('<br>');

/** 본문을 HTML로 그립니다. 글자는 모두 esc를 거치므로 본문에 태그가 있어도 실행되지 않습니다. */
export function renderPlanHtml(content) {
  return parsePlan(content || '').map(b => {
    if (b.type === 'heading') { const tag = ['h2', 'h3', 'h4'][b.level - 1]; return `<${tag}>${inline(b.text)}</${tag}>`; }
    if (b.type === 'paragraph') return `<p>${lines(b.lines)}</p>`;
    if (b.type === 'quote') return `<blockquote>${lines(b.lines)}</blockquote>`;
    if (b.type === 'rule') return '<hr>';
    if (b.type === 'list') {
      const tag = b.ordered ? 'ol' : 'ul';
      return `<${tag}>${b.items.map(i => `<li class="d${i.depth}${i.checked === undefined ? '' : ' task'}">${i.checked === undefined ? '' : `<input type="checkbox" disabled${i.checked ? ' checked' : ''} aria-label="${i.checked ? '끝난 일' : '할 일'}">`}<span>${inline(i.text)}</span></li>`).join('')}</${tag}>`;
    }
    const num = c => (b.numeric[c] ? ' class="num"' : '');
    return `<div class="table" tabindex="0" role="region" aria-label="기획안 표"><table><thead><tr>${b.head.map((c, i) => `<th scope="col"${num(i)}>${inline(c)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map((c, i) => `<td${num(i)}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }).join('\n');
}

export const SHARE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
};

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#f4f5f8;color:#16181d;font:16px/1.75 system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
main{max-width:860px;margin:0 auto;padding:36px 40px 48px;background:#fff;min-height:100vh}header{margin-bottom:26px;padding-bottom:20px;border-bottom:1px solid #e3e6ec}header p{margin:0;font-size:14px;color:#5b6270}h1{margin:4px 0 6px;font-size:26px;line-height:1.35}
h2{margin:36px 0 12px;font-size:21px;line-height:1.4}h3{margin:36px 0 12px;font-size:19px;line-height:1.4}h4{margin:24px 0 8px;font-size:16.5px}p{margin:0 0 15px}a{color:#4338ca;text-underline-offset:2px}
ul,ol{margin:0 0 18px;padding-left:22px}li{margin:6px 0}.d1{margin-left:18px}.d2{margin-left:36px}.d3{margin-left:54px}.task{list-style:none;display:flex;gap:9px;margin-left:-20px}.task input{flex:none;width:16px;height:16px;margin:7px 0 0}
blockquote{margin:0 0 20px;padding:13px 16px;border-radius:10px;background:#fffbeb}hr{margin:28px 0;border:0;border-top:1px solid #e3e6ec}
.table{margin:0 0 20px;overflow-x:auto;border:1px solid #e3e6ec;border-radius:10px}table{width:100%;border-collapse:collapse;font-size:14.5px;line-height:1.55;font-variant-numeric:tabular-nums}th,td{padding:10px 13px;text-align:left;vertical-align:top;border-bottom:1px solid #e3e6ec;min-width:76px}th{background:#f8f9fc;font-size:13.5px;font-weight:600;color:#4b5160;white-space:nowrap}.num{text-align:right;white-space:nowrap}tbody tr:last-child td{border-bottom:0}:focus-visible{outline:2px solid #4338ca;outline-offset:2px}
.gone{display:grid;place-content:center;text-align:center;min-height:100vh}.gone h1{font-size:21px}
@media(max-width:640px){main{padding:24px 18px 40px}h1{font-size:22px}h2,h3{font-size:18.5px;margin-top:30px}th,td{padding:9px 10px}}
@media print{body{background:#fff}main{padding:0}.table{overflow:visible}}`;

const page = (head, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">${head}<link rel="icon" href="/favicon-universe.svg"><style>${STYLE}</style></head><body>${body}</body></html>`;

/** row: 공개 제목·본문·시각과 광고주 이름만 담은 DB 한 줄. origin은 미리보기 그림의 절대 주소에 씁니다. */
export function sharePlanPage(row, { origin, token }) {
  const title = esc(row.published_title);
  const about = esc(`${row.advertiser_name} 광고 운영 기획안`);
  const date = new Date(row.published_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
  return page(`<title>${title}</title><meta name="description" content="${about}"><meta property="og:type" content="article"><meta property="og:site_name" content="HOWTOM"><meta property="og:title" content="${title}"><meta property="og:description" content="${about}"><meta property="og:url" content="${esc(`${origin}/plan/${token}`)}"><meta property="og:image" content="${esc(`${origin}/app-icon-512.png`)}"><meta property="og:image:width" content="512"><meta property="og:image:height" content="512">`,
    `<main><header><p>${about}</p><h1>${title}</h1><p>HOWTOM · ${esc(date)}</p></header>${renderPlanHtml(row.published_content)}</main>`);
}
export const shareGonePage = () => page('<title>볼 수 없는 기획안</title>', '<main class="gone"><h1>이 링크로는 기획안을 볼 수 없어요</h1><p>공유가 끝났거나 주소가 잘못됐어요. 담당자에게 새 링크를 요청해 주세요.</p></main>');
