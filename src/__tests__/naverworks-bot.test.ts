import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildAssertion, expenseAlertText, naverWorksConfig, requestAlertText, sendNaverWorksText } from '../../lib/naverWorksBot.mjs';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const env = { NAVERWORKS_CLIENT_ID: 'cid', NAVERWORKS_CLIENT_SECRET: 'sec', NAVERWORKS_SERVICE_ACCOUNT: 'sa@x', NAVERWORKS_PRIVATE_KEY: pem.replace(/\n/g, '\\n'), NAVERWORKS_BOT_ID: '123', NAVERWORKS_REQUEST_CHANNEL_ID: 'ch-1' };

describe('네이버웍스 봇 알림', () => {
  it('설정값이 없으면 보내지 않아요', async () => {
    expect(naverWorksConfig({}).ready).toBe(false);
    expect(await sendNaverWorksText('x', { env: {} as never, fetchImpl: (() => { throw new Error('no'); }) as never })).toMatchObject({ skipped: true });
  });
  it('JWT를 RS256으로 서명해요', () => {
    const jwt = buildAssertion(naverWorksConfig(env), 1000);
    const [h, b, sig] = jwt.split('.');
    expect(JSON.parse(Buffer.from(b, 'base64url').toString())).toEqual({ iss: 'cid', sub: 'sa@x', iat: 1000, exp: 4600 });
    expect(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${b}`), publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
  });
  it('토큰을 받고 대화방에 글을 보내요', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchImpl = async (url: string, o: { body: unknown }) => {
      calls.push({ url, body: String(o.body) });
      return url.includes('/token')
        ? new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 })
        : new Response('', { status: 201 });
    };
    expect(await sendNaverWorksText('안녕', { env: env as never, fetchImpl: fetchImpl as never })).toEqual({ sent: true });
    expect(calls[1].url).toBe('https://www.worksapis.com/v1.0/bots/123/channels/ch-1/messages');
    expect(JSON.parse(calls[1].body)).toEqual({ content: { type: 'text', text: '안녕' } });
    expect(calls[0].body).toContain('scope=bot');
  });
  it('알림 글', () => {
    expect(requestAlertText({ kind: 'funds', title: '충전 · 네이버 · 수림굴비' }, '이선훈')).toBe('[유니버스] 새 업무요청 · 충전 · 네이버 · 수림굴비\n올린 사람: 이선훈\nhttps://app.howtom.co.kr/work/requests/funds');
    expect(requestAlertText({ id: 'abc-1', kind: 'new', title: '신규' }, '', 'https://x.test/')).toBe('[유니버스] 새 업무요청 · 신규\nhttps://x.test/work/requests/new?open=abc-1');
  });
  it('지출요청은 따로 정한 대화방으로 보내요', async () => {
    expect(naverWorksConfig(env, 'expense')).toMatchObject({ ready: false, missing: ['NAVERWORKS_EXPENSE_CHANNEL_ID'] });
    expect(await sendNaverWorksText('x', { env: env as never, channel: 'expense', fetchImpl: (() => { throw new Error('no'); }) as never })).toMatchObject({ skipped: true });
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(url.includes('oauth2') ? { access_token: 'tok-e', expires_in: 3600 } : {}), { status: 200 });
    }) as never;
    const r = await sendNaverWorksText('hi', { env: { ...env, NAVERWORKS_CLIENT_ID: 'cid-e', NAVERWORKS_EXPENSE_CHANNEL_ID: 'ch-exp' } as never, channel: 'expense', fetchImpl });
    expect(r).toEqual({ sent: true });
    expect(urls.at(-1)).toBe('https://www.worksapis.com/v1.0/bots/123/channels/ch-exp/messages');
    expect(expenseAlertText({ id: 'e-1', company: 'greenbasket', title: '택배비', amount: 33000, dueOn: '2026-12-24' }, '조한나'))
      .toBe('[유니버스] 새 지출요청 · 그린바스켓 · 택배비 · 33,000원\n지급일: 2026-12-24\n올린 사람: 조한나\nhttps://app.howtom.co.kr/work/expenses?open=e-1');
  });
});
