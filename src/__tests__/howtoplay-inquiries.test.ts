import { describe, expect, it } from 'vitest';
import { howtoPlayKind, howtoPlayView, planHowtoPlayUpdate } from '../../lib/howtoPlayInquiries.mjs';
import { rentcarPartnerCanCall } from '../../lib/rentcarLeads.mjs';
import { shouldShowFilterBar } from '../data/sidebarMenuItems';
import { activeUniverseGroup, universeMenuGroups } from '../data/universeMenu';

describe('HOWTO PLAY 문의', () => {
  it('회사 직원 메뉴의 맨 아래 서비스에 있고 광고주 선택칸은 숨긴다', () => {
    // 맨 아래 서비스 묶음: 하우투카 → HOWTO PLAY → 그린바스켓
    const group = universeMenuGroups[universeMenuGroups.length - 2];
    expect(group).toMatchObject({ key: 'howtoplay', label: 'HOWTO PLAY', staffOnly: true });
    expect(activeUniverseGroup('/howtoplay/inquiries')).toBe('howtoplay');
    expect(shouldShowFilterBar('/howtoplay/inquiries')).toBe(false);
  });
  it('하우투카 상담 업체 계정은 부를 수 없다', () => {
    expect(rentcarPartnerCanCall('/api/howtoplay/inquiries')).toBe(false);
  });
  it('종류마다 다른 칸을 같은 모양으로 맞춘다', () => {
    const lesson = howtoPlayView('lesson', { id: 3, guardian_name: '보호자', guardian_phone: '01000000000', child_grade: '초등 1~2학년', goal: '기본기', region: '송파구', schedule: '주말 오전', status: 'new', ref_code: 'kim' });
    expect(lesson).toMatchObject({ id: '3', name: '보호자', phone: '01000000000', source: '코치 공유 kim', memo: null });
    expect(lesson.details[0]).toEqual({ label: '코치', value: '추천 요청' });
    expect(howtoPlayView('coach', { id: 1, name: '코치', regions: ['송파구', '하남시'], age_groups: [] }).details).toEqual([{ label: '지역', value: '송파구, 하남시' }]);
    const brand = howtoPlayView('marketing', { id: 1, contact_name: '담당', lead_type: 'brand', minor_included: true });
    expect(brand.details.map(d => d.label)).toEqual(['유형', '확인']);
  });
  it('그 종류에 있는 상태만 받고, 보낸 칸만 바꾼다', () => {
    expect(planHowtoPlayUpdate('lesson', { status: 'trial' }).value).toEqual({ status: 'trial', setMemo: false, memo: null });
    expect(planHowtoPlayUpdate('coach', { memo: ' ' }).value).toEqual({ status: null, setMemo: true, memo: null });
    for (const [kind, body] of [['coach', { status: 'trial' }], ['lesson', {}], ['lesson', null], ['lesson', { memo: 1 }], ['constructor', { status: 'new' }]] as const) {
      expect(planHowtoPlayUpdate(kind, body).error).toBeTruthy();
    }
    expect(howtoPlayKind('__proto__')).toBeNull();
  });
});
