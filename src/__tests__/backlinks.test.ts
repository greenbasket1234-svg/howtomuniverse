import { describe, expect, it } from 'vitest';
import {
  normalizeUrl, hostKey, parseKeywords, normalizeJobInput, parseImages, planSchedule, pickAngle, sanitizeArticleHtml,
  countTargetLinks, ensureTargetLink, fillImagePlaceholders, pageHasTargetLink, wordpressApiBase, summarizePosts, disclosureHtml,
  BACKLINK_MAX_IMAGES,
} from '../../lib/backlinks.mjs';
import { universeMenuGroups } from '../data/universeMenu';

const CH = '11111111-1111-1111-1111-111111111111';
const CH2 = '22222222-2222-2222-2222-222222222222';

describe('주소·키워드 정리', () => {
  it('URL', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com');
    expect(normalizeUrl('https://www.Example.com/')).toBe('https://www.example.com');
    expect(normalizeUrl('https://a.com/p?x=1#h')).toBe('https://a.com/p?x=1');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('ftp://a.com')).toBeNull();
    expect(normalizeUrl('localhost')).toBeNull();
    expect(normalizeUrl('https://u:p@a.com')).toBeNull();
    expect(hostKey('https://www.A.com/x')).toBe('a.com');
  });
  it('키워드는 5개까지, 중복 제거', () => {
    expect(parseKeywords('부산 치과, 임플란트,,부산 치과\n a,b,c,d')).toEqual(['부산 치과', '임플란트', 'a', 'b', 'c']);
  });
  it('작업 신청 값', () => {
    expect(normalizeJobInput({ targetUrl: '', keywords: ['a'], channelIds: [CH] }).error).toBeTruthy();
    expect(normalizeJobInput({ targetUrl: 'a.com', keywords: [], channelIds: [CH] }).error).toBeTruthy();
    expect(normalizeJobInput({ targetUrl: 'a.com', keywords: ['a'], channelIds: ['x'] }).error).toBeTruthy();
    const ok = normalizeJobInput({ targetUrl: 'a.com', keywords: 'a,b', channelIds: [CH, CH], postsPerChannel: 9, intervalDays: 0 });
    expect(ok.value).toMatchObject({ targetUrl: 'https://a.com', keywords: ['a', 'b'], channelIds: [CH], postsPerChannel: 3, intervalDays: 1, requireReview: true, disclosure: true });
  });
});

describe('이미지', () => {
  const png = 'data:image/png;base64,' + Buffer.from('abc').toString('base64');
  it('형식이 맞는 것만, 최대 8장', () => {
    const list = [...Array(10)].map((_, i) => ({ name: `a${i}.png`, dataUrl: png }));
    expect(parseImages(list)).toHaveLength(BACKLINK_MAX_IMAGES);
    expect(parseImages([{ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }])).toHaveLength(0);
    expect(parseImages([{ dataUrl: 'data:image/jpeg;base64,' + Buffer.alloc(700_000).toString('base64') }])).toHaveLength(0);
  });
});

describe('발행 일정', () => {
  it('같은 채널은 간격만큼, 채널끼리는 엇갈려서', () => {
    const start = new Date('2026-12-18T03:00:00Z'); // 한국 12시
    const plan = planSchedule({ channelIds: [CH, CH2], postsPerChannel: 2, intervalDays: 3, start, random: () => 0 });
    expect(plan).toHaveLength(4);
    const a = plan.filter(p => p.channelId === CH).map(p => p.scheduledAt.getTime());
    expect(a[1] - a[0]).toBe(3 * 86_400_000);
    const b = plan.find(p => p.channelId === CH2 && p.seq === 0)!.scheduledAt.getTime();
    expect(b - a[0]).toBe(6 * 3_600_000);
  });
  it('한국 새벽에 걸리면 9시 이후로 미룸', () => {
    const start = new Date('2026-12-17T17:00:00Z'); // 한국 02시
    const [p] = planSchedule({ channelIds: [CH], postsPerChannel: 1, intervalDays: 1, start, random: () => 0 });
    expect(new Date(p.scheduledAt.getTime() + 9 * 3_600_000).getUTCHours()).toBe(9);
  });
  it('키워드·앵커·방향을 돌려씀', () => {
    const a = pickAngle(0, ['k1', 'k2'], '브랜드', 'https://a.com');
    const b = pickAngle(1, ['k1', 'k2'], '브랜드', 'https://a.com');
    expect(a.keyword).toBe('k1'); expect(b.keyword).toBe('k2');
    expect(a.anchor).not.toBe(b.anchor);
    expect(a.angle).not.toBe(b.angle);
  });
});

describe('본문 HTML', () => {
  it('허용 태그만 남김', () => {
    const out = sanitizeArticleHtml('<h2 class="x">제목</h2><script>alert(1)</script><p onclick="x()">본문 <a href="javascript:alert(1)">나쁜</a> <a href="https://a.com" target="_blank">좋은</a></p><iframe src="x"></iframe><div>틀</div>');
    expect(out).toBe('<h2>제목</h2><p>본문 <a>나쁜</a> <a href="https://a.com">좋은</a></p>틀');
  });
  it('광고주 링크 세기·빠지면 넣기', () => {
    const html = '<p><a href="https://www.a.com/x">a</a> <a href="https://b.com">b</a> <a href="https://shop.a.com">s</a></p>';
    expect(countTargetLinks(html, 'https://a.com')).toBe(2);
    expect(ensureTargetLink('<p>x</p>', 'https://a.com', '에이')).toContain('<a href="https://a.com">에이</a>');
    expect(ensureTargetLink(html, 'https://a.com', '에이')).toBe(html);
    expect(pageHasTargetLink('<html><a href=\'https://a.com/\'>x</a></html>', 'https://a.com')).toBe(true);
    expect(pageHasTargetLink('<html>a.com</html>', 'https://a.com')).toBe(false);
  });
  it('이미지 자리 채우기', () => {
    const out = fillImagePlaceholders('<p>{{IMAGE_1}}</p><p>본문</p>{{IMAGE_3}}', ['u1', 'u2'], '알트');
    expect(out).toContain('<figure><img src="u1" alt="알트"></figure><p>본문</p>');
    expect(out).not.toContain('IMAGE_3');
    expect(out.endsWith('<figure><img src="u2" alt="알트"></figure>')).toBe(true);
  });
  it('광고 표기', () => {
    expect(disclosureHtml('<b>')).toContain('[광고]');
    expect(disclosureHtml('<b>')).not.toContain('<b>');
  });
  it('워드프레스 API 주소', () => {
    expect(wordpressApiBase('blog.example.com/')).toBe('https://blog.example.com/wp-json/wp/v2');
    expect(wordpressApiBase('')).toBeNull();
  });
});

describe('진행 요약·메뉴', () => {
  it('요약', () => {
    const s = summarizePosts([{ status: 'published', link_status: 'ok' }, { status: 'review' }, { status: 'queued' }, { status: 'published', link_status: 'missing' }]);
    expect(s).toMatchObject({ total: 4, published: 2, review: 1, pending: 1, linkOk: 1, linkMissing: 1 });
  });
  it('플러스 서비스에 백링크 자동화 메뉴', () => {
    const plus = universeMenuGroups.find(g => g.key === 'plus')!;
    expect(plus.items.find(i => i.key === 'backlinks')?.path).toBe('/backlinks');
  });
});
