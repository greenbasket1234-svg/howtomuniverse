// 1단계 첫 사업 권한: 지금 실제로 쓸 수 있는 범위를 그대로 옮깁니다(넓히지도 줄이지도 않음).
// - ad(유니버스 광고 업무), car(하우투카 메뉴), play(HOWTO PLAY 메뉴): 회사 직원 계정 전부.
//   (하우투카·HOWTO PLAY 화면은 지금도 직원에게만 열리고, 서버의 기존 권한 확인은 그대로 남습니다.)
// - studio: 지금 콘텐츠제작소 로그인 규칙을 통과하는 직원만 - 담당 광고주가 전체(또는 비어 있음)이거나,
//   담당 광고주 중 한 곳이라도 CONTENT PRO 구독이거나 계약·구독에서 '콘텐츠 제작소' 메뉴를 켠 경우.
// - gb(그린바스켓 관리자): 지금은 대표 비상 계정만 쓰므로 아무에게도 주지 않습니다.
// 되돌리기: 002_seed_unit_memberships.down.sql (이 시드가 넣은 줄만 지움)
const SEED = 'seed-002';

function planTier(planName) {
  const upper = String(planName || '').toUpperCase();
  if (upper.includes('CONTENT PRO')) return 3;
  if (upper.includes('INSIGHT')) return 2;
  if (upper.includes('VIEW')) return 1;
  return 0;
}
function studioTier(row) {
  const keys = row?.entitlements?.menuKeys;
  const tier = planTier(row?.plan_name);
  return Array.isArray(keys) && keys.includes('content-studio') ? Math.max(tier, 3) : tier;
}

export async function up(client) {
  const staff = (await client.query(
    `SELECT u.id::text AS id, m.advertiser_ids FROM public.app_users u JOIN public.app_memberships m ON m.user_id = u.id
      WHERE u.is_advertiser_account = false AND to_jsonb(u)->>'rentcar_partner_id' IS NULL`)).rows;
  const subs = (await client.query(
    `SELECT DISTINCT ON (advertiser_id) advertiser_id::text AS advertiser_id, plan_name, entitlements
       FROM public.advertiser_subscriptions ORDER BY advertiser_id, updated_at DESC`)).rows;
  const tierByAdvertiser = new Map(subs.map(r => [r.advertiser_id, studioTier(r)]));
  for (const s of staff) {
    const advIds = (s.advertiser_ids || []).map(String);
    const studio = advIds.length === 0 || advIds.some(id => (tierByAdvertiser.get(id) || 0) >= 3);
    const units = ['ad', 'car', 'play', ...(studio ? ['studio'] : [])];
    for (const unit of units) {
      await client.query(
        `INSERT INTO hub.unit_memberships (user_id, unit_code, role, granted_by) VALUES ($1::uuid, $2, 'member', $3) ON CONFLICT (user_id, unit_code) DO NOTHING`,
        [s.id, unit, SEED]);
    }
  }
}
