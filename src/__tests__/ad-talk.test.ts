import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error mjs
import * as lib from '../../lib/adTalk.mjs';
import { checkTalkFiles, TALK_KIND_LABEL, TALK_STATUS_LABEL, talkDay, type TalkItem } from '../utils/adTalkApi';

const input = { advertiserId: 'a1', kind: 'budget', title: ' 예산  올리기 ', budgetAmount: '50,000', dueOn: '2027-01-10' };

describe('광고 소통방', () => {
  it('화면과 서버의 이름표, schema.sql의 표가 같다', () => {
    expect(TALK_KIND_LABEL).toEqual(lib.TALK_KIND_LABEL);
    expect(TALK_STATUS_LABEL).toEqual(lib.TALK_STATUS_LABEL);
    expect(readFileSync('db/schema.sql', 'utf8')).toContain(lib.AD_TALK_TABLES_SQL.trim());
  });
  it('새 요청 입력을 검사한다', () => {
    expect(lib.parseTalkCreate(input).value).toMatchObject({ title: '예산 올리기', budgetAmount: 50000, budgetType: 'daily', dueOn: '2027-01-10' });
    expect(lib.parseTalkCreate({ ...input, budgetAmount: '' }).error).toBeTruthy();
    expect(lib.parseTalkCreate({ ...input, dueOn: '2027-02-31' }).error).toBeTruthy();
    expect(lib.parseTalkCreate({ ...input, kind: 'toString' }).error).toBeTruthy();
    // 예산 조정이 아니면 금액을 저장하지 않는다
    expect(lib.parseTalkCreate({ ...input, kind: 'creative' }).value.budgetAmount).toBeNull();
  });
  it('광고주는 확인 차례에만 승인·수정 요청하고, 시작 전 자기 요청만 취소한다', () => {
    const adv = (current: string, next: string, note = '', fromAdvertiser = true) => Boolean(lib.checkStatusChange({ isAdvertiser: true, current, next, note, fromAdvertiser }).ok);
    expect(adv('review', 'done')).toBe(true);
    expect(adv('review', 'in_progress')).toBe(false);
    expect(adv('review', 'in_progress', '글자를 키워 주세요')).toBe(true);
    expect(adv('in_progress', 'done')).toBe(false);
    expect(adv('requested', 'cancelled')).toBe(true);
    expect(adv('requested', 'cancelled', '', false)).toBe(false);
    expect(adv('in_progress', 'cancelled')).toBe(false);
    expect(adv('review', 'on_hold')).toBe(false);
  });
  it('직원은 요청됨으로 되돌리는 것만 빼고 바꿀 수 있다', () => {
    const staff = (current: string, next: string) => Boolean(lib.checkStatusChange({ isAdvertiser: false, current, next }).ok);
    expect(staff('requested', 'in_progress')).toBe(true);
    expect(staff('done', 'in_progress')).toBe(true);
    expect(staff('in_progress', 'requested')).toBe(false);
    expect(staff('done', 'done')).toBe(false);
  });
  it('수정은 만든 쪽만 끝나기 전까지, 광고주 삭제는 시작 전·취소한 자기 요청만', () => {
    const item = (status: string, fromAdvertiser = true, deletedAt: string | null = null) => ({ status, fromAdvertiser, deletedAt });
    expect(lib.canEditTalk(item('requested'), true)).toBe(true);
    expect(lib.canEditTalk(item('requested'), false)).toBe(false);
    expect(lib.canEditTalk(item('done'), true)).toBe(false);
    expect(lib.canTrashTalk(item('requested'), true)).toBe(true);
    expect(lib.canTrashTalk(item('in_progress'), true)).toBe(false);
    expect(lib.canTrashTalk(item('requested', false), true)).toBe(false);
    expect(lib.canTrashTalk(item('done'), false)).toBe(true);
    expect(lib.canTrashTalk(item('done', true, 'x'), false)).toBe(false);
  });
  it('달력에는 희망 날짜, 없으면 한국 시간으로 요청한 날에 놓인다', () => {
    expect(talkDay({ dueOn: '2027-01-10', createdAt: '2027-01-02T16:00:00Z' } as TalkItem)).toBe('2027-01-10');
    expect(talkDay({ dueOn: '', createdAt: '2027-01-02T16:00:00Z' } as TalkItem)).toBe('2027-01-03');
  });
  it('파일 크기를 먼저 확인한다', () => {
    expect(checkTalkFiles([{ name: 'a', size: 1000 }])).toBe('');
    expect(checkTalkFiles([{ name: 'a', size: 6 * 1024 * 1024 }])).toContain('5MB');
  });
});
