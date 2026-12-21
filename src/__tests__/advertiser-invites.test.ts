import { describe, expect, it } from 'vitest';
import { ADVERTISER_INDUSTRIES as SERVER_INDUSTRIES, normalizeBusinessRegNo, normalizeEmail, normalizePhone, normalizeWebsite, validateAdvertiserOnboarding, draftAdvertiserName } from '../../lib/advertiserInvites.mjs';
import { buildAdvertiserInviteEmail, sendInviteEmail } from '../../lib/teamInvites.mjs';
import { ADVERTISER_INDUSTRIES } from '../data/industries';
import { describeAdvertiserActivity } from '../../lib/advertiserActivity.mjs';

const good = { companyName: '  서울우리아이치과 ', businessRegNo: '1234567890', contactName: '김담당', phone: '010-1234-5678', website: 'seoulkids.co.kr', industry: '치과', address: '서울시 송파구', password: 'abcd1234' };

describe('광고주 이메일 초대 입력 검사', () => {
  it('업종 목록이 화면과 서버에서 같다', () => {
    expect([...ADVERTISER_INDUSTRIES]).toEqual(SERVER_INDUSTRIES);
  });
  it('사업자등록번호는 숫자 10자리만, 하이픈 모양으로 맞춘다', () => {
    expect(normalizeBusinessRegNo('123-45-67890')).toBe('123-45-67890');
    expect(normalizeBusinessRegNo('1234567890')).toBe('123-45-67890');
    expect(normalizeBusinessRegNo('123456789')).toBeNull();
    expect(normalizeBusinessRegNo('12345678901')).toBeNull();
    expect(normalizeBusinessRegNo('')).toBeNull();
  });
  it('이메일·연락처·홈페이지', () => {
    expect(normalizeEmail(' A@B.co ')).toBe('a@b.co');
    expect(normalizeEmail('nope')).toBeNull();
    expect(normalizePhone('02-123-4567')).toBe('02-123-4567');
    expect(normalizePhone('abc')).toBeNull();
    expect(normalizePhone('010-12')).toBeNull();
    expect(normalizeWebsite('')).toBe('');
    expect(normalizeWebsite('example.com')).toBe('https://example.com');
    expect(normalizeWebsite('http://example.com/a')).toBe('http://example.com/a');
    expect(normalizeWebsite('javascript:alert(1)')).toBeNull();
    expect(normalizeWebsite('noDot')).toBeNull();
  });
  it('정상 입력은 정리된 값으로 통과', () => {
    const r = validateAdvertiserOnboarding(good);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.values).toMatchObject({ companyName: '서울우리아이치과', businessRegNo: '123-45-67890', website: 'https://seoulkids.co.kr', industry: '치과' });
  });
  it('선택 칸은 비워도 된다', () => {
    const r = validateAdvertiserOnboarding({ ...good, website: '', industry: '', address: '' });
    expect(r.ok).toBe(true);
  });
  it.each([
    ['companyName', '', '상호'],
    ['businessRegNo', '12-34', '사업자등록번호'],
    ['contactName', ' ', '담당자'],
    ['phone', '', '연락처'],
    ['website', 'http://x', '홈페이지'],
    ['industry', '없는 업종', '업종'],
    ['password', '1234567', '비밀번호'],
  ])('%s가 잘못되면 막는다', (field, value, word) => {
    const r = validateAdvertiserOnboarding({ ...good, [field]: value });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(word);
  });
  it('가칭이 없으면 이메일을 목록 이름으로 쓴다', () => {
    expect(draftAdvertiserName('', 'a@b.co')).toBe('a@b.co');
    expect(draftAdvertiserName(' 리얼메타 ', 'a@b.co')).toBe('리얼메타');
  });
});

describe('광고주 초대 메일', () => {
  it('광고주용 문구와 링크', () => {
    const m = buildAdvertiserInviteEmail({ companyName: 'HOWTOM', url: 'https://app.howtom.co.kr/invite#t=x', inviterName: '이선훈' });
    expect(m.subject).toContain('광고주 정보 입력');
    expect(m.text).toContain('https://app.howtom.co.kr/invite#t=x');
    expect(m.html).toContain('광고주 정보 입력하기');
  });
  it('kind=advertiser면 광고주 메일을 보낸다', async () => {
    let sent: { subject?: string } = {};
    const fetchImpl = (async (_url: string, init: { body: string }) => { sent = JSON.parse(init.body); return { ok: true } as Response; }) as unknown as typeof fetch;
    const r = await sendInviteEmail({ to: 'a@b.co', companyName: 'HOWTOM', url: 'u', kind: 'advertiser' }, { env: { RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'f@howtom.co.kr' }, fetchImpl });
    expect(r.sent).toBe(true);
    expect(sent.subject).toContain('광고주 정보 입력');
  });
  it('메일 설정이 없으면 보내지 않는다', async () => {
    const r = await sendInviteEmail({ to: 'a@b.co', url: 'u', kind: 'advertiser' }, { env: {} });
    expect(r).toEqual({ sent: false, reason: 'not_configured' });
  });
});

describe('활동 기록 문구', () => {
  it('초대·수락이 읽히는 문장으로 나온다', () => {
    expect(describeAdvertiserActivity({ id: 1, action: 'advertiser_invited', data: { email: 'a@b.co' } }, {}).title).toBe('광고주 이메일 초대');
    expect(describeAdvertiserActivity({ id: 2, action: 'advertiser_invite_accepted', data: { advertiserName: '리얼메타', targetName: '김담당', email: 'a@b.co' } }, {}).detail).toBe('리얼메타 · 김담당 · a@b.co');
  });
});
