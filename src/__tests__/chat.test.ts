import { describe, expect, it } from 'vitest';
import {
  canDeleteMessage, canEditMessage, chatAccess, chatEnabled, dmKeyOf, fileDownloadHeaders, isMuted, messageFromRow, muteUntilFrom,
  normalizeAuditReason, normalizeBody, normalizeChatFile, normalizeClientId, normalizeRoomName, normalizeUserKeys, pushMessageFor, roomTitle, searchPattern,
} from '../../lib/hub/chat.mjs';

const staff = { id: '11111111-1111-4111-8111-111111111111', status: 'active', isAdvertiserAccount: false, advertiserIds: null };

describe('사내 채팅 규칙', () => {
  it('켜기 스위치는 1·true·on 만', () => {
    expect(chatEnabled({ CHAT_ENABLED: '1' })).toBe(true);
    expect(chatEnabled({ CHAT_ENABLED: 'true' })).toBe(true);
    expect(chatEnabled({})).toBe(false);
    expect(chatEnabled({ CHAT_ENABLED: '0' })).toBe(false);
  });

  it('쓸 수 있는 사람: 대표·전체 광고주 직원, 나머지는 막음', () => {
    expect(chatAccess({ isOwner: true, status: 'active' }).allowed).toBe(true);
    expect(chatAccess(staff).allowed).toBe(true);
    expect(chatAccess({ ...staff, isAdvertiserAccount: true }).reason).toBe('advertiser');
    expect(chatAccess({ ...staff, rentcarPartnerId: 3, isAdvertiserAccount: true }).reason).toBe('partner');
    expect(chatAccess({ ...staff, status: 'disabled' }).reason).toBe('inactive');
    expect(chatAccess(staff, { employmentStatus: 'left' }).reason).toBe('left');
    expect(chatAccess({ ...staff, advertiserIds: ['x'] }).reason).toBe('scope');
    expect(chatAccess({ ...staff, advertiserIds: ['x'] }, { ownerEnabled: true }).allowed).toBe(true);
    expect(chatAccess(null).allowed).toBe(false);
  });

  it('1:1 방 키는 순서와 상관없이 같고, 자기 자신과는 없음', () => {
    expect(dmKeyOf('owner', 'abc')).toBe(dmKeyOf('abc', 'owner'));
    expect(dmKeyOf('a', 'a')).toBeNull();
  });

  it('본문: 줄바꿈 유지, 빈 글·4000자 초과는 거절', () => {
    expect(normalizeBody('  \n안녕\n  둘째 줄  \n').value).toBe('안녕\n  둘째 줄');
    expect(normalizeBody('   ').error).toBeTruthy();
    expect(normalizeBody('', { allowEmpty: true }).value).toBe('');
    expect(normalizeBody('가'.repeat(4001)).error).toBeTruthy();
  });

  it('방 이름·사람 키·clientId 확인', () => {
    expect(normalizeRoomName('  프로젝트  방 ').value).toBe('프로젝트 방');
    expect(normalizeRoomName('').error).toBeTruthy();
    expect(normalizeUserKeys(['owner', 'OWNER', 'bad', '22222222-2222-4222-8222-222222222222']).value).toEqual(['owner', '22222222-2222-4222-8222-222222222222']);
    expect(normalizeClientId('abc')).toBeNull();
    expect(normalizeClientId('cid-123456')).toBe('cid-123456');
  });

  it('파일: 실행 파일·10MB 초과 거절, 이상한 형식은 내려받기용', () => {
    const data = Buffer.from('hello').toString('base64');
    expect(normalizeChatFile({ name: 'x.exe', data }).error).toBeTruthy();
    expect(normalizeChatFile({ name: 'a/b.txt', mime: 'text/plain', data }).value.name).toBe('a_b.txt');
    expect(normalizeChatFile({ name: 'a.txt', mime: 'nope', data }).value.mime).toBe('application/octet-stream');
    expect(normalizeChatFile({ name: 'big', data: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') }).error).toBeTruthy();
    expect(fileDownloadHeaders({ name: 'p.png', mime: 'image/png' }, { inline: true })['Content-Disposition']).toMatch(/^inline/);
    expect(fileDownloadHeaders({ name: 'p.svg', mime: 'image/svg+xml' }, { inline: true })['Content-Disposition']).toMatch(/^attachment/);
    expect(fileDownloadHeaders({ name: 'p.svg', mime: 'image/svg+xml' })['Content-Type']).toBe('application/octet-stream');
  });

  it('수정은 5분 안 내 메시지만, 삭제는 내 메시지만', () => {
    const now = Date.parse('2026-12-26T10:10:00Z');
    const msg = { sender_key: 'me', kind: 'text', created_at: '2026-12-26T10:06:00Z' };
    expect(canEditMessage(msg, 'me', now)).toBe(true);
    expect(canEditMessage({ ...msg, created_at: '2026-12-26T10:04:00Z' }, 'me', now)).toBe(false);
    expect(canEditMessage(msg, 'you', now)).toBe(false);
    expect(canDeleteMessage(msg, 'me')).toBe(true);
    expect(canDeleteMessage({ ...msg, deleted_at: 'x' }, 'me')).toBe(false);
    expect(canDeleteMessage({ ...msg, kind: 'system' }, 'me')).toBe(false);
  });

  it('알림 끄기 기간', () => {
    const now = new Date('2026-12-26T12:00:00Z'); // 한국 21시
    expect(muteUntilFrom('1h', now).value.toISOString()).toBe('2026-12-26T13:00:00.000Z');
    expect(muteUntilFrom('today', now).value.toISOString()).toBe('2026-12-26T15:00:00.000Z');
    expect(muteUntilFrom(null).value).toBeNull();
    expect(muteUntilFrom('week').error).toBeTruthy();
    expect(isMuted('2026-12-26T13:00:00Z', now)).toBe(true);
    expect(isMuted(null, now)).toBe(false);
  });

  it('알림 내용: 1:1은 보낸 사람이 제목, 그룹은 "이름: 앞 40자"', () => {
    const dm = pushMessageFor({ room: { id: 'r', kind: 'dm' }, senderName: '김직원', body: '안녕하세요' });
    expect(dm).toEqual({ title: '김직원', body: '안녕하세요', url: '/work/chat?room=r' });
    const g = pushMessageFor({ room: { id: 'r', kind: 'group', name: '영업팀' }, senderName: '박영업', body: '가'.repeat(50), extra: 2 });
    expect(g.title).toBe('영업팀');
    expect(g.body).toBe(`박영업: ${'가'.repeat(40)}… 외 2개`);
    expect(pushMessageFor({ room: { id: 'r', kind: 'dm' }, senderName: 'x', body: '', fileCount: 2 }).body).toBe('파일 2개를 보냈어요');
  });

  it('검색어·감사 사유', () => {
    expect(searchPattern('a').error).toBeTruthy();
    expect(searchPattern('100%').value).toBe('%100\\%%');
    expect(normalizeAuditReason('짧음').error).toBeTruthy();
    expect(normalizeAuditReason('분쟁 확인 요청').value).toBe('분쟁 확인 요청');
  });

  it('삭제된 메시지는 내용과 파일을 비워서 보냄', () => {
    const m = messageFromRow({ id: 5, room_id: 'r', sender_key: 'a', kind: 'file', body: '비밀', created_at: new Date(), deleted_at: new Date() }, [{ id: 'f', name: 'x', mime: 'image/png', size: 3 }]);
    expect(m.body).toBe('');
    expect(m.files).toEqual([]);
    expect(m.deleted).toBe(true);
  });

  it('1:1 방 제목은 상대 이름, 퇴사면 표시', () => {
    expect(roomTitle({ kind: 'dm' }, [{ key: 'me', name: '나' }, { key: 'b', name: '박영업' }], 'me')).toBe('박영업');
    expect(roomTitle({ kind: 'dm' }, [{ key: 'me', name: '나' }, { key: 'b', name: '박영업', left: true }], 'me')).toBe('박영업 (퇴사)');
    expect(roomTitle({ kind: 'group', name: '프로젝트' }, [], 'me')).toBe('프로젝트');
  });
});
