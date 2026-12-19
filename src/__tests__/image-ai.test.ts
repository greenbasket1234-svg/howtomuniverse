import { describe, expect, it } from 'vitest';
import {
  buildFluxPrompt, cloudflareErrorMessage, cloudflareImageConfig, generateCloudflareImage,
  resolveImageProvider, CLOUDFLARE_FLUX_MODEL, CLOUDFLARE_TRANSLATE_MODEL,
} from '../../lib/imageAi.mjs';

type Call = { url: string; body: any };
function fakeFetch(handler: (url: string, body: any) => { status: number; json: any }) {
  const calls: Call[] = [];
  const impl = async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const r = handler(url, body);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json } as any;
  };
  return { impl, calls };
}
const config = cloudflareImageConfig({ CLOUDFLARE_ACCOUNT_ID: 'acc1', CLOUDFLARE_AI_TOKEN: 'tok' });

describe('이미지 제작 연결 고르기', () => {
  it('Cloudflare 값이 있으면 무료 연결이 우선이에요', () => {
    expect(resolveImageProvider({ CLOUDFLARE_ACCOUNT_ID: 'a', CLOUDFLARE_AI_TOKEN: 't', IMAGE_AI_PROVIDER: 'openai', IMAGE_AI_API_KEY: 'k' })).toBe('cloudflare');
    expect(resolveImageProvider({ CLOUDFLARE_ACCOUNT_ID: 'a', CLOUDFLARE_API_TOKEN: 't' })).toBe('cloudflare');
  });
  it('모델을 비워 둔 OpenAI(예전 dall-e-3)는 연결 안 됨으로 봐요', () => {
    expect(resolveImageProvider({ IMAGE_AI_PROVIDER: 'openai', IMAGE_AI_API_KEY: 'k' })).toBeNull();
    expect(resolveImageProvider({ IMAGE_AI_PROVIDER: 'openai', IMAGE_AI_API_KEY: 'k', IMAGE_AI_MODEL: 'gpt-image-1' })).toBe('openai');
    expect(resolveImageProvider({ CLOUDFLARE_ACCOUNT_ID: 'a' })).toBeNull();
    expect(resolveImageProvider({})).toBeNull();
  });
});

describe('FLUX 프롬프트', () => {
  it('번역된 값과 표현 방식을 영어로 묶고 한글 문구는 빼요', () => {
    const p = buildFluxPrompt({ visualType: '제품 단독컷', subject: '대방어', mainText: '겨울 특가', ratio: '1:1' }, { subject: 'yellowtail sashimi' });
    expect(p).toContain('clean product-only commercial photo');
    expect(p).toContain('main subject: yellowtail sashimi');
    expect(p).toContain('no text');
    expect(p).not.toContain('겨울');
  });
  it('영문 문구는 넣고 세로 비율은 구도 힌트로 붙여요', () => {
    const p = buildFluxPrompt({ subject: 'cup', mainText: 'SALE 50%', ratio: '9:16' });
    expect(p).toContain('"SALE 50%"');
    expect(p).toContain('9:16');
  });
});

describe('Cloudflare FLUX 호출', () => {
  it('한국어는 번역해서 보내고 JPEG base64를 돌려줘요', async () => {
    const { impl, calls } = fakeFetch((url, body) => {
      if (url.endsWith(CLOUDFLARE_TRANSLATE_MODEL)) return { status: 200, json: { success: true, result: { translated_text: body.text === '대방어' ? 'yellowtail' : 'bright studio' } } };
      return { status: 200, json: { success: true, result: { image: 'QUJD' } } };
    });
    const out = await generateCloudflareImage({ subject: '대방어', background: '밝은 스튜디오', ratio: '1:1' }, config, impl);
    expect(out.images[0]).toMatchObject({ base64: 'QUJD', mimeType: 'image/jpeg', url: null });
    const flux = calls.find(c => c.url.endsWith(CLOUDFLARE_FLUX_MODEL))!;
    expect(flux.url).toContain('/accounts/acc1/ai/run/');
    expect(flux.body.steps).toBe(4);
    expect(flux.body.prompt).toContain('yellowtail');
    expect(calls.filter(c => c.url.endsWith(CLOUDFLARE_TRANSLATE_MODEL))).toHaveLength(2);
  });
  it('번역이 실패해도 원문으로 계속 만들어요', async () => {
    const { impl } = fakeFetch((url) => url.endsWith(CLOUDFLARE_TRANSLATE_MODEL) ? { status: 500, json: { success: false } } : { status: 200, json: { success: true, result: { image: 'QUJD' } } });
    const out = await generateCloudflareImage({ subject: '대방어' }, config, impl);
    expect(out.prompt).toContain('대방어');
  });
  it('하루 무료 한도를 넘으면 오전 9시 안내와 429를 줘요', async () => {
    const { impl } = fakeFetch(() => ({ status: 429, json: { success: false, errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] } }));
    await expect(generateCloudflareImage({ subject: 'cup' }, config, impl)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('오전 9시') });
  });
  it('설정이 없으면 Railway 값 안내를 보여줘요', async () => {
    await expect(generateCloudflareImage({ subject: 'cup' }, cloudflareImageConfig({}), fakeFetch(() => ({ status: 200, json: {} })).impl)).rejects.toMatchObject({ status: 400, message: expect.stringContaining('CLOUDFLARE_ACCOUNT_ID') });
  });
  it('토큰 오류는 한국어로 바꿔요', () => {
    expect(cloudflareErrorMessage(401, { errors: [{ code: 10000, message: 'Authentication error' }] })).toContain('API 토큰');
  });
});
