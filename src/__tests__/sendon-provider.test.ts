import { describe, it, expect } from 'vitest';
// @ts-expect-error 서버 모듈(mjs)
import { createSendonProvider, sendonMessageKey } from '../../lib/sendonProvider.mjs';
// @ts-expect-error 서버 모듈(mjs)
import { createMessageCrmProvider } from '../../lib/messageCrmProvider.mjs';

// @ts-expect-error 서버 모듈(mjs)
import { parseTemplateInput, parseCampaignInput, audienceWhere, approvalBlocker, unitPriceFor } from '../../lib/messageCrm.mjs';

const ENV = { SENDON_ID: 'howtom', SENDON_API_KEY: 'key' };
type Call = { method: string; path: string; body: Record<string, unknown> | undefined; auth: string };
function fake(handler: (c: Call) => unknown, status = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const c = { method: String(init.method), path: url.replace('https://api.sendon.io', ''), body: init.body ? JSON.parse(String(init.body)) : undefined, auth: (init.headers as Record<string, string>).Authorization };
    calls.push(c);
    return new Response(JSON.stringify(handler(c)), { status });
  }) as unknown as typeof fetch;
  return { calls, provider: createSendonProvider(ENV, fetchImpl) };
}
const ok = (data: unknown) => ({ code: 200, message: 'OK', data });
const msg = (over = {}) => ({ recipientId: 'r1', to: '01012345678', kind: 'alimtalk', pfId: 'PF', templateId: 'T1', name: '', templateText: '#{이름}님 접수', text: '', button: null, ...over });

describe('센드온 발송', () => {
  it('알림톡: Basic 인증, 치환 값, 대체문자 없음. 번호는 저장 값에 남지 않음', async () => {
    const { calls, provider } = fake(() => ok({ groupId: 'G1' }));
    const out = await provider.send([msg(), msg({ recipientId: 'r2', to: '01099998888', name: '김' })]);
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/v2/messages/kakao/alim-talk', auth: `Basic ${Buffer.from('howtom:key').toString('base64')}` });
    expect(calls[0].body).toEqual({ sendProfileId: 'PF', templateId: 'T1', fallback: { fallbackType: 'NONE' }, to: [{ phone: '01012345678', variables: { '#{이름}': '고객' } }, { phone: '01099998888', variables: { '#{이름}': '김' } }] });
    expect(out.results.map((r: { status: string }) => r.status)).toEqual(['accepted', 'accepted']);
    expect(JSON.stringify(out)).not.toMatch(/12345678|99998888/);
  });
  it('브랜드 메시지: 채널 친구에게만, 템플릿 코드로', async () => {
    const { calls, provider } = fake(() => ok({ groupId: 'G1' }));
    await provider.send([msg({ kind: 'brand', templateText: '(광고) 세일' })]);
    expect(calls[0].path).toBe('/v2/messages/kakao/brand-message');
    expect(calls[0].body).toMatchObject({ templateCode: 'T1', targeting: 'I', to: ['01012345678'] });
  });
  it('HTTP 200이어도 code가 오류면 실패. 4xx만 안 보낸 것으로 확정', async () => {
    for (const [code, notSent] of [[403, true], [408, false], [500, false]] as const) {
      await expect(fake(() => ({ code, message: 'x' })).provider.send([msg()])).rejects.toMatchObject({ definitelyNotSent: notSent });
    }
    await expect(fake(() => ({})).provider.send([msg()])).rejects.toMatchObject({ definitelyNotSent: false });
    expect((await fake(() => ok({})).provider.send([msg()])).results[0].status).toBe('unknown');
  });
  it('결과: 다음 쪽까지 읽고, 번호 표기가 달라도 보낸 메시지와 맞음', async () => {
    const { provider } = fake(c => ok(c.path.includes('cursor=2')
      ? { results: [{ to: '01099998888', messageStatus: 'SENDING' }], cursor: null }
      : { results: [{ to: '821012345678', messageStatus: 'SUCCEEDED', resultCode: '0' }, { to: '01011112222', messageStatus: 'FAILED', resultCode: '3', resultText: '차단' }], cursor: '2' }));
    const s = await provider.fetchStatuses('G1');
    expect(s.map((x: { status: string }) => x.status)).toEqual(['success', 'failed', 'accepted']);
    expect(s[0].messageId).toBe(sendonMessageKey('key', 'G1', '01012345678'));
  });
});

describe('센드온 승인 전 확인', () => {
  const at = { kind: 'alimtalk', pfId: 'PF', templateId: 'T1', title: 't', text: '#{이름}님 접수', button: null };
  it('알림톡은 승인 상태이고 본문이 같아야 함', async () => {
    expect((await fake(() => ok({ status: 'APPROVED', templateContent: '#{이름}님 접수' })).provider.prepare(at)).blocker).toBeUndefined();
    expect((await fake(() => ok({ status: 'APPROVED', templateContent: '다름' })).provider.prepare(at)).blocker).toContain('달라요');
    expect((await fake(() => ok({ status: 'IN_REVIEW', templateContent: '#{이름}님 접수' })).provider.prepare(at)).blocker).toBeTruthy();
  });
  it('광고는 템플릿을 한 번만 만들고, 승인 대기면 막음', async () => {
    const brand = { ...at, kind: 'brand', templateId: null, text: '(광고) 세일', button: { name: '보기', url: 'https://a.kr' } };
    let status = 'PENDING';
    const { calls, provider } = fake(c => ok(c.method === 'POST' ? { templateCode: 'B1' } : { status }));
    const first = await provider.prepare(brand);
    expect(first).toMatchObject({ templateId: 'B1' });
    expect(first.blocker).toBeTruthy();
    status = 'APPROVED';
    expect(await provider.prepare({ ...brand, templateId: 'B1' })).toEqual({ templateId: 'B1' });
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(1);
    expect(calls[0].body).toMatchObject({ content: '(광고) 세일', buttons: [{ linkType: 'WL', linkM: 'https://a.kr' }] });
    expect((await provider.prepare({ ...brand, text: 'x'.repeat(1001) })).blocker).toContain('1,000');
  });
});

describe('발송사 고르기', () => {
  it('센드온이 기본, 솔라피 키만 있으면 솔라피 유지', () => {
    expect(createMessageCrmProvider({}).name).toBe('sendon');
    expect(createMessageCrmProvider({}).missingEnv()).toEqual(['SENDON_ID', 'SENDON_API_KEY']);
    expect(createMessageCrmProvider({ SOLAPI_API_KEY: 'a', SOLAPI_API_SECRET: 'b' }).name).toBe('solapi');
    expect(createMessageCrmProvider({ ...ENV, SOLAPI_API_KEY: 'a', SOLAPI_API_SECRET: 'b' }).name).toBe('sendon');
  });
});

describe('센드온 문자', () => {
  const settings = { sms_sender: '0212345678', opt_out_line: '무료수신거부 080-123-4567', sms_price: 10, lms_price: 30 };
  const tpl = (kind: string, body: string) => parseTemplateInput({ kind, name: 't', body });
  it('90바이트까지 단문, 넘으면 제목 있는 장문. 광고 여부를 같이 보냄', async () => {
    const { calls, provider } = fake(() => ok({ groupId: 'G1' }));
    await provider.send([msg({ kind: 'sms', from: '0212345678', text: '가'.repeat(45), title: '안내' })]);
    await provider.send([msg({ kind: 'sms_ad', from: '0212345678', text: '가'.repeat(46), title: '세일' })]);
    expect(calls[0]).toMatchObject({ path: '/v2/messages/sms', body: { type: 'SMS', from: '0212345678', to: ['01012345678'], isAd: false } });
    expect(calls[0].body).not.toHaveProperty('title');
    expect(calls[1].body).toMatchObject({ type: 'LMS', title: '세일', isAd: true });
    await expect(provider.send([msg({ kind: 'sms', from: null, text: 'a' })])).rejects.toMatchObject({ definitelyNotSent: true });
  });
  it('문자 본문 검사: 치환·이모지·(광고) 표시', () => {
    expect(tpl('sms', '예약 안내').value).toMatchObject({ kind: 'sms', reviewStatus: 'approved' });
    expect(tpl('sms', '#{이름}님').error).toContain('치환');
    expect(tpl('sms', '안녕 😀').error).toContain('이모지');
    expect(tpl('sms_ad', '세일').error).toContain('(광고)');
  });
  it('광고 문자는 080 번호·동의·시간을 지키고, 안내 문자는 발신번호만', () => {
    const ad = { kind: 'sms_ad', name: 't', body: '(광고) 세일' };
    const now = new Date('2027-01-02T03:00:00Z');
    expect(parseCampaignInput({}, { template: ad, settings, now }).value.bodySnapshot).toContain('080-123-4567');
    expect(parseCampaignInput({}, { template: ad, settings: { ...settings, opt_out_line: '수신거부: 채널 차단' }, now }).error).toContain('080');
    expect(parseCampaignInput({}, { template: ad, settings: { ...settings, sms_sender: null }, now }).error).toContain('발신번호');
    expect(audienceWhere('sms_ad', {}, [])).toContain('marketing_consent');
    expect(audienceWhere('sms', {}, [])).not.toContain('marketing_consent');
    const campaign = { kind: 'sms', body_snapshot: '예약 안내' };
    const night = new Date('2027-01-02T14:00:00Z');
    expect(approvalBlocker({ campaign, settings, providerConfigured: true, now: night })).toBeNull();
    expect(approvalBlocker({ campaign, settings, providerConfigured: true, providerKinds: ['alimtalk', 'brand'] })).toContain('발송사');
    expect(approvalBlocker({ campaign: { kind: 'sms_ad', body_snapshot: '(광고) 080-123-4567' }, settings, providerConfigured: true, now: night })).toContain('오전 8시');
  });
  it('단가는 단문·장문 따로', () => {
    expect(unitPriceFor('sms', '가'.repeat(45), settings)).toBe(10);
    expect(unitPriceFor('sms', '가'.repeat(46), settings)).toBe(30);
  });
});
