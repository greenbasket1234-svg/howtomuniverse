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

/** 유니버스 앱(src/styles/app-shell.css)과 같은 색·카드 모양을 씁니다. 바깥 글꼴이나 스크립트는 불러오지 않습니다. */
const STYLE = `*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#111827;font:15.5px/1.75 "Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,system-ui,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
.in{max-width:920px;margin:0 auto;padding:0 24px}:focus-visible{outline:2px solid #4f45e4;outline-offset:2px;border-radius:6px}
.bar{position:sticky;top:0;z-index:3;background:#0a0b10}.bar .in{display:flex;align-items:center;justify-content:space-between;gap:12px;height:60px}.bar :focus-visible{outline-color:#b3aeff}
.brand{display:flex;align-items:center;gap:7px;color:#b3aeff;font-size:17px;font-weight:600;line-height:1}.brand img{display:block;width:98px;height:15px}.bar .brand img{filter:brightness(0) invert(1)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:0 24px;border-radius:10px;background:#4f45e4;color:#fff;font-size:16px;font-weight:600;text-decoration:none;white-space:nowrap}.btn.s{min-height:40px;padding:0 15px;font-size:14px}
.top{padding-top:32px;padding-bottom:20px}.top p{margin:0;color:#6b7280;font-size:14px}.top .who{color:#4338ca;font-weight:600}h1{margin:4px 0 6px;font-size:28px;line-height:1.35;letter-spacing:-.02em;font-weight:700}
.card{margin:0 0 14px;padding:24px 26px;background:#fff;border:1px solid #e5e7eb;border-radius:12px}.card>:first-child{margin-top:0}.card>:last-child{margin-bottom:0}
.card h2,.card h3{margin:0 0 14px;font-size:18px;line-height:1.45;letter-spacing:-.01em;font-weight:700}.card h4{margin:24px 0 8px;font-size:16px}.card p{margin:0 0 14px}.card a{color:#4338ca;text-underline-offset:2px}
.card ul,.card ol{margin:0 0 16px;padding-left:20px}.card li{margin:5px 0}.card li::marker{color:#9ca3af}.d1{margin-left:18px}.d2{margin-left:36px}.d3{margin-left:54px}.card .task{list-style:none;display:flex;gap:9px;margin-left:-18px}.task input{flex:none;width:16px;height:16px;margin:6px 0 0;accent-color:#4f45e4}
blockquote{margin:0 0 16px;padding:12px 16px;border-radius:10px;background:#fffbeb}hr{margin:24px 0;border:0;border-top:1px solid #e5e7eb}
.table{margin:0 0 16px;overflow-x:auto;border:1px solid #e5e7eb;border-radius:10px}table{width:100%;border-collapse:separate;border-spacing:0;font-size:14px;line-height:1.55;font-variant-numeric:tabular-nums}th,td{padding:10px 13px;text-align:left;vertical-align:top;border-bottom:1px solid #f0f1f3;min-width:76px;background:#fff}th{background:#f8f9fc;font-size:13px;font-weight:600;color:#4b5563;white-space:nowrap}.num{text-align:right;white-space:nowrap}tbody tr:last-child td{border-bottom:0}
th:first-child,td:first-child{position:sticky;left:0;z-index:1}tbody td:first-child{font-weight:600}
.uni{display:flex;align-items:center;justify-content:space-between;gap:28px;margin:26px 0 0;padding:30px 32px;border-radius:12px;background:#0a0b10;color:#fff}.uni h2{margin:0 0 6px;font-size:21px;line-height:1.4;letter-spacing:-.02em;font-weight:700}.uni p{margin:0;color:#c9cbdb}.uni .go{flex:none;display:grid;gap:10px;text-align:center}.uni .go a:not(.btn){color:#c9cbdb;font-size:14px;text-underline-offset:3px;padding:4px}.uni :focus-visible{outline-color:#b3aeff}
footer.in{padding-top:22px;padding-bottom:36px;color:#6b7280;font-size:13px}footer a{color:#4b5563}
.gone{display:grid;place-content:center;justify-items:center;text-align:center;min-height:100vh;padding:24px}.gone h1{margin-top:22px;font-size:22px}.gone p{margin:0;color:#4b5563}
@media(max-width:700px){.in{padding-left:16px;padding-right:16px}.bar .in{height:56px}.top{padding-top:24px;padding-bottom:16px}h1{font-size:24px}.card{padding:20px 16px;margin-bottom:12px}th,td{padding:9px 10px;font-size:13.5px}.uni{display:block;padding:26px 20px}.uni .go{margin-top:20px}}
@media print{.bar,.uni,footer{display:none}body{background:none}.card{border:0;padding:0}.table{overflow:visible}}`;

const WORDMARK = '<span class="brand"><img src="/howtom-wordmark.png" alt="HOWTOM" width="223" height="34">Universe</span>';
/** 계정이 있으면 로그인 뒤 운영 기획안 화면으로, 없으면 가입 신청 화면으로 갑니다. */
const UNIVERSE = `<section class="uni" aria-labelledby="uni"><div><h2 id="uni">광고 성과는 유니버스에서 확인하세요</h2><p>Meta·네이버·구글·카카오 광고비와 매출, 보고서를 한곳에서 볼 수 있어요.</p></div><div class="go"><a class="btn" href="/ad-plans">유니버스에서 확인하기</a><a href="/?signup=1">아직 계정이 없다면 신청하기</a></div></section></main>
<footer class="in">(주)하우투엠 · <a href="tel:031-755-8905">031-755-8905</a> · <a href="https://www.howtom.co.kr" target="_blank" rel="noopener">www.howtom.co.kr</a></footer>`;

/** 큰 제목마다 카드 하나로 나눕니다. 본문 글자는 이미 바뀌어 있어 태그로 시작하는 줄은 여기서 만든 것뿐입니다. */
const cards = html => html.split(/^(?=<h2>)/m.test(html) ? /\n(?=<h2>)/ : /\n(?=<h3>)/).filter(Boolean).map(part => `<section class="card">${part}</section>`).join('');

const page = (head, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">${head}<link rel="icon" href="/favicon-universe.svg"><style>${STYLE}</style></head><body>${body}</body></html>`;

/** row: 공개 제목·본문·시각과 광고주 이름만 담은 DB 한 줄. origin은 미리보기 그림의 절대 주소에 씁니다. */
export function sharePlanPage(row, { origin, token }) {
  const title = esc(row.published_title);
  const about = esc(`${row.advertiser_name} 광고 운영 기획안`);
  const date = new Date(row.published_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
  return page(`<title>${title}</title><meta name="description" content="${about}"><meta property="og:type" content="article"><meta property="og:site_name" content="HOWTOM"><meta property="og:title" content="${title}"><meta property="og:description" content="${about}"><meta property="og:url" content="${esc(`${origin}/plan/${token}`)}"><meta property="og:image" content="${esc(`${origin}/plan-share.png`)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`,
    `<div class="bar"><div class="in">${WORDMARK}<a class="btn s" href="/">유니버스 바로가기</a></div></div><main class="in"><header class="top"><p class="who">${about}</p><h1>${title}</h1><p>${esc(date)} · 하우투엠 작성</p></header>${cards(renderPlanHtml(row.published_content))}${UNIVERSE}`);
}
export const shareGonePage = () => page('<title>볼 수 없는 기획안</title>', `<main class="gone">${WORDMARK}<h1>이 링크로는 기획안을 볼 수 없어요</h1><p>공유가 끝났거나 주소가 잘못됐어요. 담당자에게 새 링크를 요청해 주세요.</p></main>`);
