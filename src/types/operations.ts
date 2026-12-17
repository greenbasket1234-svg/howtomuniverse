export type PlatformKey =
  | 'meta' | 'naver' | 'google' | 'karrot' | 'kakao' | 'tiktok'
  | 'youtube' | 'instagram' | 'blog';

export const PLATFORM_LABEL: Record<PlatformKey, string> = {
  meta: 'Meta', naver: 'Naver', google: 'Google', karrot: 'Karrot', kakao: 'Kakao',
  tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', blog: 'Blog',
};

export type CampaignStatus = 'on' | 'off' | 'scheduled' | 'review' | 'error' | 'unsupported';
export type Campaign = {
  id: string;
  advertiserId: string;
  platform: PlatformKey;
  name: string;           // 캠페인명
  adgroupName?: string | null; // 광고그룹명(네이버) 또는 광고세트명(메타) — null이면 캠페인 레벨
  accountName: string;
  /** Meta 광고계정 ID(광고주에 계정이 여러 개일 때 어느 계정 캠페인인지 구분). */
  adAccountId?: string;
  budget: number;
  budgetType: 'daily' | 'total';
  startAt: string;
  endAt?: string;
  status: CampaignStatus;
  campaignType?: string;
  schedule?: { onAt?: string; offAt?: string; repeat?: string; rules?: string[] };
  lastSyncedAt?: string;
  /** 'adset'이면 캠페인 예산 없이 세트마다 예산을 씁니다(Meta ABO). */
  budgetLevel?: 'campaign' | 'adset';
  /** 구글 공유 예산 여부(공유 예산은 여기서 수정하지 않음) */
  sharedBudget?: boolean;
  level?: 'campaign' | 'adset' | 'adgroup';
  parentCampaignId?: string;
  capability: { upload: boolean; toggle: boolean; schedule: boolean; budgetEdit: boolean };
  /** 같은 광고계정이 연결된 다른 광고주 ID들(서버가 중복 캠페인을 한 줄로 합칠 때 채움) */
  sharedAdvertiserIds?: string[];
};

/** 광고그룹(네이버) 또는 광고세트(Meta) 하위 행 */
export type AdGroupRow = {
  id: string;
  name: string;
  level: 'adgroup' | 'adset';
  budget: number;
  budgetType: 'daily' | 'total';
  status: CampaignStatus;
  platform: PlatformKey;
  advertiserId: string;
  parentCampaignId: string;
  /** 'campaign'이면 캠페인 예산을 함께 씁니다(Meta CBO·구글 광고그룹) */
  budgetLevel?: 'campaign' | 'adset';
  startAt?: string;
  endAt?: string;
  cpcBid?: number;
  optimizationGoal?: string;
  /** 선택 기간 성과 합계(동기화된 데이터 기준). 데이터가 없으면 null */
  metrics?: { impressions: number; clicks: number; spend: number; dbCount: number; purchases: number; revenue: number } | null;
  capability: { upload: boolean; toggle: boolean; schedule: boolean; budgetEdit: boolean };
};

export type FunnelMetricKey =
  | 'spend' | 'impressions' | 'reach' | 'clicks' | 'ctr' | 'cpc' | 'cpm'
  | 'leads' | 'validLeads' | 'contracts' | 'clickToLeadRate' | 'validLeadRate'
  | 'leadToContractRate' | 'validLeadToContractRate' | 'costPerLead'
  | 'costPerValidLead' | 'costPerContract' | 'signUps' | 'itemViews'
  | 'addToCarts' | 'checkoutStarts' | 'purchases' | 'purchaseValue'
  | 'signUpRate' | 'addToCartRate' | 'checkoutRate' | 'purchaseConversionRate'
  | 'costPerPurchase' | 'averageOrderValue' | 'roas';

export type FunnelMetricDefinition = {
  key: FunnelMetricKey;
  label: string;
  group: 'traffic' | 'lead' | 'commerce' | 'cost' | 'revenue';
  format: 'number' | 'currency' | 'percent';
};

export type FunnelRow = {
  platform: PlatformKey;
  status: 'connected' | 'pending' | 'unsupported';
  values: Partial<Record<FunnelMetricKey, number>>;
};

export type MetricView = {
  id: string;
  advertiserId: string;
  name: string;
  selectedMetrics: FunnelMetricKey[];
  isDefault?: boolean;
};

export type SlotType = 'campaign' | 'creative' | 'report' | 'promotion' | 'event';
export type SlotStatus = 'planned' | 'confirmed' | 'approval' | 'in_progress' | 'completed' | 'delayed' | 'cancelled' | 'conflict';
export type ScheduleSlot = {
  id: string;
  advertiserId: string;
  title: string;
  type: SlotType;
  platform?: PlatformKey;
  startAt: string;
  endAt: string;
  owner: string;
  status: SlotStatus;
  note?: string;
};

export type SeasonEventType = 'weather' | 'holiday' | 'season' | 'brand';
export type SeasonEvent = {
  id: string;
  date: string;
  title: string;
  type: SeasonEventType;
  region?: string;
  severity?: 'info' | 'warning' | 'critical';
  recommendation?: string;
};
