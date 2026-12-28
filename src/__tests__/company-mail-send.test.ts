import { describe, expect, it } from 'vitest';
import { buildMime, canSendAs, encodeHeader, normalizeReportMail, normalizeSenderInput, sendErrorText } from '../../lib/companyMailSend.mjs';

const pdf = Buffer.from('%PDF-1.4 test').toString('base64');
const mail = { to: ['a@b.co'], subject: '제목', text: '내용', filename: '보고서.pdf', pdf };
const decode = (v: string) => v.split('\r\n ').map(p => Buffer.from(p.slice(10, -2), 'base64').toString()).join('');

describe('회사 주소로 메일 보내기', () => {
  it('보내는 주소는 회사 도메인만 받고, 비우면 계정 주소를 쓴다', () => {
    expect(normalizeSenderInput({ accountEmail: 'Howtom@howtom.co.kr' }, ['howtom.co.kr']).value).toEqual({ accountEmail: 'howtom@howtom.co.kr', fromEmail: 'howtom@howtom.co.kr', fromName: 'HOWTOM' });
    expect(normalizeSenderInput({ accountEmail: 'howtom@howtom.co.kr', fromEmail: 'x@gmail.com' }, ['howtom.co.kr']).error).toBeTruthy();
  });
  it('Gmail에 등록되고 확인된 주소만 보낼 수 있다', () => {
    const list = [{ sendAsEmail: 'howtom@howtom.co.kr', isPrimary: true }, { sendAsEmail: 'Report@howtom.co.kr', verificationStatus: 'accepted' }, { sendAsEmail: 'wait@howtom.co.kr', verificationStatus: 'pending' }];
    expect(['howtom', 'report', 'wait', 'none'].map(n => canSendAs(list, `${n}@howtom.co.kr`))).toEqual([true, true, false, false]);
  });
  it('받는 사람·파일을 확인한다', () => {
    expect(normalizeReportMail({ ...mail, to: ['a@b.co', 'A@b.co', ' '] }).value?.to).toEqual(['A@b.co']);
    for (const bad of [{ to: [] }, { to: ['a@b.co\r\nBcc: x@y.co'] }, { to: ['a@b.co,c@d.co'] }, { to: Array.from({ length: 11 }, (_, i) => `a${i}@b.co`) }, { subject: ' ' }, { text: '' }, { filename: 'a.exe' }, { pdf: 'AAAA' }]) {
      expect(normalizeReportMail({ ...mail, ...bad }).error, JSON.stringify(bad)).toBeTruthy();
    }
  });
  it('한글 제목을 75자 이하 조각으로 나누고 그대로 되돌릴 수 있다', () => {
    const subject = '[HOWTOM] 아주 긴 광고주 이름 주식회사 2026-12 월간 보고서 😀 입니다';
    const encoded = encodeHeader(subject);
    expect(encoded.split('\r\n ').every(l => l.length <= 75)).toBe(true);
    expect(decode(encoded)).toBe(subject);
    expect(encodeHeader('Hello')).toBe('Hello');
  });
  it('머리글에 줄바꿈을 끼워 넣을 수 없고 첨부가 그대로 들어간다', () => {
    const raw = buildMime({ fromName: '하우투엠"\r\nBcc: x@y.co', fromEmail: 'report@howtom.co.kr', to: ['a@b.co'], replyTo: 'kim@howtom.co.kr', subject: 'x\r\nBcc: z@y.co', text: '안녕', attachment: { filename: "보고'서.pdf", content: Buffer.from('%PDF-1.4 test') } }).toString();
    const head = raw.slice(0, raw.indexOf('\r\n\r\n'));
    expect(head).not.toMatch(/^Bcc:/m);
    expect(head).toMatch(/^Reply-To: kim@howtom\.co\.kr$/m);
    expect(raw).toContain(`filename*=UTF-8''${encodeURIComponent('보고')}%27${encodeURIComponent('서')}.pdf`);
    expect(raw).toContain(pdf);
  });
  it('위임 범위가 빠졌으면 무엇을 고칠지 알려준다', () => {
    expect(sendErrorText(401, { error: 'unauthorized_client' })).toMatch(/메일 보내기 범위/);
  });
});
