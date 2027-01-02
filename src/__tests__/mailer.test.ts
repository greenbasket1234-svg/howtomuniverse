/**
 * 메일 보내기(보내기 전용) 테스트: 설정, 수신 거부 링크, 메일 내용, Resend 호출, 재시도 판단.
 * DB 쪽(중복 막기·동시 발송·재시도)은 로컬 Postgres 시험 스크립트로 따로 확인했어요.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  mailConfig, mailStatusView, isValidMailEmail, normalizeMailEmail, unsubscribeToken, verifyUnsubscribeToken, unsubscribeUrl,
  buildApprovalRequestEmail, buildAssetSharedEmail, buildTestEmail, resendSend, isRetryableStatus, retryDelayMs, mailRowToJson,
  unsubscribePage, NOTICE_KINDS, MAX_ATTEMPTS, sendDirectMail, deliverMail, buildAccountIssuedEmail,
} from '../../lib/mailer.mjs';
import { inviteMailConfigured } from '../../lib/teamInvites.mjs';
import { buildMime } from '../../lib/companyMailSend.mjs';

const ENV = { RESEND_API_KEY: 're_test', MAIL_FROM: '하우투엠 <no-reply@mail.howtom.co.kr>', MAIL_REPLY_TO: 'help@howtom.co.kr' };
const SECRET = 'test-secret';
const TENANT = '11111111-1111-1111-1111-111111111111';

describe('발송 설정', () => {
  it('키와 보내는 주소가 둘 다 있어야 켜짐', () => {
    expect(mailConfig({}).configured).toBe(false);
    expect(mailConfig({ RESEND_API_KEY: 'k' }).configured).toBe(false);
    expect(mailConfig(ENV).configured).toBe(true);
    expect(mailConfig({ RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'a@b.co' }).configured).toBe(true);
  });
  it('예전 이름 INVITE_MAIL_FROM과 새 이름 MAIL_FROM 모두 초대 메일을 켬', () => {
    expect(inviteMailConfigured({ RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co' })).toBe(true);
    expect(inviteMailConfigured({ RESEND_API_KEY: 'k', INVITE_MAIL_FROM: 'a@b.co' })).toBe(true);
    expect(inviteMailConfigured({ RESEND_API_KEY: 'k' })).toBe(false);
  });
  it('화면용 요약에는 키가 나가지 않음', () => {
    const v = mailStatusView(ENV);
    expect(JSON.stringify(v)).not.toContain('re_test');
    expect(v).toMatchObject({ configured: true, hasKey: true, replyTo: 'help@howtom.co.kr' });
  });
  it('잘못된 답장 주소는 쓰지 않음', () => expect(mailConfig({ ...ENV, MAIL_REPLY_TO: 'not-an-email' }).replyTo).toBe(''));
  it('이메일 확인', () => {
    expect(isValidMailEmail('A@B.co')).toBe(true);
    expect(isValidMailEmail('a@b')).toBe(false);
    expect(isValidMailEmail('a b@c.co')).toBe(false);
    expect(isValidMailEmail('x@y.co>, evil@z.co')).toBe(false);
    expect(normalizeMailEmail('  Foo@Bar.CO ')).toBe('foo@bar.co');
  });
  it('알림 메일 종류만 스위치·수신 거부를 따름', () => {
    expect(NOTICE_KINDS.has('approval_request')).toBe(true);
    expect(NOTICE_KINDS.has('asset_shared')).toBe(true);
    expect(NOTICE_KINDS.has('advertiser_invite')).toBe(false);
  });
});

describe('수신 거부 링크', () => {
  it('서명이 맞으면 회사와 주소를 돌려줌', () => {
    const t = unsubscribeToken(TENANT, 'Boss@Client.co', SECRET);
    expect(verifyUnsubscribeToken(t, SECRET)).toEqual({ tenantId: TENANT, email: 'boss@client.co' });
  });
  it('다른 키·바꾼 내용·이상한 값은 거부', () => {
    const t = unsubscribeToken(TENANT, 'boss@client.co', SECRET);
    expect(verifyUnsubscribeToken(t, 'other')).toBeNull();
    const [p, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ t: TENANT, e: 'victim@client.co' })).toString('base64url');
    expect(verifyUnsubscribeToken(`${forged}.${sig}`, SECRET)).toBeNull();
    expect(verifyUnsubscribeToken(`${p}.${sig}.x`, SECRET)).toBeNull();
    expect(verifyUnsubscribeToken('', SECRET)).toBeNull();
    expect(verifyUnsubscribeToken(t, '')).toBeNull();
  });
  it('링크 주소', () => {
    const u = unsubscribeUrl('https://app.howtom.co.kr/', TENANT, 'a@b.co', SECRET);
    expect(u.startsWith('https://app.howtom.co.kr/mail/unsubscribe?t=')).toBe(true);
    expect(unsubscribeUrl('https://x', TENANT, 'a@b.co', '')).toBe('');
  });
  it('확인 화면은 POST 버튼으로만 끔(메일 검사기가 링크를 열어도 안 꺼짐)', () => {
    const html = unsubscribePage({ state: 'confirm', email: 'a@b.co', token: 'tok' });
    expect(html).toContain('method="post"');
    expect(unsubscribePage({ state: 'done', email: '<x>@b.co', token: '' })).toContain('&lt;x&gt;@b.co');
  });
});

describe('메일 내용', () => {
  it('확인 요청: 제목·메모·링크·수신 거부, HTML은 이스케이프', () => {
    const m = buildApprovalRequestEmail({ companyName: '하우투엠', advertiserName: '알에스<컴퍼니>', targetLabel: '소재', title: '12월 배너 <b>시안</b>', note: '오늘 중 확인', requesterName: '이선훈', url: 'https://app.howtom.co.kr/advertisers/approvals', unsubUrl: 'https://app.howtom.co.kr/mail/unsubscribe?t=x' });
    expect(m.subject).toBe('[하우투엠] 확인 요청: 12월 배너 <b>시안</b>');
    expect(m.text).toContain('오늘 중 확인');
    expect(m.text).toContain('https://app.howtom.co.kr/advertisers/approvals');
    expect(m.text).toContain('그만 받으려면');
    expect(m.html).toContain('&lt;b&gt;시안&lt;/b&gt;');
    expect(m.html).toContain('알에스&lt;컴퍼니&gt;');
    expect(m.html).not.toContain('<b>시안</b>');
  });
  it('공유 자료', () => {
    const m = buildAssetSharedEmail({ companyName: '하우투엠', advertiserName: 'A사', assetName: '1월 리포트.pdf', assetTypeLabel: '문서', sharerName: '조한나', url: 'https://app/x', unsubUrl: '' });
    expect(m.subject).toBe('[하우투엠] 새 공유 자료: 1월 리포트.pdf');
    expect(m.text).toContain('조한나님이');
    expect(m.text).not.toContain('그만 받으려면');
  });
  it('시험 메일', () => expect(buildTestEmail({ companyName: '하우투엠', requesterName: '대표' }).subject).toContain('시험'));
});

describe('Resend 호출', () => {
  const okFetch = () => vi.fn(async () => new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 }));
  it('설정이 없으면 호출하지 않음', async () => {
    const f = okFetch();
    expect(await resendSend({ to: 'a@b.co', subject: 's', text: 't', html: 'h' }, { env: {}, fetchImpl: f })).toMatchObject({ ok: false, error: 'not_configured' });
    expect(f).not.toHaveBeenCalled();
  });
  it('보내는 주소·답장·중복 방지 키·수신 거부 헤더를 함께 보냄', async () => {
    const f = okFetch();
    const r = await resendSend({ to: 'a@b.co', subject: 's', text: 't', html: 'h', idempotencyKey: 'howtom-mail-1-0', unsubUrl: 'https://u' }, { env: ENV, fetchImpl: f });
    expect(r).toEqual({ ok: true, providerId: 'msg_1' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test');
    expect(headers['Idempotency-Key']).toBe('howtom-mail-1-0');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ from: ENV.MAIL_FROM, to: ['a@b.co'], reply_to: 'help@howtom.co.kr' });
    expect(body.headers['List-Unsubscribe']).toBe('<https://u>');
    expect(body.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });
  it('429·5xx·네트워크 오류는 다시 보냄, 4xx는 바로 실패', async () => {
    const r500 = await resendSend({ to: 'a@b.co', subject: 's', text: 't' }, { env: ENV, fetchImpl: vi.fn(async () => new Response('down', { status: 503 })) });
    expect(r500).toMatchObject({ ok: false, retryable: true });
    const r422 = await resendSend({ to: 'a@b.co', subject: 's', text: 't' }, { env: ENV, fetchImpl: vi.fn(async () => new Response('{"message":"invalid to"}', { status: 422 })) });
    expect(r422).toMatchObject({ ok: false, retryable: false });
    expect(r422.error).toContain('http_422');
    const rNet = await resendSend({ to: 'a@b.co', subject: 's', text: 't' }, { env: ENV, fetchImpl: vi.fn(async () => { throw new Error('ECONNRESET'); }) });
    expect(rNet).toMatchObject({ ok: false, retryable: true });
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
  });
  it('재시도 간격 1분, 5분, 최대 3번', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(300_000);
    expect(MAX_ATTEMPTS).toBe(3);
  });
});

describe('초대 메일 바로 보내기(본문 저장 안 함)', () => {
  function fakePool() {
    const queries: { sql: string; params: unknown[] }[] = [];
    return { queries, query: vi.fn(async (sql: string, params: unknown[] = []) => { queries.push({ sql, params }); return { rows: sql.includes('INSERT INTO mail_outbox') ? [{ id: 'row-1' }] : [] }; }) };
  }
  it('본문(1회용 링크)을 DB에 넣지 않고, 5xx면 그 자리에서 한 번 더', async () => {
    const pool = fakePool();
    const f = vi.fn().mockResolvedValueOnce(new Response('x', { status: 502 })).mockResolvedValueOnce(new Response('{"id":"m2"}', { status: 200 }));
    const r = await sendDirectMail(pool, { tenantId: TENANT, kind: 'advertiser_invite', to: 'a@b.co', subject: 's', text: 'https://app/invite?t=SECRET', html: '<a>SECRET</a>' }, { env: ENV, fetchImpl: f, retryPauseMs: 0 });
    expect(r).toEqual({ sent: true, id: 'row-1' });
    expect(f).toHaveBeenCalledTimes(2);
    const keys = f.mock.calls.map(c => ((c[1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']);
    expect(keys[0]).toBe(keys[1]);
    expect(JSON.stringify(pool.queries.map(q => q.params))).not.toContain('SECRET');
  });
  it('설정이 없으면 기록도 남기지 않음', async () => {
    const pool = fakePool();
    expect(await sendDirectMail(pool, { tenantId: TENANT, kind: 'team_invite', to: 'a@b.co', subject: 's', text: 't' }, { env: {} })).toEqual({ sent: false, reason: 'not_configured' });
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('발송 기록 행', () => {
  it('본문이 남은 실패·재시도 알림만 다시 보내기 가능', () => {
    const base = { id: 'x', kind: 'approval_request', to_email: 'a@b.co', subject: 's', attempts: 3, created_at: 'now' };
    expect(mailRowToJson({ ...base, status: 'failed', has_body: true }).canResend).toBe(true);
    expect(mailRowToJson({ ...base, status: 'failed', has_body: false }).canResend).toBe(false);
    expect(mailRowToJson({ ...base, status: 'sent', has_body: false }).canResend).toBe(false);
    expect(mailRowToJson({ ...base, status: 'failed', has_body: true }).kindLabel).toBe('확인 요청 알림');
  });
});

describe('회사 Google 주소처럼 중복 방지 키가 없는 방법', () => {
  function rowPool(row: Record<string, unknown>) {
    const updates: { sql: string; params: unknown[] }[] = [];
    return {
      updates,
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes("SET status = 'sending'")) return { rows: [{ ...row, attempts: (row.attempts as number) + 1 }] };
        updates.push({ sql, params });
        return { rows: [] };
      }),
    };
  }
  const base = { id: 'r1', to_email: 'a@b.co', subject: 's', body_text: 't', body_html: 'h', attempts: 0, manual_resends: 0, unsub_url: 'https://u' };
  it('나갔는지 모르는 실패는 자동으로 다시 보내지 않고, 보낸편지함 확인 안내를 남김', async () => {
    const send = Object.assign(vi.fn(async () => ({ ok: false, unknown: true, error: 'socket hang up' })), { idempotent: false });
    const pool = rowPool(base);
    const r = await deliverMail(pool, 'r1', { send });
    expect(r.status).toBe('failed');
    expect(String(pool.updates.at(-1)?.params[1])).toContain('보낸편지함');
  });
  it('보내지 않은 게 확실한 실패(한도)는 다시 보낼 예정', async () => {
    const send = Object.assign(vi.fn(async () => ({ ok: false, retryable: true, error: 'quota' })), { idempotent: false });
    const r = await deliverMail(rowPool(base), 'r1', { send });
    expect(r.status).toBe('retry');
  });
  it('보내는 방법에 수신 거부 주소를 넘김', async () => {
    const send = Object.assign(vi.fn(async () => ({ ok: true })), { idempotent: false });
    await deliverMail(rowPool(base), 'r1', { send });
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'a@b.co', unsubUrl: 'https://u' });
  });
  it('보내는 방법이 예외를 던지면 나갔는지 모름으로 처리', async () => {
    const send = Object.assign(vi.fn(async () => { throw new Error('boom'); }), { idempotent: false });
    expect((await deliverMail(rowPool(base), 'r1', { send })).status).toBe('failed');
  });
  it('초대 메일 바로 보내기: 모르는 실패는 그 자리에서 다시 보내지 않음', async () => {
    const send = Object.assign(vi.fn(async () => ({ ok: false, unknown: true, error: 'timeout' })), { idempotent: false });
    const pool = { query: vi.fn(async (sql: string) => ({ rows: sql.includes('INSERT INTO mail_outbox') ? [{ id: 'x' }] : [] })) };
    const r = await sendDirectMail(pool, { tenantId: TENANT, kind: 'advertiser_invite', to: 'a@b.co', subject: 's', text: 't' }, { send, retryPauseMs: 0 });
    expect(r).toMatchObject({ sent: false, reason: 'unknown' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('계정 발급 안내 메일', () => {
  it('아이디와 로그인 주소만 있고 비밀번호는 없음', () => {
    const m = buildAccountIssuedEmail({ companyName: '하우투엠', name: '김대표', email: 'boss@client.co', loginUrl: 'https://app.howtom.co.kr/', issuerName: '이선훈' });
    expect(m.text).toContain('boss@client.co');
    expect(m.text).toContain('https://app.howtom.co.kr/');
    expect(m.text).toContain('메일에 넣지 않았어요');
    expect(m.html).not.toMatch(/비밀번호:\s*\S/);
  });
});

describe('메일 원문 추가 머리글', () => {
  it('수신 거부 머리글은 넣고, 이상한 이름·줄바꿈은 막음', () => {
    const raw = buildMime({ fromName: 'HOWTOM', fromEmail: 'report@howtom.co.kr', to: ['a@b.co'], subject: '제목', text: 't', headers: [['List-Unsubscribe', '<https://u>'], ['Bad Name', 'x'], ['X-Inject', 'a\r\nBcc: evil@x.co']] }).toString();
    expect(raw).toContain('List-Unsubscribe: <https://u>');
    expect(raw).not.toContain('Bad Name');
    expect(raw).not.toMatch(/\r\nBcc:/);
  });
});
