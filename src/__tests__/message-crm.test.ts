import { describe, expect, it } from 'vitest';
import {
  MESSAGE_CRM_SCHEMA_SQL, normalizePhone, maskPhone, parseCustomerInput, parseCustomerImport, customersFromLeads,
  parseTemplateInput, adSendAllowedAt, brandBodyWithOptOut, validOptOutLine, parseCampaignInput, approvalBlocker,
  audienceWhere, recipientStatusFromCode, campaignCost, trackedUrl, buildOutgoingMessage, customerRowToJson, parseSettingsInput,
  CRM_IMPORT_MAX,
} from '../../lib/messageCrm.mjs';
import { solapiAuthHeader, toSolapiMessage, parseSolapiSendResponse, createSolapiProvider } from '../../lib/messageCrmProvider.mjs';
import { universeMenuGroups } from '../data/universeMenu';
import { ADVERTISER_PAID_MENU_KEYS } from '../data/advertiserMenu';
import crypto from 'node:crypto';

const kst = (hhmm: string) => new Date(`2026-12-31T${hhmm}:00+09:00`);

describe('전화번호', () => {
  it('여러 형태를 01012345678로 맞추고, 휴대폰이 아니면 거절', () => {
    expect(normalizePhone('010-1234-5678')).toBe('01012345678');
    expect(normalizePhone('+82 10 1234 5678')).toBe('01012345678');
    expect(normalizePhone('821012345678')).toBe('01012345678');
    expect(normalizePhone('1012345678')).toBe('01012345678');
    expect(normalizePhone('02-123-4567')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });
  it('목록에서는 가운데를 가림', () => {
    expect(maskPhone('01012345678')).toBe('010-****-5678');
    expect(customerRowToJson({ id: 'c1', phone: '01012345678', tags: [], source: 'manual', marketing_consent: true, opted_out_at: null }).phone).toBe('010-****-5678');
  });
});

describe('고객·수신 동의', () => {
  it('동의는 출처가 있어야 기록', () => {
    expect(parseCustomerInput({ phone: '01012345678', marketingConsent: true }).error).toBeTruthy();
    expect(parseCustomerInput({ phone: '01012345678', marketingConsent: true, consentSource: '매장 신청서' }).value).toMatchObject({ marketingConsent: true, consentSource: '매장 신청서' });
    expect(parseCustomerInput({ phone: '01012345678' }).value).toMatchObject({ marketingConsent: false, consentSource: null });
  });
  it('파일: 잘못된 번호·겹친 번호를 빼고, 출처 없는 동의는 기록하지 않음', () => {
    const rows = [{ 번호: '010-1111-2222', 동의: '동의' }, { 번호: '010 1111 2222', 동의: 'Y' }, { 번호: '없음', 동의: '' }, { 번호: '01033334444', 동의: '미동의' }];
    const r = parseCustomerImport(rows, { phone: '번호', consent: '동의' });
    expect(r.value?.customers.length).toBe(2);
    expect(r.value?.duplicates).toBe(1);
    expect(r.value?.invalidCount).toBe(1);
    expect(r.value?.consentWithoutSource).toBe(1);
    expect(r.value?.customers.every(c => !c.marketingConsent)).toBe(true);
    const withSource = parseCustomerImport(rows, { phone: '번호', consent: '동의' }, { consentSource: '쇼핑몰 가입' });
    expect(withSource.value?.customers[0]).toMatchObject({ marketingConsent: true, consentSource: '쇼핑몰 가입' });
    expect(withSource.value?.customers[1].marketingConsent).toBe(false);
  });
  it('파일 줄 수 제한', () => {
    expect(parseCustomerImport(new Array(CRM_IMPORT_MAX + 1).fill({ p: '01012345678' }), { phone: 'p' }).error).toBeTruthy();
    expect(parseCustomerImport([], {}).error).toBeTruthy();
  });
  it('메타 잠재고객: 번호 있는 리드만, 고른 동의 항목에 체크한 사람만 동의', () => {
    const leads = [
      { id: 'L1', answers: { phone_number: '+821011112222', full_name: '김하나' }, consents: [{ key: 'marketing', checked: true }] },
      { id: 'L2', answers: { phone_number: '01033334444' }, consents: [{ key: 'marketing', checked: false }] },
      { id: 'L3', answers: { email: 'x@y.z' }, consents: [] },
    ];
    const none = customersFromLeads(leads, { phoneKey: 'phone_number', nameKey: 'full_name', formName: '상담' });
    expect(none.customers.length).toBe(2);
    expect(none.noPhone).toBe(1);
    expect(none.customers.every(c => !c.marketingConsent)).toBe(true);
    const picked = customersFromLeads(leads, { phoneKey: 'phone_number', nameKey: 'full_name', consentKey: 'marketing', formName: '상담' });
    expect(picked.customers[0]).toMatchObject({ phone: '01011112222', name: '김하나', marketingConsent: true });
    expect(picked.customers[1].marketingConsent).toBe(false);
  });
  it('2년 지난 동의는 다시 알리기 표시', () => {
    const old = customerRowToJson({ id: 'c', phone: '01012345678', tags: [], source: 'file', marketing_consent: true, consent_at: '2024-01-01T00:00:00Z', opted_out_at: null });
    expect(old.consentRecheckDue).toBe(true);
    const out = customerRowToJson({ id: 'c', phone: '01012345678', tags: [], source: 'file', marketing_consent: true, consent_at: '2026-12-01T00:00:00Z', opted_out_at: '2026-12-20T00:00:00Z' });
    expect(out.marketingConsent).toBe(false);
  });
});

describe('템플릿', () => {
  it('광고는 (광고)로 시작해야 함', () => {
    expect(parseTemplateInput({ kind: 'brand', name: 'a', body: '할인해요' }).error).toContain('(광고)');
    expect(parseTemplateInput({ kind: 'brand', name: 'a', body: '(광고) 할인해요' }).value).toMatchObject({ kind: 'brand', reviewStatus: 'approved' });
  });
  it('모르는 치환 문구·잘못된 버튼 거절', () => {
    expect(parseTemplateInput({ kind: 'alimtalk', name: 'a', body: '#{주문번호} 접수' }).error).toBeTruthy();
    expect(parseTemplateInput({ kind: 'alimtalk', name: 'a', body: '#{이름}님', buttonName: '보기' }).error).toBeTruthy();
    expect(parseTemplateInput({ kind: 'alimtalk', name: 'a', body: '#{이름}님', buttonName: '보기', buttonUrl: 'javascript:alert(1)' }).error).toBeTruthy();
  });
  it('알림톡 승인 상태는 템플릿 ID가 있어야 함', () => {
    expect(parseTemplateInput({ kind: 'alimtalk', name: 'a', body: '안내', reviewStatus: 'approved' }).error).toBeTruthy();
    expect(parseTemplateInput({ kind: 'alimtalk', name: 'a', body: '안내', reviewStatus: 'approved', providerTemplateId: 'KA01TP1' }).value?.reviewStatus).toBe('approved');
  });
});

describe('광고 발송 시간·수신거부', () => {
  it('한국 시간 08:00~20:50만 허용', () => {
    expect(adSendAllowedAt(kst('07:59'))).toBe(false);
    expect(adSendAllowedAt(kst('08:00'))).toBe(true);
    expect(adSendAllowedAt(kst('20:50'))).toBe(true);
    expect(adSendAllowedAt(kst('20:51'))).toBe(false);
    expect(adSendAllowedAt(kst('23:30'))).toBe(false);
  });
  it('수신거부 문구는 080 번호나 채널 차단 안내가 있어야 하고, 본문 끝에 한 번만 붙음', () => {
    expect(validOptOutLine('무료수신거부 080-123-4567')).toBe(true);
    expect(validOptOutLine('수신거부: 채널 차단')).toBe(true);
    expect(validOptOutLine('문의 02-123-4567')).toBe(false);
    const once = brandBodyWithOptOut('(광고) 세일', '무료수신거부 080-123-4567');
    expect(once.endsWith('무료수신거부 080-123-4567')).toBe(true);
    expect(brandBodyWithOptOut(once, '무료수신거부 080-123-4567')).toBe(once);
  });
});

describe('발송 요청·승인', () => {
  const brandTpl = { id: 't1', kind: 'brand', name: '세일', body: '(광고) 세일', archived: false, review_status: 'approved' };
  const alimTpl = { id: 't2', kind: 'alimtalk', name: '안내', body: '#{이름}님 안내', archived: false, review_status: 'draft', provider_template_id: null };
  const settings = { pf_id: 'KA01PF1', opt_out_line: '무료수신거부 080-123-4567', brand_price: '20', alimtalk_price: '9' };
  const now = kst('10:00');
  it('심사 전 알림톡은 요청 불가', () => {
    expect(parseCampaignInput({}, { template: alimTpl, settings, now }).error).toBeTruthy();
  });
  it('광고는 수신거부 문구와 발송 시간이 맞아야 함', () => {
    expect(parseCampaignInput({}, { template: brandTpl, settings: { ...settings, opt_out_line: '' }, now }).error).toContain('수신거부');
    expect(parseCampaignInput({ scheduledAt: kst('22:00').toISOString() }, { template: brandTpl, settings, now }).error).toContain('오전 8시');
    const ok = parseCampaignInput({ scheduledAt: kst('11:00').toISOString(), tags: 'VIP' }, { template: brandTpl, settings, now });
    expect(ok.value?.bodySnapshot).toContain('080-123-4567');
    expect(ok.value?.tags).toEqual(['VIP']);
  });
  it('지난 시각·90일 넘는 예약 거절', () => {
    expect(parseCampaignInput({ scheduledAt: kst('09:00').toISOString() }, { template: brandTpl, settings, now }).error).toBeTruthy();
    expect(parseCampaignInput({ scheduledAt: '2027-06-01T10:00:00+09:00' }, { template: brandTpl, settings, now }).error).toBeTruthy();
  });
  it('발송사 키·채널이 없으면 승인 불가(발송 미연동)', () => {
    const campaign = { kind: 'alimtalk', scheduled_at: null };
    expect(approvalBlocker({ campaign, settings, providerConfigured: false, now })).toContain('발송 미연동');
    expect(approvalBlocker({ campaign, settings: { ...settings, pf_id: null }, providerConfigured: true, now })).toContain('채널');
    expect(approvalBlocker({ campaign, settings, providerConfigured: true, now })).toBeNull();
    expect(approvalBlocker({ campaign: { kind: 'brand', scheduled_at: null }, settings, providerConfigured: true, now: kst('21:30') })).toContain('오전 8시');
  });
  it('받는 사람: 광고는 동의+미수신거부, 알림톡은 미수신거부, 태그는 하나라도', () => {
    const p1: unknown[] = [];
    expect(audienceWhere('brand', {}, p1)).toBe('c.opted_out_at IS NULL AND c.marketing_consent = true');
    const p2: unknown[] = ['t', 'a'];
    expect(audienceWhere('alimtalk', { tags: ['VIP'] }, p2)).toBe('c.opted_out_at IS NULL AND c.tags && $3::text[]');
    expect(p2[2]).toEqual(['VIP']);
  });
});

describe('결과·비용', () => {
  it('상태 코드', () => {
    expect(recipientStatusFromCode('4000')).toBe('success');
    expect(recipientStatusFromCode('3000')).toBe('accepted');
    expect(recipientStatusFromCode('2000')).toBe('accepted');
    expect(recipientStatusFromCode('3059')).toBe('failed');
    expect(recipientStatusFromCode('1062')).toBe('failed');
  });
  it('비용은 성공 × 단가, 단가 없으면 null', () => {
    expect(campaignCost(100, '9.5')).toBe(950);
    expect(campaignCost(100, null)).toBeNull();
  });
  it('버튼 주소에 추적 값을 붙이되 이미 있으면 그대로', () => {
    expect(trackedUrl('https://shop.kr/a?x=1', 'abc')).toBe('https://shop.kr/a?x=1&utm_source=kakao_crm&utm_medium=message&utm_campaign=abc');
    expect(trackedUrl('https://shop.kr/a?utm_source=me', 'abc')).toBe('https://shop.kr/a?utm_source=me');
  });
});

describe('솔라피 연결', () => {
  it('인증 머리글은 date+salt를 비밀키로 HMAC-SHA256(16진수)', () => {
    const h = solapiAuthHeader('KEY', 'SECRET', { date: '2026-12-31T01:00:00.000Z', salt: 'abcdef0123456789' });
    const sig = crypto.createHmac('sha256', 'SECRET').update('2026-12-31T01:00:00.000Zabcdef0123456789').digest('hex');
    expect(h).toBe(`HMAC-SHA256 apiKey=KEY, date=2026-12-31T01:00:00.000Z, salt=abcdef0123456789, signature=${sig}`);
  });
  it('알림톡은 ATA+템플릿 ID+쓰는 치환 문구만, 광고는 BMS_TEXT(채널 친구) + 버튼', () => {
    const campaign = { id: 'cmp', kind: 'alimtalk', body_snapshot: '#{이름}님 주문 접수', provider_template_id: 'KA01TP1', button_name: null, button_url: null };
    const ata = toSolapiMessage(buildOutgoingMessage(campaign, { id: 'r1', phone: '01012345678', name: '' }, { pf_id: 'PF1' }));
    expect(ata).toEqual({ to: '01012345678', type: 'ATA', kakaoOptions: { pfId: 'PF1', templateId: 'KA01TP1', variables: { '#{이름}': '고객' }, disableSms: true }, customFields: { recipientId: 'r1' } });
    const noVar = toSolapiMessage(buildOutgoingMessage({ ...campaign, body_snapshot: '주문 접수' }, { id: 'r2', phone: '01012345678', name: '김' }, { pf_id: 'PF1' }));
    expect(noVar.kakaoOptions.variables).toEqual({});
    const bms = toSolapiMessage(buildOutgoingMessage({ id: 'cmp', kind: 'brand', body_snapshot: '(광고) #{이름}님 세일\n\n무료수신거부 080-123-4567', button_name: '보기', button_url: 'https://shop.kr' }, { id: 'r3', phone: '01012345678', name: '김' }, { pf_id: 'PF1' }));
    expect(bms.type).toBe('BMS_TEXT');
    expect(bms.text.startsWith('(광고) 김님 세일')).toBe(true);
    expect(bms.kakaoOptions.bms.targeting).toBe('I');
    expect(bms.kakaoOptions.bms.buttons[0].linkMobile).toContain('utm_source=kakao_crm');
  });
  it('응답: 접수 실패·접수·응답 없음을 수신자별로 나눔', () => {
    const messages = [{ to: '01011111111', customFields: { recipientId: 'a' } }, { to: '01022222222', customFields: { recipientId: 'b' } }, { to: '01033333333', customFields: { recipientId: 'c' } }];
    const res = parseSolapiSendResponse({
      failedMessageList: [{ to: '01011111111', statusCode: '1062', statusMessage: '잘못된 번호' }],
      messageList: [{ messageId: 'M2', statusCode: '2000', customFields: { recipientId: 'b' } }],
    }, messages);
    expect(res.map(r => r.status)).toEqual(['failed', 'accepted', 'unknown']);
    expect(res[1].messageId).toBe('M2');
  });
  it('키가 없으면 미연동이고 보내지 않음', async () => {
    let called = false;
    const p = createSolapiProvider({}, (async () => { called = true; return new Response('{}'); }) as typeof fetch);
    expect(p.configured()).toBe(false);
    expect(p.missingEnv()).toEqual(['SOLAPI_API_KEY', 'SOLAPI_API_SECRET']);
    await expect(p.send([])).rejects.toMatchObject({ definitelyNotSent: true });
    expect(called).toBe(false);
  });
  it('키가 있으면 send-many/detail로 보내고 4xx는 안 보낸 것으로 표시', async () => {
    const calls: { url: string; body: string }[] = [];
    const ok = createSolapiProvider({ SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's' }, (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      return new Response(JSON.stringify({ groupInfo: { groupId: 'G1' }, messageList: [{ messageId: 'M1', statusCode: '2000', customFields: { recipientId: 'r1' } }] }), { status: 200 });
    }) as unknown as typeof fetch);
    const out = await ok.send([{ recipientId: 'r1', to: '01012345678', kind: 'alimtalk', pfId: 'PF', templateId: 'T', name: '', templateText: '', text: '', button: null }]);
    expect(calls[0].url).toBe('https://api.solapi.com/messages/v4/send-many/detail');
    expect(JSON.parse(calls[0].body)).toMatchObject({ allowDuplicates: false, showMessageList: true });
    expect(out).toMatchObject({ groupId: 'G1', results: [{ recipientId: 'r1', status: 'accepted' }] });
    const bad = createSolapiProvider({ SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's' }, (async () => new Response(JSON.stringify({ errorMessage: 'Invalid' }), { status: 400 })) as unknown as typeof fetch);
    await expect(bad.send([])).rejects.toMatchObject({ definitelyNotSent: true });
  });
});

describe('설정·메뉴·테이블', () => {
  it('설정 입력 검사', () => {
    expect(parseSettingsInput({ optOutLine: '문의 주세요' }).error).toBeTruthy();
    expect(parseSettingsInput({ alimtalkPrice: '5000' }).error).toBeTruthy();
    expect(parseSettingsInput({ pfId: 'KA01PF123', optOutLine: '무료수신거부 080-123-4567', alimtalkPrice: '9', brandPrice: '' }).value).toMatchObject({ alimtalkPrice: 9, brandPrice: null });
  });
  it('메뉴: 플러스 서비스의 유료 메뉴, 광고주 계정에도 잠금 메뉴로 보임', () => {
    const item = universeMenuGroups.find(g => g.key === 'plus')?.items.find(i => i.key === 'message-crm');
    expect(item?.paid).toBe(true);
    expect(item?.tabs?.map(t => t.path)).toEqual(['/message-crm', '/message-crm/templates', '/message-crm/send', '/message-crm/history', '/message-crm/settings']);
    expect(ADVERTISER_PAID_MENU_KEYS).toContain('message-crm');
  });
  it('새 테이블만 만들고(IF NOT EXISTS), 한 발송에 같은 고객은 한 번만', () => {
    expect(MESSAGE_CRM_SCHEMA_SQL).not.toMatch(/ALTER TABLE|DROP /i);
    expect((MESSAGE_CRM_SCHEMA_SQL.match(/CREATE TABLE IF NOT EXISTS/g) || []).length).toBe(6);
    expect(MESSAGE_CRM_SCHEMA_SQL).toContain('UNIQUE (campaign_id, customer_id)');
    expect(MESSAGE_CRM_SCHEMA_SQL).toContain('UNIQUE (advertiser_id, phone)');
  });
});
