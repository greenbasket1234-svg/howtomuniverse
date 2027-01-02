import { describe, expect, it } from 'vitest';
import { publicPlan, planFeatureList, UNIVERSE_PRO_FEATURES, mergePlanEntitlements, cleanRequestNote, requestView, decisionError } from '../../lib/subscriptionRequests.mjs';
import { metaLeadsOpen, menuKeysWithMetaLeads } from '../utils/subscriptionMenu';
import { MY_PLAN_GROUP } from '../layouts/useVisibleMenuGroups';
import { UNIVERSE_PRO_FEATURES as CLIENT_PRO_FEATURES } from '../features/paidPlan/universePro';

const PRO_LINES = UNIVERSE_PRO_FEATURES.map((f: { key: string; label: string }) => ({ key: f.key, label: f.label, limit: null }));

const plan = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-1111-1111-111111111111', tenant_id: 'tenant-secret', name: 'INSIGHT', description: '분석까지',
  monthly_price: '290000', vat_included: false, status: 'active',
  entitlements: [
    { featureKey: 'automation', enabled: true },
    { featureKey: 'content.blog', enabled: true, limit: 10 },
    { featureKey: 'content.document', enabled: false, limit: 3 },
    { featureKey: 'ai.content', enabled: true },
  ],
  ...over,
});

describe('유니버스 PRO 기능 목록(2026-12-31)', () => {
  it('서버 상품 목록과 화면 안내 창이 같은 기능 목록을 쓴다', () => {
    expect(CLIENT_PRO_FEATURES).toEqual(UNIVERSE_PRO_FEATURES);
    const labels = CLIENT_PRO_FEATURES.map(f => f.label).join(' ');
    for (const word of ['AI 오늘의 조치', 'AI 예약 비서', 'AI 예산 추천', '자동화 규칙', '카카오 메시지 CRM', '경쟁사 광고 보드', '잠재고객 양식 자동 연동']) expect(labels).toContain(word);
  });
});

describe('광고주에게 보여줄 상품', () => {
  it('판매중 상품만, 내부 값 없이', () => {
    const p = publicPlan(plan());
    expect(p).toEqual({
      id: '11111111-1111-1111-1111-111111111111', name: 'INSIGHT', description: '분석까지', monthlyPrice: 290000, vatIncluded: false,
      features: [
        { key: 'automation', label: '유니버스 PRO', limit: null },
        ...PRO_LINES,
        { key: 'content.blog', label: '블로그', limit: 10 },
        { key: 'ai.content', label: 'AI 생성 크레딧', limit: null },
      ],
    });
    expect(JSON.stringify(p)).not.toContain('tenant-secret');
    expect(publicPlan(plan({ status: 'draft' }))).toBeNull();
    expect(publicPlan(plan({ status: 'archived' }))).toBeNull();
    expect(publicPlan(plan({ monthly_price: null }))?.monthlyPrice).toBeNull();
    expect(planFeatureList(null)).toEqual([]);
  });

  it('월 한도가 0건인 기능은 상품 카드에서 뺀다(무제한·1건 이상은 그대로)', () => {
    const list = planFeatureList([
      { featureKey: 'automation', enabled: true },
      { featureKey: 'content.blog', enabled: true, limit: 60 },
      { featureKey: 'content.video-script', enabled: true, limit: 0 },
      { featureKey: 'content.document', enabled: true, limit: '0' },
      { featureKey: 'content.ad-creation', enabled: true, limit: 0 },
      { featureKey: 'ai.content', enabled: true, limit: '5' },
      { featureKey: 'content.blog-integration', enabled: true },
    ]);
    expect(list).toEqual([
      { key: 'automation', label: '유니버스 PRO', limit: null },
      ...PRO_LINES,
      { key: 'content.blog', label: '블로그', limit: 60 },
      { key: 'ai.content', label: 'AI 생성 크레딧', limit: 5 },
      { key: 'content.blog-integration', label: '블로그 외부 연동', limit: null },
    ]);
  });
});

describe('상품 적용 시 기능 권한 합치기', () => {
  it('상품 값은 바꾸고 직접 고른 메뉴·메타 잠재고객 등은 둔다', () => {
    const merged = mergePlanEntitlements(
      { blogEnabled: false, automationEnabled: true, menuKeys: ['dashboard', 'meta-leads'], sheetExport: { on: true } },
      { blogEnabled: true, blogPostsPerMonth: 5, automationEnabled: false },
    );
    expect(merged).toEqual({ blogEnabled: true, blogPostsPerMonth: 5, automationEnabled: false, menuKeys: ['dashboard', 'meta-leads'], sheetExport: { on: true } });
    expect(mergePlanEntitlements(null, { blogEnabled: true })).toEqual({ blogEnabled: true });
  });
});

describe('신청 처리', () => {
  const pending = { status: 'pending' };
  it('대기 중인 신청만, 승인은 판매중 상품일 때만', () => {
    expect(decisionError(null, 'approve', plan())).toBeTruthy();
    expect(decisionError({ status: 'approved' }, 'reject', null)).toBe('이미 처리된 신청이에요.');
    expect(decisionError(pending, 'approve', null)).toContain('지워져서');
    expect(decisionError(pending, 'approve', plan({ status: 'archived' }))).toContain('판매중이 아니라');
    expect(decisionError(pending, 'approve', plan())).toBeNull();
    expect(decisionError(pending, 'reject', null)).toBeNull();
  });
  it('메모는 다듬고 500자까지', () => {
    expect(cleanRequestNote('  다음 달부터  ')).toBe('다음 달부터');
    expect(cleanRequestNote('   ')).toBeNull();
    expect(cleanRequestNote(42)).toBeNull();
    expect(cleanRequestNote('가'.repeat(600))).toHaveLength(500);
  });
  it('화면용 모양에는 신청자 ID가 없다', () => {
    const v = requestView({ id: 'r1', advertiser_id: 'a1', plan_id: null, plan_name: 'VIEW', monthly_price: '99000', status: 'weird', note: null,
      requested_by: 'user-1', requested_by_name: '다방이사', created_at: '2026-12-15T00:00:00Z' });
    expect(v).toMatchObject({ id: 'r1', advertiserId: 'a1', planName: 'VIEW', monthlyPrice: 99000, status: 'pending', requestedByName: '다방이사' });
    expect(JSON.stringify(v)).not.toContain('user-1');
  });
});

describe('계약·구독의 메타 잠재고객 스위치', () => {
  it('메뉴를 고른 적 없으면 등급 기본 메뉴에 더해서 켠다', () => {
    const keys = menuKeysWithMetaLeads({}, 'VIEW', true);
    expect(keys).toContain('meta-leads');
    expect(keys).toContain('dashboard');
    expect(metaLeadsOpen({ menuKeys: keys })).toBe(true);
  });
  it('끄면 그것만 빼고 다른 메뉴는 그대로', () => {
    expect(menuKeysWithMetaLeads({ menuKeys: ['dashboard', 'meta-leads', 'campaigns'] }, 'VIEW', false)).toEqual(['dashboard', 'campaigns']);
    expect(menuKeysWithMetaLeads({ menuKeys: ['dashboard', 'meta-leads'] }, 'VIEW', true)).toEqual(['dashboard', 'meta-leads']);
    expect(metaLeadsOpen({ menuKeys: ['dashboard'] })).toBe(false);
    expect(metaLeadsOpen(null)).toBe(false);
  });
});

describe('광고주 계정의 구독·플랜 메뉴', () => {
  it('내 계정 > 구독·플랜으로 /my-plan에 간다', () => {
    expect(MY_PLAN_GROUP.label).toBe('내 계정');
    expect(MY_PLAN_GROUP.items.map(i => [i.label, i.path])).toEqual([['구독·플랜', '/my-plan'], ['매체 연결', '/my-media']]);
  });
});
