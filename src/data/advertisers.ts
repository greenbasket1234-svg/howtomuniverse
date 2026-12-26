export const CHANNELS = ['Meta', '네이버', '구글', '당근', '틱톡', '카카오'] as const;
export type Channel = typeof CHANNELS[number];
export type LinkStatus = '연결됨' | '미연동' | '토큰 만료' | '권한 오류' | '수집 실패';

export type AccountLink = {
  channel: Channel;
  accountName?: string;
  accountId?: string;
  /** 연결된 광고계정 전부(첫 번째 = accountId). 지금은 Meta만 여러 개를 연결할 수 있습니다. */
  accountIds?: string[];
  status: LinkStatus;
  lastSync?: string;
  /** 마지막 수집이 실패했을 때의 이유. 성공하면 비워집니다. */
  lastError?: string;
  keyRegistered?: boolean;
};

export type StoreChannel = 'cafe24' | 'naver_store';
export type StoreLink = {
  channel: StoreChannel;
  status: LinkStatus;
  accountId?: string;  // cafe24: mall_id, naver_store: application_id
  lastSync?: string;
  lastError?: string;
  rowCount?: number;
};

export type Advertiser = {
  id: string;
  name: string;
  monthlyBudget: number;
  color: string;
  initial: string;
  links: AccountLink[];
  storeLinks: StoreLink[];  // 카페24·네이버 스마트스토어 연동 상태
  industry?: string;
  website?: string;
  phone?: string;
  address?: string;
  // 사업자등록번호 - 오토포스트 Pro 등 외부 제휴 API의 좌석 생성 기준입니다.
  businessRegNo?: string;
  // 오토포스트 Pro가 요구하는 업종 코드(영문). HOWTOM 자체 업종(위 industry, 한글)에서
  // 자동 매핑되지만, 제휴사가 새 업종을 추가해주면 여기에 직접 그 코드를 입력해 덮어씁니다.
  autopostProIndustry?: string;
  // 이메일로 초대했고 광고주가 아직 정보를 넣지 않았으면 'invited'(광고주 목록에 '정보 입력 대기').
  onboardingStatus?: 'invited' | 'active';
  inviteEmail?: string;
  inviteExpiresAt?: string;
  // 확인 요청·공유 자료 알림 메일을 광고주 포털 계정에 보낼지(기본 켜짐). 설정 > 메일 발송이 있어야 실제로 나가요.
  mailNoticesEnabled?: boolean;
};

export const DEFAULT_ADVERTISERS: Advertiser[] = [];

// useAdvertisers() 훅이 서버에서 데이터를 받아올 때마다 saveAdvertisers()를 호출해
// 이 캐시를 채웁니다. 리액트 훅을 쓸 수 없는 순수 로직 파일(controlStore/contentStore/
// assetStore 등)은 이 캐시를 통해 실제 광고주 데이터를 읽습니다 - 단, 화면이 최소 한 번
// useAdvertisers()로 데이터를 불러온 "이후"에만 값이 채워집니다(그 전에는 빈 배열).
let cachedAdvertisers: Advertiser[] = [];

/** 광고주 데이터의 Source of Truth는 백엔드입니다. 브라우저에는 업무 데이터를 영구 저장하지 않고,
 * useAdvertisers() 훅이 마지막으로 받아온 결과를 메모리에만 캐시해서 돌려줍니다. */
export function loadAdvertisers(): Advertiser[] {
  return cachedAdvertisers;
}

export function saveAdvertisers(advertisers: Advertiser[]): void {
  cachedAdvertisers = advertisers;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('adcc:advertisers-changed', { detail: advertisers }));
}
