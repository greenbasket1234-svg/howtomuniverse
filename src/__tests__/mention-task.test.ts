import { describe, expect, it } from 'vitest';
import { mentionTaskFrom, parseDue, tidyTitle } from '../features/chat/mentionTask';

const members = [{ key: 'y', name: '윤지영' }, { key: 'j', name: '조한나' }];
// 2026-12-29(화) 11:00 한국 시간
const at = '2026-12-29T02:00:00Z';
const make = (body: string, mentions = ['y']) => mentionTaskFrom({ body, mentions, members, createdAt: at });
const due = (t: string) => { const r = parseDue(t, '2026-12-29', '11:00'); return [r.dueOn, r.dueTime]; };

describe('멘션 → 할 일 제안', () => {
  it('대표님 예시 그대로', () => {
    expect(make('땡큐파머스 대방어 셋팅해주세요 @윤지영')).toEqual({ title: '땡큐파머스 대방어 셋팅', note: '', assignees: ['y'], dueOn: null, dueTime: null });
  });
  it('마감이 있으면 빼서 마감일로', () => {
    expect(make('@윤지영님 내일 오후 3시까지 땡큐파머스 소재 교체 부탁드립니다!')).toMatchObject({ title: '땡큐파머스 소재 교체', dueOn: '2026-12-30', dueTime: '15:00' });
    expect(make('@윤지영 1/5(화)까지 보고서 보내주세요')).toMatchObject({ title: '보고서 보내주세요', dueOn: '2027-01-05' });
  });
  it('내용의 일부인 날짜는 제목에 남겨요', () => {
    expect(make('@윤지영 내일 미팅 자료 준비해주세요')).toMatchObject({ title: '내일 미팅 자료 준비', dueOn: '2026-12-30' });
  });
  it('부탁이 아니거나 부른 사람이 없으면 제안하지 않아요', () => {
    expect(make('@윤지영 고생하셨어요 감사합니다')).toBeNull();
    expect(make('@윤지영 확인했어요')).toBeNull();
    expect(make('셋팅해주세요', [])).toBeNull();
    expect(make('@전체 확인해주세요', ['all'])).toBeNull();
    expect(make('@윤지영 해주세요')).not.toBeNull();
    expect(make('@윤지영 까지')).not.toBeNull();
  });
  it('여러 명·여러 줄', () => {
    const r = make('@윤지영 @조한나\n배너 시안 확인 부탁드려요\n링크는 아래에 있어요', ['y', 'j']);
    expect(r).toMatchObject({ title: '배너 시안 확인', assignees: ['y', 'j'] });
    expect(r!.note).toContain('링크는 아래에');
  });
});

describe('마감 읽기', () => {
  it('날짜', () => {
    expect(due('오늘까지')).toEqual(['2026-12-29', null]);
    expect(due('내일모레까지')).toEqual(['2026-12-31', null]);
    expect(due('금요일까지')).toEqual(['2027-01-01', null]);
    expect(due('다음 주 월요일까지')).toEqual(['2027-01-04', null]);
    expect(due('이번주까지')).toEqual(['2027-01-01', null]);
    expect(due('1월 5일까지')).toEqual(['2027-01-05', null]);
    expect(due('31일까지')).toEqual(['2026-12-31', null]);
    expect(due('5일까지')).toEqual(['2027-01-05', null]);
  });
  it('시간', () => {
    expect(due('4시까지')).toEqual(['2026-12-29', '16:00']);
    expect(due('오전 9시까지')).toEqual([null, null]);
    expect(due('내일 10시 반까지')).toEqual(['2026-12-30', '10:30']);
    expect(due('내일 14:30까지')).toEqual(['2026-12-30', '14:30']);
  });
  it('마감이 아닌 숫자·지난 날짜는 무시해요', () => {
    expect(due('1/2 크기로 줄여 주세요')).toEqual([null, null]);
    expect(due('매주 월요일 보고 해주세요')).toEqual([null, null]);
    expect(due('이번 주 월요일 자료')).toEqual([null, null]);
    expect(due('2시간 안에')).toEqual([null, null]);
    expect(due('12월 20일 매출 정리해주세요')).toEqual([null, null]);
  });
});

it('제목 다듬기: 뜻이 사라지면 그대로', () => {
  expect(tidyTitle('날짜 정해주세요')).toBe('날짜 정해주세요');
  expect(tidyTitle('광고 전달 좀 부탁드려요~ 감사합니다!')).toBe('광고 전달');
});
