// 결과를 카톡 등에 공유할 때 보이는 그림(1200x630 JPG)을 그립니다. 글자는 fonts/의 IBM Plex Sans KR(OFL)을 씁니다.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GlobalFonts, createCanvas, loadImage } from '@napi-rs/canvas';
import { CAR_IMAGES } from './public/car-images.js';
import { estimate, quote } from './public/catalog.js';
import { condLabel, iga, kmText, manwon, verdict } from './public/result.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
for (const w of [500, 700]) for (const s of ['latin', 'korean']) GlobalFonts.registerFromPath(path.join(dir, 'fonts', `ibm-plex-sans-kr-${s}-${w}-normal.woff2`), `${s}${w}`);
const font = (size, w = 700) => `${size}px latin${w}, korean${w}`;
const LIME = '#b7f04a'; const SOFT = '#c3c9d4';

async function carPicture(key) {
  const src = CAR_IMAGES[key]; if (!src) return null;
  return loadImage(Buffer.from((await readFile(path.join(dir, 'public', `${src}.b64`), 'utf8')).replace(/\s/g, ''), 'base64'));
}

export async function drawCard({ mode, picks, cond }) {
  const canvas = createCanvas(1200, 630); const x = canvas.getContext('2d');
  /** 폭을 넘으면 글자를 줄여 한 줄로 씁니다. 쓴 폭을 돌려줍니다. */
  const text = (str, left, y, { size, w = 700, color = '#fff', max = 1080, align = 'left' }) => {
    let s = size; x.font = font(s, w); while (x.measureText(str).width > max && s > 16) x.font = font(--s, w);
    x.fillStyle = color; x.textAlign = align; x.fillText(str, left, y); return x.measureText(str).width;
  };
  const box = (left, top, w, h, r, color) => { x.fillStyle = color; x.beginPath(); x.roundRect(left, top, w, h, r); x.fill(); };
  const car = (img, left, top, w) => {
    const h = w * img.height / img.width; x.save(); x.shadowColor = LIME; x.shadowBlur = 40; x.strokeStyle = LIME; x.lineWidth = 3;
    x.beginPath(); x.ellipse(left + w / 2, top + h * 0.87, w * 0.52, h * 0.17, 0, 0, Math.PI * 2); x.fillStyle = '#b7f04a22'; x.fill(); x.stroke(); x.restore();
    x.drawImage(img, left, top, w, h);
  };
  x.fillStyle = '#090b0f'; x.fillRect(0, 0, 1200, 630);
  const glow = x.createRadialGradient(1200, 0, 0, 1200, 0, 760); glow.addColorStop(0, '#2f5a10'); glow.addColorStop(1, '#2f5a1000');
  x.fillStyle = glow; x.fillRect(0, 0, 1200, 630);

  const pill = mode === 'compare' ? `연 ${kmText(cond.km)} 타면` : 'AI가 고른 차';
  x.font = font(30); box(56, 48, x.measureText(pill).width + 48, 54, 27, LIME); text(pill, 80, 86, { size: 30, color: '#111827' });
  if (mode === 'compare') {
    const v = verdict(picks.map(p => p.selection), cond); const [a, b] = v.rows; const shown = v.rows.slice(0, 3);
    const img = await carPicture(a.selection.car); if (img) car(img, 724, 66, 430);
    const width = img ? 640 : 1080;
    text(v.tie ? `${v.label(a)}, ${v.label(b)}` : `${v.car ? `${v.car} ` : ''}${iga(v.label(a))}`, 56, 182, { size: 62, color: LIME, max: width });
    text(v.tie ? '부담이 거의 같아요' : `${v.rows.length > 2 ? '2위보다 ' : ''}월 ${manwon(v.gap)} 덜 들어요`, 56, 260, { size: 62, max: width });
    // 결론 문장은 길어서 쉼표에서 두 줄로 나눕니다.
    v.line.split(/(?<=,) /).slice(0, 2).forEach((l, i) => text(l, 56, 316 + i * 38, { size: 27, w: 500, color: SOFT, max: width }));
    const max = v.rows.at(-1).total; const [top, step] = shown.length > 2 ? [388, 52] : [404, 72];
    shown.forEach((r, i) => {
      const y = top + i * step;
      text(v.label(r), 56, y + 30, { size: 29, max: 270 });
      const full = 600 * r.total / max; const rent = 600 * (r.rent + r.upfront) / max;
      box(346, y + 4, full, 34, 10, i ? '#a78bfa' : LIME); box(346, y + 4, rent, 34, 10, '#e9ecf2');
      text(manwon(r.total), 1144, y + 32, { size: 33, color: i ? '#fff' : LIME, align: 'right', max: 180 });
    });
    text(a.fuel ? '흰색 월 렌트료, 색칠한 끝부분 월 연료비' : '월 렌트료', 1144, 594, { size: 22, w: 500, color: '#aab1bf', align: 'right' });
  } else {
    text(picks.length > 1 ? `이 ${picks.length}대가 잘 맞아요` : '이 차가 잘 맞아요', 56, 178, { size: 58 });
    text(`${condLabel(cond)} 예상 월 납입금`, 56, 226, { size: 28, w: 500, color: SOFT });
    const cell = 1088 / picks.length; const w = Math.min(cell - 40, 400);
    for (const [i, p] of picks.entries()) {
      const q = quote(p.selection); const center = 56 + cell * (i + 0.5); const img = await carPicture(p.selection.car);
      if (img) car(img, center - w / 2, 440 - w * 0.5625, w);
      text(q.car, center, 492, { size: 32, align: 'center', max: cell - 20 });
      text(manwon(estimate(q.sum, cond).monthly), center, 540, { size: 40, color: LIME, align: 'center', max: cell - 20 });
    }
  }
  text('하우투카 car.howtom.co.kr', 56, 594, { size: 24, color: '#fff' });
  text('비교용 추정치예요', 384, 594, { size: 22, w: 500, color: '#aab1bf' });
  return canvas.encode('jpeg', 88);
}
