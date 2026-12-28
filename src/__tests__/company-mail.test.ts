import { describe, it, expect } from 'vitest';
import { decodeMailText, isAttachmentId, isMessageId, mailDetail, mailErrorInfo, mailListQuery, resolveMailbox } from '../../lib/companyMail.mjs';

const domains = ['howtom.co.kr'];
const b64 = (s: string | Uint8Array) => Buffer.from(s as string).toString('base64url');

describe('누가 어떤 메일함을 보는지', () => {
  it('직원은 확인된 본인 메일함만', () => {
    const me = { isOwner: false, ownMailbox: 'kim@howtom.co.kr', domains };
    expect(resolveMailbox({ ...me, requested: '' })).toEqual({ mailbox: 'kim@howtom.co.kr', other: false });
    expect(resolveMailbox({ ...me, requested: 'KIM@howtom.co.kr' })).toEqual({ mailbox: 'kim@howtom.co.kr', other: false });
    expect(resolveMailbox({ ...me, requested: 'boss@howtom.co.kr' })).toEqual({ error: 'forbidden' });
    expect(resolveMailbox({ isOwner: false, ownMailbox: null, requested: '', domains })).toEqual({ error: 'not_linked' });
    expect(resolveMailbox({ isOwner: false, ownMailbox: null, requested: 'kim@howtom.co.kr', domains })).toEqual({ error: 'forbidden' });
  });
  it('대표는 회사 도메인 전체, 다른 사람 것이면 other=true(기록 대상)', () => {
    const boss = { isOwner: true, ownMailbox: 'howtom@howtom.co.kr', domains };
    expect(resolveMailbox({ ...boss, requested: 'kim@howtom.co.kr' })).toEqual({ mailbox: 'kim@howtom.co.kr', other: true });
    expect(resolveMailbox({ ...boss, requested: 'howtom@howtom.co.kr' })).toEqual({ mailbox: 'howtom@howtom.co.kr', other: false });
    for (const bad of ['a@gmail.com', 'a@evil.howtom.co.kr', 'a@howtom.co.kr.evil.com', 'a b@howtom.co.kr']) expect(resolveMailbox({ ...boss, requested: bad })).toEqual({ error: 'bad_address' });
  });
});

describe('메일 읽기', () => {
  it('본문과 첨부를 나누고, 첨부로 붙은 글 파일은 본문에 섞지 않음', () => {
    const d = mailDetail({ id: 'abc', internalDate: '1798000000000', labelIds: ['UNREAD'], snippet: 'a &amp; b', payload: { mimeType: 'multipart/mixed', headers: [{ name: 'Subject', value: '제목' }], parts: [
      { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64('안녕') } }, { mimeType: 'text/html', body: { data: b64('<p>안녕</p>') } }] },
      { mimeType: 'text/plain', filename: 'memo.txt', body: { attachmentId: 'att1', size: 10 } },
    ] } });
    expect(d).toMatchObject({ subject: '제목', text: '안녕', html: '<p>안녕</p>', unread: true, snippet: 'a & b', attachments: [{ id: 'att1', name: 'memo.txt', size: 10 }] });
  });
  it('EUC-KR 본문도 읽음', () => { expect(decodeMailText(b64(Uint8Array.from([0xb0, 0xa1])), 'text/plain; charset="euc-kr"')).toBe('가'); });
  it('주소에 넣는 값 확인', () => {
    expect(isMessageId('18c0ffee12345678')).toBe(true); expect(isMessageId('../x')).toBe(false);
    expect(isAttachmentId('ANGjdJ_-9')).toBe(true); expect(isAttachmentId('a/b')).toBe(false);
    expect(mailListQuery({ folder: 'all', q: ' 견적 ', pageToken: 'a&b' }).toString()).toBe(new URLSearchParams({ maxResults: '20', q: '견적' }).toString());
  });
  it('설정 전 오류와 없는 메일함을 구분', () => {
    expect(mailErrorInfo(401, { error: 'unauthorized_client' }).code).toBe('MAIL_NOT_AUTHORIZED');
    expect(mailErrorInfo(400, { error: 'invalid_grant' }).code).toBe('MAILBOX_NOT_FOUND');
    expect(mailErrorInfo(403, { error: { message: 'Gmail API has not been used in project 1 before or it is disabled.' } }).code).toBe('GMAIL_API_OFF');
  });
});
