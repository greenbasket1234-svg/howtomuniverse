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

/** 홈페이지(www.howtom.co.kr)와 같은 색을 씁니다. 바깥 글꼴이나 스크립트는 불러오지 않습니다. */
const STYLE = `*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:#fff;color:#14131c;font:16px/1.75 system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
.in{max-width:860px;margin:0 auto;padding:0 40px}:focus-visible{outline:3px solid #4f45e4;outline-offset:3px;border-radius:6px}
.bar{position:sticky;top:0;z-index:2;background:#edeafb}.bar .in{display:flex;align-items:center;justify-content:space-between;height:64px}.bar img{display:block;width:118px;height:18px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:54px;padding:0 28px;border-radius:999px;background:#4f45e4;color:#fff;font-size:16.5px;font-weight:700;text-decoration:none}.btn.s{min-height:42px;padding:0 19px;font-size:14.5px;background:#14131c}.btn.w{background:#fff;color:#14131c}
.top{background:#edeafb;padding:44px 0 52px}.top p{margin:0;color:#4b4763;font-size:15.5px}.top .who{color:#4f45e4;font-weight:700;font-size:16px}h1{margin:8px 0 14px;font-size:42px;line-height:1.25;letter-spacing:-.03em;font-weight:800}
.doc{padding-top:44px;padding-bottom:64px}.doc>:first-child{margin-top:0}
.doc h2,.doc h3{margin:44px 0 14px;font-size:22px;line-height:1.4;letter-spacing:-.02em}.doc h4{margin:26px 0 8px;font-size:17px}.doc p{margin:0 0 15px}.doc a{color:#4338ca;text-underline-offset:2px}
.doc ul,.doc ol{margin:0 0 18px;padding-left:22px}.doc li{margin:6px 0}.d1{margin-left:18px}.d2{margin-left:36px}.d3{margin-left:54px}.doc .task{list-style:none;display:flex;gap:9px;margin-left:-20px}.task input{flex:none;width:17px;height:17px;margin:6px 0 0;accent-color:#4f45e4}
blockquote{margin:0 0 20px;padding:14px 18px;border-radius:14px;background:#fff7e0}hr{margin:28px 0;border:0;border-top:1px solid #e4e1f1}
.table{margin:0 0 20px;overflow-x:auto;border:1px solid #e4e1f1;border-radius:14px}table{width:100%;border-collapse:collapse;font-size:14.5px;line-height:1.55;font-variant-numeric:tabular-nums}th,td{padding:11px 14px;text-align:left;vertical-align:top;border-bottom:1px solid #ebe9f4;min-width:76px}th{background:#f6f5fc;font-size:13.5px;font-weight:600;color:#4b4763;white-space:nowrap}.num{text-align:right;white-space:nowrap}tbody tr:last-child td{border-bottom:0}
.uni{background:#14131c;color:#fff;padding:72px 0}.uni .in{display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}.uni h2{margin:0 0 16px;font-size:32px;line-height:1.3;letter-spacing:-.03em;font-weight:800}.uni p{margin:0 0 20px;color:#c9cbdb}.uni ul{list-style:none;margin:0 0 30px;padding:0}.uni li{padding:12px 0;border-top:1px solid #33313f;color:#c9cbdb;font-size:15px;line-height:1.6}.uni li strong{display:block;color:#fff;font-size:16px}
.go{display:flex;flex-wrap:wrap;gap:10px}.uni .note{margin:16px 0 0;font-size:14px;color:#a9abc0}
.demo{background:#fff;color:#14131c;border-radius:22px;overflow:hidden}.demo div{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:17px 20px;border-bottom:1px solid #ebe9f4}.demo strong{font-size:16.5px}.demo small{color:#5f6378;font-size:13px}.demo table{font-size:15px}.demo th{background:#fff;padding:10px 20px}.demo td{padding:13px 20px}.demo td:first-child{font-weight:700}.demo tr:last-child td{background:#edeafb;font-weight:700}
footer{background:#14131c;color:#a9abc0;font-size:13.5px}footer .in{padding-top:22px;padding-bottom:34px;border-top:1px solid #33313f}footer a{color:#c9cbdb}
.gone{display:grid;place-content:center;justify-items:center;text-align:center;min-height:100vh;padding:24px;background:#edeafb}.gone h1{font-size:24px}.gone img{margin-bottom:22px}.gone p{margin:0;color:#4b4763}
@media(max-width:760px){.in{padding-left:20px;padding-right:20px}.bar .in{height:58px}.bar img{width:105px;height:16px}.top{padding:26px 0 36px}h1{font-size:31px}.doc{padding-top:32px;padding-bottom:48px}.doc h2,.doc h3{font-size:20px;margin-top:36px}th,td{padding:10px 11px}.uni{padding:52px 0}.uni .in{grid-template-columns:1fr;gap:32px}.uni h2{font-size:27px}.go .btn{width:100%}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{.bar,.uni,footer{display:none}.top{background:none;padding:0}.table{overflow:visible}}`;

const WORDMARK = '<img src="/howtom-wordmark.png" alt="HOWTOM" width="223" height="34">';
/** 유니버스를 아직 쓰지 않는 사람에게 보이는 소개. 숫자는 홈페이지와 같은 예시이며 이 광고주의 실적이 아닙니다. */
const UNIVERSE = `<section class="uni" aria-labelledby="uni"><div class="in"><div><h2 id="uni">계획대로 가고 있는지<br>직접 확인해 보세요</h2>
<p>HOWTOM 유니버스 계정이 있으면 Meta·네이버·구글·카카오 광고를 한 화면에서 봅니다.</p>
<ul><li><strong>오늘 얼마 썼지?</strong>매체마다 로그인하지 않고 광고비와 성과를 한 번에 봅니다.</li><li><strong>어떤 소재가 잘 팔리지?</strong>소재 이미지와 광고비, ROAS를 나란히 봅니다.</li><li><strong>지난 보고서 어디 있지?</strong>확정된 보고서와 기획안이 계정에 남아 있습니다.</li></ul>
<div class="go"><a class="btn" href="/?signup=1">내 계정 신청하기</a><a class="btn w" href="/">로그인</a></div><p class="note">신청하면 하우투엠이 확인한 뒤 계정을 열어 드려요.</p></div>
<div class="demo" role="group" aria-label="유니버스 화면 예시"><div><strong>광고 성과 지표</strong><small>예시 데이터</small></div><table><thead><tr><th scope="col">매체</th><th scope="col" class="num">광고비</th><th scope="col" class="num">ROAS</th></tr></thead><tbody><tr><td>Meta</td><td class="num">₩3,120,000</td><td class="num">380%</td></tr><tr><td>네이버</td><td class="num">₩2,360,000</td><td class="num">320%</td></tr><tr><td>구글</td><td class="num">₩840,000</td><td class="num">226%</td></tr><tr><td>카카오</td><td class="num">₩360,000</td><td class="num">261%</td></tr><tr><td>합계</td><td class="num">₩6,680,000</td><td class="num">333%</td></tr></tbody></table></div></div></section>
<footer><div class="in">(주)하우투엠 · <a href="tel:031-755-8905">031-755-8905</a> · <a href="https://www.howtom.co.kr" target="_blank" rel="noopener">www.howtom.co.kr</a></div></footer>`;

const page = (head, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">${head}<link rel="icon" href="/favicon-universe.svg"><style>${STYLE}</style></head><body>${body}</body></html>`;

/** row: 공개 제목·본문·시각과 광고주 이름만 담은 DB 한 줄. origin은 미리보기 그림의 절대 주소에 씁니다. */
export function sharePlanPage(row, { origin, token }) {
  const title = esc(row.published_title);
  const about = esc(`${row.advertiser_name} 광고 운영 기획안`);
  const date = new Date(row.published_at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
  return page(`<title>${title}</title><meta name="description" content="${about}"><meta property="og:type" content="article"><meta property="og:site_name" content="HOWTOM"><meta property="og:title" content="${title}"><meta property="og:description" content="${about}"><meta property="og:url" content="${esc(`${origin}/plan/${token}`)}"><meta property="og:image" content="${esc(`${origin}/plan-share.png`)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`,
    `<div class="bar"><div class="in">${WORDMARK}<a class="btn s" href="#uni">유니버스 보기</a></div></div><main><header class="top"><div class="in"><p class="who">${about}</p><h1>${title}</h1><p>${esc(date)} · 하우투엠 작성</p></div></header><div class="in doc">${renderPlanHtml(row.published_content)}</div></main>${UNIVERSE}`);
}
export const shareGonePage = () => page('<title>볼 수 없는 기획안</title>', `<main class="gone">${WORDMARK}<h1>이 링크로는 기획안을 볼 수 없어요</h1><p>공유가 끝났거나 주소가 잘못됐어요. 담당자에게 새 링크를 요청해 주세요.</p></main>`);
