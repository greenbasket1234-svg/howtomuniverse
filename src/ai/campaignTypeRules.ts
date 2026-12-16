// 캠페인 유형별 분석 기준(설정 > AI 설정)의 기본값과, 저장된 기준을 실제로 쓸 값으로 정리하는 함수.
//
// 기준 문구에 들어간 숫자는 업계 표준이 아니라 HOWTOM 팀이 고쳐 쓰라고 넣어 둔 "시작값"입니다.
// 광고주별 KPI(목표 CPA·ROAS·DB 단가)가 있으면 AI가 그 값을 먼저 쓰도록 문구에 적어 두었습니다.
//
// 저장 규칙:
// - 회사(테넌트)가 기준을 한 번도 저장하지 않았거나, 예전 기본 3종을 손대지 않고 그대로 저장한 경우에만
//   새 기본값을 씁니다.
// - 한 글자라도 고쳐 저장한 회사의 기준은 그대로 둡니다(덮어쓰지 않음). 새 기본 유형은 설정 화면의
//   "빠진 기본 기준 추가" 버튼으로 직접 넣을 수 있습니다.

/** 예전(2026-12 이전) 기본값. 이 값과 완전히 같으면 "손대지 않은 기본값"으로 봅니다. */
export const LEGACY_DEFAULT_CAMPAIGN_TYPE_RULES: Record<string, string> = {
  '트래픽·도달·인지도 캠페인': 'CPC·CTR 기준으로 판단합니다. 전환이 KPI가 아니므로 전환 없음 경고를 내지 않습니다. CPC가 높거나 CTR이 낮으면 소재/타깃을 점검하세요.',
  '전환·구매·리드 캠페인': 'CPA·ROAS·전환수 기준으로 판단합니다. 클릭이 10회 이상 발생했으나 전환이 없으면 랜딩·타깃·전환 추적을 점검하세요.',
  '쇼핑 캠페인': 'ROAS·구매전환수 기준으로 판단합니다. 상품 피드 상태와 가격 경쟁력도 함께 검토하세요.',
};

export const DEFAULT_CAMPAIGN_TYPE_RULES: Record<string, string> = {
  '검색광고 (네이버 파워링크·구글 검색)': [
    '핵심 지표: 키워드별 클릭·CPC·CTR·전환수·CPA(매출이 있으면 ROAS).',
    '판단 시작값: 클릭 20회 이상인데 전환 0건인 키워드를 먼저 짚습니다. 같은 캠페인 평균보다 CPA가 1.5배 이상 높은 키워드는 입찰 조정 검토 후보로 봅니다.',
    '브랜드 키워드(광고주·상품명)와 일반 키워드는 나눠서 봅니다. 브랜드 키워드는 원래 성과가 좋게 나오므로 둘을 합쳐 평가하지 않습니다.',
    '점검 순서: 검색 의도와 맞는 키워드인지 → 제외 키워드 → 광고 문구와 랜딩 일치 → 순위·입찰가.',
    'CTR이 낮으면 문구·확장소재를, CPC가 오르면 경쟁 입찰을 의심하되 원인으로 확정하지 않습니다.',
  ].join('\n'),
  '쇼핑 캠페인 (쇼핑검색·구글 쇼핑·실적 최대화·카탈로그)': [
    '핵심 지표: ROAS·구매 전환수·매출·CPC.',
    '판단 시작값: 광고주 목표 ROAS가 있으면 그 기준, 없으면 같은 광고주의 다른 쇼핑 캠페인 평균과 비교합니다. 광고비는 쓰이는데 구매가 0건인 상품·소재·키워드를 먼저 찾습니다.',
    '점검: 상품 피드(품절·가격·대표 이미지·상품명 키워드), 가격 경쟁력, 리뷰 수, 제외 키워드.',
    'ROAS가 높은데 광고비 비중이 작으면 증액 검토안을, ROAS가 낮은데 광고비 비중이 크면 입찰·예산 축소 검토안을 냅니다.',
  ].join('\n'),
  '전환·구매 캠페인': [
    '핵심 지표: 구매 전환수·CPA·ROAS·CVR. 장바구니·회원가입은 보조 지표로 봅니다.',
    '판단 시작값: 광고주 목표 CPA·ROAS가 있으면 그 기준, 없으면 같은 광고주의 다른 캠페인 평균과 비교합니다.',
    '클릭 30회 이상인데 구매 0건이면 랜딩·결제 흐름·전환 추적(픽셀/전환 API)을 먼저 의심합니다. 장바구니는 있는데 구매가 없으면 결제 단계 이탈 가능성을 봅니다.',
    '전환 10건 미만이거나 신뢰도가 "데이터 부족"이면 증액·중단을 권하지 말고 "데이터를 더 모은 뒤 판단"으로 적습니다.',
    '메타 광고세트가 학습 단계(주간 전환 약 50건 전)로 보이면 자주 고치면 성과가 흔들릴 수 있으니 수정은 한 번에 묶어서 제안합니다.',
  ].join('\n'),
  '리드(DB) 수집 캠페인 (잠재고객 양식·상담 신청)': [
    '핵심 지표: DB 전환수·DB당 비용(CPA)·CVR. 구매 전환과 ROAS로는 평가하지 않습니다.',
    '판단 시작값: 광고주 목표 DB 단가가 있으면 그 기준, 없으면 같은 광고주의 다른 캠페인 평균 DB 단가보다 1.3배 이상 비싸면 점검 후보로 봅니다.',
    '클릭 20회 이상인데 DB 0건이면 양식(문항 수·필수 항목)·랜딩·전환 추적 연결을 점검합니다.',
    'DB 수가 많아도 질(상담 연결률·중복·허수)이 낮을 수 있습니다. 품질 데이터가 없으면 "DB 품질 확인 필요"로 적고 증액을 단정하지 않습니다.',
    '잠재고객 양식과 랜딩페이지 신청이 섞여 있으면 따로 비교합니다.',
  ].join('\n'),
  '트래픽·도달·인지도 캠페인 (브랜드검색·플레이스·파워컨텐츠 포함)': [
    '핵심 지표: CTR·CPC·클릭수. 전환·CPA·ROAS는 이 캠페인의 목표가 아니므로 전환이 없어도 문제로 지적하지 않습니다.',
    '판단 시작값: 메타 피드 CTR 1% 미만, 검색형(브랜드검색 등) CTR 2% 미만이면 소재·타깃 점검 후보입니다. 같은 캠페인 안에서 CPC가 다른 광고세트·소재보다 1.5배 이상 높으면 원인을 짚습니다.',
    '점검 순서: 소재 피로(같은 소재를 오래 썼는지) → 타깃 범위 → 게재 위치 → 입찰.',
    '노출·도달·빈도·CPM이 제공되지 않았으면 그 값을 추정해서 말하지 않습니다.',
  ].join('\n'),
  '영상 조회 캠페인 (유튜브·메타 동영상)': [
    '핵심 지표: 조회수·조회당 비용·시청 완료율·CTR. 전환은 보조 지표로만 봅니다.',
    '조회·시청 지표가 제공되지 않았으면 성과를 판단하지 말고 "영상 지표 연동 필요"로 적습니다.',
    '점검: 첫 3초 안에 핵심을 보여 주는지, 영상 길이, 게재 위치.',
  ].join('\n'),
};

function sameRules(a: Record<string, string>, b: Record<string, string>): boolean {
  const ak = Object.keys(a); const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every(k => Object.prototype.hasOwnProperty.call(b, k) && String(a[k]).trim() === String(b[k]).trim());
}

/** 저장된 기준이 없거나 기본값(예전·지금)을 그대로 저장했으면 true - 이때는 늘 최신 기본값을 씁니다. */
export function isUncustomizedCampaignTypeRules(saved?: Record<string, string> | null): boolean {
  if (!saved || !Object.keys(saved).length) return true;
  return sameRules(saved, LEGACY_DEFAULT_CAMPAIGN_TYPE_RULES) || sameRules(saved, DEFAULT_CAMPAIGN_TYPE_RULES);
}

/** 화면과 AI 프롬프트가 실제로 쓸 유형별 기준. */
export function resolveCampaignTypeRules(saved?: Record<string, string> | null): Record<string, string> {
  if (isUncustomizedCampaignTypeRules(saved)) return { ...DEFAULT_CAMPAIGN_TYPE_RULES };
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(saved || {})) { if (k.trim() && String(v || '').trim()) cleaned[k] = String(v); }
  return Object.keys(cleaned).length ? cleaned : { ...DEFAULT_CAMPAIGN_TYPE_RULES };
}

/** 지금 기준에 없는 기본 유형만 골라 돌려줍니다(같은 이름은 건드리지 않음). */
export function missingDefaultCampaignTypeRules(current: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(DEFAULT_CAMPAIGN_TYPE_RULES).filter(([k]) => !Object.prototype.hasOwnProperty.call(current, k)));
}

/**
 * 캠페인 유형 코드·캠페인명으로 어느 기본 기준에 가까운지 추정합니다.
 * AI에게 "추정"으로만 알려 주고, 실제로 어떤 기준을 적용할지는 AI가 목록에서 고르게 합니다.
 */
export function guessCampaignTypeGroup(campaignType?: string, campaignName?: string, mediaName?: string): string {
  const t = String(campaignType || '').trim();
  const T = t.toUpperCase();
  const name = String(campaignName || '').toLowerCase();
  const media = String(mediaName || '').toLowerCase();
  if (['쇼핑검색', '쇼핑', '실적 최대화', 'SHOPPING', 'PERFORMANCE_MAX', 'CATALOG_SALES', 'PRODUCT_CATALOG_SALES'].includes(T) || ['쇼핑검색', '쇼핑', '실적 최대화'].includes(t)) return '쇼핑';
  if (['브랜드검색', '플레이스', '파워컨텐츠'].includes(t) || ['BRAND_SEARCH', 'PLACE', 'POWER_CONTENTS', 'TRAFFIC', 'REACH', 'BRAND_AWARENESS', 'ENGAGEMENT', 'POST_ENGAGEMENT', 'PAGE_LIKES', 'LINK_CLICKS', 'OUTCOME_TRAFFIC', 'OUTCOME_AWARENESS', 'OUTCOME_ENGAGEMENT'].includes(T)) return '트래픽·도달·인지도';
  if (['동영상(YouTube)', '동영상 조회'].includes(t) || ['VIDEO', 'VIDEO_VIEWS'].includes(T)) return '영상 조회';
  if (['파워링크', '검색'].includes(t) || ['WEB_SITE', 'SEARCH'].includes(T)) return '검색광고';
  if (['LEAD_GENERATION', 'OUTCOME_LEADS'].includes(T)) return '리드(DB) 수집';
  if (['CONVERSIONS', 'OUTCOME_SALES'].includes(T)) return '전환·구매';
  // 유형 코드가 없으면(메타 등) 캠페인명으로 추정합니다.
  if (/잠재|리드|lead|db|상담|신청|문의/.test(name)) return '리드(DB) 수집';
  if (/카탈로그|catalog|쇼핑|shopping|어드밴티지\+?\s*쇼핑|asc/.test(name)) return '쇼핑';
  if (/구매|전환|매출|sales|conversion|purchase/.test(name)) return '전환·구매';
  if (/동영상|영상|video|조회/.test(name)) return '영상 조회';
  if (/트래픽|traffic|도달|reach|인지도|awareness|참여|engagement/.test(name)) return '트래픽·도달·인지도';
  if (/네이버|구글|google|naver/.test(media) && /키워드|검색|search|파워링크/.test(name)) return '검색광고';
  return '';
}
