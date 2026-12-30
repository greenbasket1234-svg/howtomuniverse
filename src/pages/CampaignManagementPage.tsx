import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Power, CalendarClock, RefreshCw, Search, Plus, ExternalLink, Pencil, ChevronRight, ChevronDown, SlidersHorizontal, X, Lock, Sparkles } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge } from '../components/Badge';
import { ChannelTag } from '../components/ChannelTag';
import { MediaLogo } from '../components/MediaLogo';
import { CampaignTypeTag } from '../components/ChannelTag';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { PLATFORM_LABEL, type Campaign, type PlatformKey, type AdGroupRow } from '../types/operations';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { scopeCampaignsToAdvertiserFilter } from '../utils/campaignAdvertiser';
import { apiFetch } from '../hooks/useApi';
import { automationApi, ruleScheduleSummary, nextRunAt, type AutomationRule } from '../automation/automationApi';
import { useAutomationAdvertiserScope } from '../automation/advertiserScope';
import { metricQuery } from '../hooks/useMetrics';
import type { CampaignMetricRow } from '../types/metrics';
import { splitHighLowPerformers } from '../utils/performanceScoring';
import { configuredKpiMode, guessKpiMode, KPI_MODE_LABEL, KPI_SOURCE_LABEL, type KpiMode, type KpiSource } from '../utils/kpiMode';
import { salesChannelOf, salesChannelRuleFor, SALES_CHANNEL_LABEL, SALES_CHANNELS, type SalesChannel } from '../utils/salesChannel';
import { CampaignAiChat, type AiChatTarget } from './CampaignAiChat';
import { CampaignAdsView, type CampaignAdRow } from './CampaignAdsView';
import { NaverCampaignCreateModal } from './NaverCampaignCreateModal';
import { useAutomationPlan } from '../utils/automationPlan';
import { AI_PRO_NOTICE, PaidPlanModal } from '../features/paidPlan/PaidPlanNotice';
import { ADSET_PLATFORMS, BudgetEditor, BudgetText, RoasText, CpaText, kpiHeaders, CampaignAdSetsView, childLevelLabel, formatDateTime, formatSyncTime, statusLabel, statusTone } from './CampaignAdSetsView';

const platforms = Object.entries(PLATFORM_LABEL) as [PlatformKey,string][];
/** 매체별 가능 작업 줄에 기본으로 보여줄 매체(캠페인이 있는 매체는 따로 더해집니다). */
const CORE_CAPABILITY_PLATFORMS: PlatformKey[] = ['meta','naver','google','karrot','kakao'];
const SHOW_OFF_KEY='howtom-campaigns-show-off';
const KPI_VIEW_KEY='howtom-campaigns-kpi-view';
const SALES_CHANNEL_KEY='howtom-campaigns-sales-channel';
type ScheduleTarget = { targetType:'campaign'|'adset'; id:string; name:string; channel:string; advertiserId:string; allowBudget:boolean };
export function CampaignManagementPage() {
  const [rawRows,setRows] = useState<Campaign[]>([]);
  const [loadFailures,setLoadFailures]=useState<{label:string;error:string}[]>([]);
  const [loadNotices,setLoadNotices]=useState<{label:string;message:string}[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [campaignError,setCampaignError]=useState('');
  const [advertisers]=useAdvertisers();
  // 2026-12-30: 예약(ON/OFF·예산)과 AI 예약 비서는 AI 광고 관리(PRO) 기능입니다. 유료 플랜이 없는 광고주 계정은
  // 버튼에 자물쇠를 붙이고, 누르면 구독 안내를 띄웁니다(서버도 예약 저장을 402로 막습니다).
  const plan=useAutomationPlan();
  const aiLocked=plan.gated&&!plan.allowed;
  const [proNotice,setProNotice]=useState(false);
  // 대시보드 성과 표에서 캠페인을 눌러 들어왔으면, 맨 앞 링크가 '대시보드'로 돌아갑니다.
  const location=useLocation();
  const navigate=useNavigate();
  const fromDashboard=typeof (location.state as {from?:unknown}|null)?.from==='string'?String((location.state as {from:string}).from):'';
  // 기본은 운영 중인 캠페인만 불러옵니다. 꺼진 캠페인이 너무 많아서, "꺼진 캠페인도 보기"를 켰을 때만 서버에서 함께 불러옵니다.
  const [showOff,setShowOffState] = useState(()=>{try{return sessionStorage.getItem(SHOW_OFF_KEY)==='1';}catch{return false;}});
  const setShowOff=(v:boolean)=>{setShowOffState(v);try{sessionStorage.setItem(SHOW_OFF_KEY,v?'1':'0');}catch{}};
  const [campaignsLoading,setCampaignsLoading] = useState(false);
  const reloadCampaigns=()=>{setCampaignError('');setCampaignsLoading(true);apiFetch<{rows:Campaign[];failures?:{label:string;error:string}[];notices?:{label:string;message:string}[]}>(`/campaigns?status=${showOff?'all':'active'}&withFailures=1`).then(live=>{setRows(live?.rows||[]);setLoadFailures(live?.failures||[]);setLoadNotices(live?.notices||[]);}).catch(error=>{setRows([]);setLoadFailures([]);setLoadNotices([]);setCampaignError(error instanceof Error?error.message:String(error))}).finally(()=>{setLoaded(true);setCampaignsLoading(false);});};
  useEffect(()=>{reloadCampaigns();},[showOff]);
  // 예약 작업(AI 자동화 → 예약 작업)에 저장된 캠페인 ON/OFF 규칙을 함께 불러옵니다 -
  // 예전엔 이 화면의 "일정 설정"이 로컬 상태에만 저장되고 서버에 전혀 반영되지 않았습니다.
  const [autoRules,setAutoRules]=useState<AutomationRule[]>([]);
  const reloadAutoRules=()=>{automationApi.rules.list('campaign').then(setAutoRules).catch(()=>setAutoRules([]));};
  useEffect(()=>{reloadAutoRules();},[]);
  // 아래 "AI 예약 · 대기 N건"과 위 "예약 대기" 카드는 상단에서 고른 광고주의 예약만 셉니다.
  // 예전엔 대기 건수는 모든 광고주 예약을 세고, 예약 대기 카드는 쓰이지 않는 캠페인 상태값을 세서 늘 0이었습니다(2026-12-20).
  const advScope=useAutomationAdvertiserScope();
  const scopedAutoRules=useMemo(()=>autoRules.filter(advScope.rule),[autoRules,advScope]);
  const rulesFor=(row:Campaign)=>autoRules.filter(r=>String(r.config?.targetId)===String(row.id)&&r.config?.channel===row.platform);
  const rulesForId=(targetId:string)=>autoRules.filter(r=>String(r.config?.targetId)===String(targetId));
  const ruleText=(list:AutomationRule[])=>list.length===0?'':`${ruleScheduleSummary(list[0])} · ${list[0].config?.action==='on'?'켜기':list[0].config?.action==='off'?'끄기':'예산 변경'}${list.length>1?` 외 ${list.length-1}개`:''}`;
  // 다른 인사이트 화면들과 같은 상단 기간 선택기(오늘/7일/30일 등)를 그대로 씁니다.
  const {range}=useMetricsQuery();
  const [perf,setPerf] = useState<CampaignMetricRow[]>([]);
  // 성과를 못 불러오면 예전엔 조용히 0으로 보였습니다 - 이유를 화면에 보여줍니다.
  const [perfError,setPerfError] = useState('');
  const reloadPerf=()=>apiFetch<{rows:CampaignMetricRow[]}>(`/metrics/campaigns?${metricQuery(range)}`).then(r=>{setPerf(r.rows||[]);setPerfError('');}).catch(error=>{setPerf([]);setPerfError(error instanceof Error?error.message:String(error));});
  useEffect(()=>{reloadPerf();},[range.from,range.to]);
  // 상단 전역 광고주 검색과 연결합니다 (화면마다 따로 있던 광고주 선택 드롭다운을 없애고 하나로 통일).
  const { filterValue } = useAdvertiserFilter();
  // 검색이 비어 있으면 matchesAdvertiserFilter가 모두 true라 첫 광고주가 골라졌습니다(동기화가 그 한 곳만 돌던 문제) - 비어 있으면 고르지 않습니다.
  const matchedAdvertiser = filterValue.trim() ? advertisers.find(a => matchesAdvertiserFilter(a.name, filterValue)) : undefined;
  const advertiserNameById = useMemo(()=>{const m=new Map<string,string>();for(const a of advertisers)m.set(String(a.id),a.name);return m;},[advertisers]);
  // 같은 광고계정이 광고주 여러 곳에 연결돼 있어도, 상단에서 고른 광고주 쪽으로 캠페인을 보여줍니다.
  const rows = useMemo(()=>scopeCampaignsToAdvertiserFilter(rawRows,id=>advertiserNameById.get(id),filterValue),[rawRows,advertiserNameById,filterValue]);
  // 매체별 가능 작업 줄: 주요 매체 + 지금 캠페인이 있는 매체만. 값은 캠페인 행의 실제 권한을 따릅니다.
  const capabilityPlatforms = useMemo(()=>{const used=new Set<PlatformKey>(rows.map(r=>r.platform)); return platforms.filter(([k])=>CORE_CAPABILITY_PLATFORMS.includes(k)||used.has(k));},[rows]);
  // 당근은 성과 수집(읽기 전용)만 연동돼 있어 ON/OFF·예약은 아직 안 됩니다. 카카오모먼트는 캠페인 켜기·끄기·예약이 됩니다(예산 수정은 아직).
  const READ_ONLY_PLATFORMS:PlatformKey[]=['karrot'];
  const capabilityOf=(key:PlatformKey)=>rows.find(r=>r.platform===key&&r.campaignType!=='메시지')?.capability ?? {toggle:!READ_ONLY_PLATFORMS.includes(key),schedule:!READ_ONLY_PLATFORMS.includes(key)};
  // "동기화" 버튼: 예전엔 캠페인 목록(상태·예산)만 다시 불러오고 소진·매출은 DB(아침 9시 자동 동기화 값)를
  // 그대로 보여줬습니다. 이제 지금 화면에 보이는 광고주의 "오늘" 캠페인 성과를 매체에서 바로 가져온 뒤 다시 그립니다.
  const [syncingToday,setSyncingToday]=useState(false);
  const [syncNote,setSyncNote]=useState('');
  const syncNow=async()=>{
    if(syncingToday) return;
    setSyncingToday(true);setSyncNote('');
    try{
      const ids=matchedAdvertiser?[String(matchedAdvertiser.id)]:[...new Set(rows.map(r=>String(r.advertiserId||'')).filter(Boolean))];
      const r=await apiFetch<{date:string;total:number;synced:{label:string}[];failed:{label:string;error:string}[];skipped:string[];syncedAt:string}>('/campaigns/sync-today',{method:'POST',body:JSON.stringify({advertiserIds:ids})});
      const time=new Date(r.syncedAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
      setSyncNote(r.failed.length?`${time} 오늘 데이터 반영 (${r.synced.length}개 계정 성공, 실패: ${r.failed.map(f=>f.label).join(', ')})`:`${time} 기준 오늘 데이터를 매체에서 새로 불러왔습니다 (${r.synced.length}개 계정).`);
    }catch(error){
      setSyncNote(`오늘 데이터 불러오기 실패: ${error instanceof Error?error.message:String(error)}`);
    }finally{
      await reloadPerf();
      reloadCampaigns();
      setSyncingToday(false);
    }
  };
  // AI 예약 채팅이 찾을 캠페인 목록: 꺼진 캠페인도 켜야 하므로, "꺼진 캠페인도 보기"가 꺼져 있으면
  // 전체 목록을 한 번 더 불러와(5분간 재사용) 씁니다. 상단에서 광고주를 골랐으면 그 광고주만 넘깁니다.
  const allCampaignsCache=useRef<{at:number;rows:Campaign[]}|null>(null);
  const getChatCampaigns=async():Promise<AiChatTarget[]>=>{
    let list=rows;
    if(!showOff){
      const cached=allCampaignsCache.current;
      if(cached&&Date.now()-cached.at<5*60_000) list=cached.rows;
      else{ list=(await apiFetch<Campaign[]>('/campaigns?status=all'))||[]; allCampaignsCache.current={at:Date.now(),rows:list}; }
    }
    const scoped=scopeCampaignsToAdvertiserFilter(list,id=>advertiserNameById.get(id),filterValue);
    // 선택 기간 성과와 KPI 기준도 함께 넘깁니다(AI 추천이 씁니다).
    return scoped.map(c=>{const p=perfOf(c);return {id:c.id,name:c.name,platform:c.platform,advertiserId:c.advertiserId,status:c.status,targetType:'campaign' as const,kpiMode:kpiOf(c).mode,
      metrics:{spend:p.spend,clicks:p.clicks,impressions:p.impressions,dbCount:p.dbCount,purchases:p.purchases,revenue:p.revenue}};});
  };
  // 세트 화면용: 지금 들어온 캠페인 + 그 아래 세트(꺼진 세트 포함)를 넘깁니다.
  // 소재 화면(?adset=)에서는 그 세트의 소재도 함께 넘깁니다(DB에 받아 둔 기간 성과·상태).
  const getDrillTargets=async():Promise<AiChatTarget[]>=>{
    const c=drillCampaign; if(!c) return [];
    const adsQuery=new URLSearchParams({campaignId:c.id,adgroupId:adsetKey,channel:c.platform,advertiserId:c.advertiserId,from:range.from,to:range.to});
    const adsPromise=adsetKey?apiFetch<{rows:CampaignAdRow[];adgroupName:string}>(`/campaigns/ads?${adsQuery.toString()}`):Promise.resolve(null);
    const q=new URLSearchParams({campaignId:c.id,channel:c.platform,advertiserId:c.advertiserId,status:'all',from:range.from,to:range.to});
    // 소재 화면에서는 세트 목록을 매체에서 못 받아도 소재는 고를 수 있게 합니다.
    const setsPromise=apiFetch<AdGroupRow[]>(`/campaigns/adgroups?${q.toString()}`).catch(e=>{if(adsetKey) return [];throw e;});
    const [setRows,ads]=await Promise.all([setsPromise,adsPromise]);
    const sets=setRows||[];
    const mode=kpiOf(c).mode; const p=perfOf(c);
    return [{id:c.id,name:c.name,platform:c.platform,advertiserId:c.advertiserId,status:c.status,targetType:'campaign',kpiMode:mode,
        metrics:{spend:p.spend,clicks:p.clicks,impressions:p.impressions,dbCount:p.dbCount,purchases:p.purchases,revenue:p.revenue}},
      ...(ads?.rows||[]).map(ad=>({id:ad.adId,name:ad.adName,platform:c.platform,advertiserId:c.advertiserId,status:ad.status,targetType:'creative' as const,parentName:ads?.adgroupName||c.name,kpiMode:mode,metrics:ad.metrics})),
      ...sets.map(ag=>({id:ag.id,name:ag.name,platform:ag.platform,advertiserId:ag.advertiserId||c.advertiserId,status:ag.status,targetType:'adset' as const,parentName:c.name,kpiMode:mode,
        metrics:ag.metrics?{spend:ag.metrics.spend,clicks:ag.metrics.clicks,impressions:ag.metrics.impressions,dbCount:ag.metrics.dbCount,purchases:ag.metrics.purchases,revenue:ag.metrics.revenue}:undefined}))];
  };
  // AI 추천에서 "OFF 해줘"로 실제로 끈 뒤: 캠페인 목록·세트 목록을 다시 불러옵니다.
  const [adsetReload,setAdsetReload]=useState(0);
  const afterAiToggle=()=>{allCampaignsCache.current=null;reloadCampaigns();setAdsetReload(n=>n+1);
  };
  const [platform,setPlatform] = useState<'all'|PlatformKey>('all');
  const [query,setQuery] = useState('');
  // 판매처(자사몰/스마트스토어) 필터 - 캠페인명 규칙으로 나눕니다(utils/salesChannel.ts). 고른 값은 다음 방문에도 유지됩니다.
  const [salesFilter,setSalesFilterState] = useState<'all'|SalesChannel>(()=>{try{const v=localStorage.getItem(SALES_CHANNEL_KEY);return v==='own'||v==='smartstore'?v:'all';}catch{return 'all';}});
  const setSalesFilter=(v:'all'|SalesChannel)=>{setSalesFilterState(v);try{localStorage.setItem(SALES_CHANNEL_KEY,v);}catch{}};
  const [showCreate,setShowCreate] = useState(false);
  const [schedule,setSchedule] = useState<ScheduleTarget|null>(null);
  // 인라인 예산 편집 상태
  const [editingBudget,setEditingBudget] = useState<string|null>(null);
  const [budgetSaving,setBudgetSaving] = useState(false);

  // 캠페인을 누르면 세트(광고그룹) 관리 화면으로 들어갑니다. 주소(?campaign=)에 남겨서
  // 브라우저 뒤로가기·새로고침에도 같은 캠페인 화면이 유지됩니다.
  const [searchParams,setSearchParams] = useSearchParams();
  const drillKey = searchParams.get('campaign') || '';
  const drillCampaign = useMemo(()=>{
    if(!drillKey) return null;
    const [p,...rest]=drillKey.split('~'); const id=rest.join('~');
    return rows.find(r=>r.platform===p&&r.id===id)||null;
  },[drillKey,rows]);
  // 주소로 바로 들어온 캠페인이 꺼진 캠페인이라 목록에 없으면, 꺼진 캠페인까지 불러와서 다시 찾습니다.
  useEffect(()=>{if(drillKey&&loaded&&!campaignsLoading&&!drillCampaign&&!showOff&&!campaignError)setShowOff(true);},[drillKey,loaded,campaignsLoading,drillCampaign,showOff,campaignError]);
  const openCampaign=(c:Campaign)=>{const next=new URLSearchParams(searchParams);next.set('campaign',`${c.platform}~${c.id}`);setSearchParams(next);window.scrollTo({top:0});};
  const closeCampaign=()=>{if(fromDashboard){navigate(fromDashboard);return;}const next=new URLSearchParams(searchParams);next.delete('campaign');next.delete('adset');setSearchParams(next);};
  // 세트(광고그룹)를 누르면 그 아래 소재 목록으로 들어갑니다(?adset=). 뒤로가기·새로고침에도 유지됩니다.
  const adsetKey = searchParams.get('adset') || '';
  // 대시보드에서 들어온 경우 세트·소재를 오가도 '대시보드로 돌아가기' 정보(state)를 유지합니다.
  const keepState=fromDashboard?{state:{from:fromDashboard}}:undefined;
  const openAdSet=(ag:AdGroupRow)=>{const next=new URLSearchParams(searchParams);next.set('adset',ag.id);setSearchParams(next,keepState);window.scrollTo({top:0});};
  const closeAdSet=()=>{const next=new URLSearchParams(searchParams);next.delete('adset');setSearchParams(next,keepState);};

  const saveBudget=async(c: Campaign, v:number)=>{
    setBudgetSaving(true);
    try{
      await apiFetch('/campaigns/budget',{method:'PATCH',body:JSON.stringify({id:c.id,targetType:'campaign',channel:c.platform,advertiserId:c.advertiserId,budget:v,budgetType:c.budgetType})});
      setRows(prev=>prev.map(r=>r.id===c.id?{...r,budget:v}:r));
      setEditingBudget(null);
    }catch(e){alert(e instanceof Error?e.message:'예산 변경에 실패했습니다.');}
    finally{setBudgetSaving(false);}
  };
  // 기본 정렬은 선택 기간 소진 금액이 큰 순서입니다(제일 많이 쓰는 캠페인이 맨 위).
  type SortKey='spend'|'result'|'eff'|'name'|'budget'|'status';
  const [sortKey,setSortKey] = useState<SortKey>('spend');
  const [sortDir,setSortDir] = useState<'asc'|'desc'>('desc');
  // 스마트폰 화면: 표 대신 캠페인 카드 목록을 보여주고, 매체·판매처·정렬·핵심 지표는 아래에서 올라오는 "필터" 창에 모읍니다.
  // PC 화면(701px 이상)은 이 상태를 쓰지 않습니다.
  const [filterSheetOpen,setFilterSheetOpen] = useState(false);
  const [openCard,setOpenCard] = useState<string|null>(null);
  const [capabilityOpen,setCapabilityOpen] = useState(false);
  useEffect(()=>{
    if(!filterSheetOpen) return;
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setFilterSheetOpen(false);};
    const prevOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    window.addEventListener('keydown',onKey);
    return ()=>{window.removeEventListener('keydown',onKey);document.body.style.overflow=prevOverflow;};
  },[filterSheetOpen]);

  // 선택 기간 성과를 캠페인에 붙입니다. 매체+캠페인 ID로 먼저 찾고, ID가 없는 경우에만 캠페인명으로 찾습니다.
  type Perf={spend:number;clicks:number;impressions:number;dbCount:number;purchases:number;revenue:number};
  const emptyPerf=():Perf=>({spend:0,clicks:0,impressions:0,dbCount:0,purchases:0,revenue:0});
  const perfIndex = useMemo(()=>{
    const byId = new Map<string, Perf>(), byName = new Map<string, Perf>();
    const add=(m:Map<string,Perf>,k:string,p:CampaignMetricRow)=>{const cur=m.get(k)||emptyPerf();cur.spend+=p.spend;cur.clicks+=p.clicks;cur.impressions+=p.impressions;cur.dbCount+=p.dbCount;cur.purchases+=p.purchases||0;cur.revenue+=p.revenue||0;m.set(k,cur);};
    for (const p of perf) { if (p.campaignId) add(byId, `${p.channel}|${p.campaignId}`, p); add(byName, p.campaignName, p); }
    return { byId, byName };
  },[perf]);
  const perfOf = (r: Campaign): Perf => perfIndex.byId.get(`${r.platform}|${r.id}`) || perfIndex.byName.get(r.name) || emptyPerf();
  const roasOf = (p: Perf) => p.spend ? p.revenue / p.spend * 100 : 0;

  // 광고주마다 핵심 지표가 다릅니다(쇼핑몰은 매출·ROAS, 이사·렌트카 같은 상담형은 DB 수·DB당 단가).
  // KPI 관리 목표 → 광고주 운영 유형 → 데이터(매출 유무) 순서로 정하고, 화면에서 직접 바꿀 수도 있습니다.
  const [kpiView,setKpiViewState]=useState<'auto'|KpiMode>(()=>{try{const v=localStorage.getItem(KPI_VIEW_KEY);return v==='revenue'||v==='db'?v:'auto';}catch{return 'auto';}});
  const setKpiView=(v:'auto'|KpiMode)=>{setKpiViewState(v);try{localStorage.setItem(KPI_VIEW_KEY,v);}catch{}};
  const advRevenue = useMemo(()=>{const m=new Map<string,number>();for(const p of perf)m.set(String(p.advertiserId),(m.get(String(p.advertiserId))||0)+(p.revenue||0));return m;},[perf]);
  const advertiserNameOf=(r:Campaign)=>advertisers.find(a=>a.id===r.advertiserId)?.name||'';
  // 설정값(브라우저 저장소)은 광고주마다 한 번만 읽어 둡니다(정렬할 때마다 다시 읽지 않도록).
  const configuredKpi = useMemo(()=>{const m=new Map<string,{mode:KpiMode;source:KpiSource}|null>();for(const a of advertisers)m.set(String(a.id),configuredKpiMode(a.name));return m;},[advertisers]);
  const kpiOf=(r:Campaign):{mode:KpiMode;source:KpiSource}=>{
    if(kpiView!=='auto')return{mode:kpiView,source:'manual'};
    return configuredKpi.get(String(r.advertiserId))||{mode:guessKpiMode(advRevenue.get(String(r.advertiserId))||0),source:'auto'};
  };
  const cpaOf=(p:Perf)=>p.dbCount?p.spend/p.dbCount:(p.spend?Number.MAX_SAFE_INTEGER:-1);
  const resultOf=(r:Campaign,p:Perf)=>kpiOf(r).mode==='db'?p.dbCount:p.revenue;
  const effOf=(r:Campaign,p:Perf)=>kpiOf(r).mode==='db'?cpaOf(p):roasOf(p);

  const channelOf=(name:string,advertiserId:unknown,channel:string)=>salesChannelOf(name,advertiserNameById.get(String(advertiserId))||'',channel);
  const filtered = useMemo(()=>{
    const list = rows.filter(r => {
      const advertiserName = advertiserNameById.get(String(r.advertiserId));
      return matchesAdvertiserFilter(advertiserName, filterValue) &&
        (platform==='all'||r.platform===platform) &&
        // 판매처 필터는 판매처 규칙이 있는 광고주(지금은 땡큐파머스)에만 적용합니다. 예전엔 대시보드에서 '자사몰'을 고르면
        // (같은 저장값을 씀) 규칙이 없는 광고주의 캠페인이 전부 걸러졌고, 판매처 선택 칸도 숨겨져 0개로만 보였습니다.
        (salesFilter==='all'||!salesChannelRuleFor(advertiserName)||channelOf(r.name,r.advertiserId,r.platform)===salesFilter) &&
        r.name.toLowerCase().includes(query.toLowerCase()) &&
        // 카카오 메시지는 보낸 날에만 비용이 생기므로, 고른 기간에 소진이 없는 메시지는 목록에서 뺍니다.
        !(r.campaignType==='메시지'&&!(perfOf(r).spend>0));
    });
    return [...list].sort((a,b) => {
      let diff: number;
      if (sortKey==='spend'||sortKey==='result'||sortKey==='eff'||sortKey==='budget') {
        const num = (r: Campaign) => { const p = perfOf(r); return sortKey==='spend' ? p.spend : sortKey==='result' ? resultOf(r,p) : sortKey==='eff' ? effOf(r,p) : r.budget; };
        diff = num(a) - num(b);
        if (diff === 0) diff = a.name.localeCompare(b.name, undefined, { numeric: true });
      } else {
        const text = (r: Campaign) => sortKey==='name' ? r.name : r.status;
        diff = text(a).localeCompare(text(b), undefined, { numeric: true });
      }
      return sortDir==='asc' ? diff : -diff;
    });
  },[rows,advertisers,filterValue,platform,query,salesFilter,advertiserNameById,sortKey,sortDir,perfIndex,kpiView,advRevenue,configuredKpi]);

  // 판매처별 소진·매출·ROAS 합계. 캠페인 목록이 아니라 선택 기간의 성과 데이터 전체로 계산하므로
  // 지금은 꺼져 있지만 기간 중에 돈을 쓴 캠페인까지 빠짐없이 들어갑니다. (상단 광고주·매체·캠페인명 검색은 그대로 반영)
  const salesTotals = useMemo(()=>{
    type T={spend:number;revenue:number;purchases:number;campaigns:Set<string>};
    const mk=():T=>({spend:0,revenue:0,purchases:0,campaigns:new Set()});
    const by:Record<SalesChannel|'none',T>={own:mk(),smartstore:mk(),none:mk()};
    const q=query.toLowerCase();
    for(const p of perf){
      const advName=advertiserNameById.get(String(p.advertiserId))||p.advertiserName||'';
      if(!matchesAdvertiserFilter(advName,filterValue))continue;
      if(platform!=='all'&&p.channel!==platform)continue;
      if(q&&!String(p.campaignName||'').toLowerCase().includes(q))continue;
      const t=by[salesChannelOf(p.campaignName||'',advName,p.channel)||'none'];
      t.spend+=p.spend||0;t.revenue+=p.revenue||0;t.purchases+=p.purchases||0;t.campaigns.add(`${p.channel}|${p.campaignId||p.campaignName}`);
    }
    return by;
  },[perf,advertiserNameById,filterValue,platform,query]);
  // 판매처 규칙이 있는 광고주의 캠페인이 화면에 있을 때만 판매처 열·합계를 보여줍니다.
  const hasSalesRules = salesTotals.own.campaigns.size+salesTotals.smartstore.campaigns.size>0 || rows.some(r=>matchesAdvertiserFilter(advertiserNameById.get(String(r.advertiserId)),filterValue)&&channelOf(r.name,r.advertiserId,r.platform)!==null);
  const totalOf=(keys:(SalesChannel|'none')[])=>keys.reduce((a,k)=>({spend:a.spend+salesTotals[k].spend,revenue:a.revenue+salesTotals[k].revenue,purchases:a.purchases+salesTotals[k].purchases}),{spend:0,revenue:0,purchases:0});
  // 상단 통합 매출: 판매처를 고르면 그 판매처 캠페인만 합칩니다.
  // 판매처 규칙이 있는 광고주가 화면에 없으면(판매처 선택 칸도 안 보임) 저장된 판매처 값은 무시합니다.
  const activeSales:'all'|SalesChannel = hasSalesRules?salesFilter:'all';
  const topTotal = totalOf(activeSales==='all'?['own','smartstore','none']:[activeSales]);
  const topLabel = activeSales==='all'?'통합':SALES_CHANNEL_LABEL[activeSales];
  const won=(n:number)=>`₩${Math.round(n).toLocaleString()}`;
  const roasPct=(t:{spend:number;revenue:number})=>t.spend?`${(t.revenue/t.spend*100).toFixed(0)}%`:'-';
  // 보이는 캠페인이 모두 같은 KPI면 열 이름을 그 KPI로, 섞여 있으면 "성과/효율"로 보여주고 칸마다 단위를 붙입니다.
  const visibleModes = new Set(filtered.map(r=>kpiOf(r).mode));
  const mixedKpi = visibleModes.size>1;
  const headerKpi:KpiMode = visibleModes.has('db')&&!mixedKpi?'db':'revenue';
  const kh = mixedKpi?{result:'성과',eff:'효율'}:kpiHeaders(headerKpi);
  // 광고주 한 곳만 보고 있을 때 어떤 기준으로 KPI를 정했는지 알려줍니다.
  const kpiNote = (()=>{const ids=new Set(filtered.map(r=>r.advertiserId));if(ids.size!==1||!filtered[0])return '';const k=kpiOf(filtered[0]);return `${advertiserNameOf(filtered[0])}: ${KPI_MODE_LABEL[k.mode]} 기준 (${KPI_SOURCE_LABEL[k.source]})`;})();
  // 숫자 열은 처음 누르면 큰 순(내림차순), 글자 열은 가나다순으로 정렬합니다.
  const toggleSort = (key: SortKey) => { if (sortKey===key) setSortDir(sortDir==='asc'?'desc':'asc'); else { setSortKey(key); setSortDir(key==='name'||key==='status'?'asc':'desc'); } };
  const sortArrow = (key: SortKey) => sortKey===key ? (sortDir==='asc'?' ▲':' ▼') : '';
  // 스마트폰 "필터" 창용: 기본값(전체 매체·전체 판매처·광고주 KPI·소진 금액 큰 순·운영 중만)과 다른 항목 수.
  const isTextSort = sortKey==='name'||sortKey==='status';
  const sortKeyLabel:Record<SortKey,string> = {spend:'소진 금액',result:kh.result,eff:kh.eff,budget:'예산',name:'캠페인명',status:'상태'};
  const sortDirLabel = (dir:'asc'|'desc') => isTextSort ? (dir==='asc'?'가나다순':'역순') : (dir==='desc'?'큰 순':'작은 순');
  const activeFilterCount = (platform!=='all'?1:0)+(hasSalesRules&&salesFilter!=='all'?1:0)+(kpiView!=='auto'?1:0)+(sortKey!=='spend'||sortDir!=='desc'?1:0)+(showOff?1:0);
  const resetMobileFilters = () => { setPlatform('all'); setSalesFilter('all'); setKpiView('auto'); setSortKey('spend'); setSortDir('desc'); if(showOff) setShowOff(false); };

  const withPerf = useMemo(()=>filtered.map(r=>{
    const advertiserName = advertisers.find(a => a.id === r.advertiserId)?.name || '';
    const p = perfOf(r);
    const totalConversions = p.dbCount + p.purchases;
    return { id:r.id, name:r.name, advertiserName, spend:p.spend, clicks:p.clicks, impressions:p.impressions, dbCount:p.dbCount, purchases:p.purchases, revenue:p.revenue,
      ctr: p.impressions?p.clicks/p.impressions*100:0, roas: roasOf(p), cvr: p.clicks?totalConversions/p.clicks*100:0 };
  }),[filtered,perfIndex,advertisers]);
  // ROAS·전환수·CVR·클릭수를 종합해서 판단합니다(ROAS 하나만 보지 않습니다).
  const { high: highPerf, low: lowPerf } = useMemo(()=>splitHighLowPerformers(withPerf, 8), [withPerf]);

  const stats = {
    total: filtered.length,
    on: filtered.filter(r=>r.status==='on').length,
    scheduled: scopedAutoRules.filter(r=>r.enabled&&nextRunAt(r)).length,
    issue: filtered.filter(r=>['error','unsupported'].includes(r.status)).length,
  };

  function toggle(row:Campaign) {
    if(!row.capability.toggle)return;
    const nextStatus=row.status==='on'?'off':'on';
    if(!confirm(`${row.name} 캠페인을 실제로 ${nextStatus==='off'?'중지':'재개'}할까요? 이 작업은 실제 광고 계정에 바로 반영됩니다.`))return;
    apiFetch('/campaigns',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,channel:row.platform,advertiserId:row.advertiserId,status:nextStatus})})
      .then(()=>setRows(prev=>prev.map(r=>r.id===row.id&&r.platform===row.platform?{...r,status:nextStatus}:r)))
      .catch(error=>alert(error instanceof Error?error.message:String(error)));
  }
  const scheduleCampaign=(c:Campaign)=>aiLocked?setProNotice(true):setSchedule({targetType:'campaign',id:c.id,name:c.name,channel:c.platform,advertiserId:c.advertiserId,allowBudget:c.capability.budgetEdit});
  const scheduleAdset=(ag:AdGroupRow)=>aiLocked?setProNotice(true):setSchedule({targetType:'adset',id:ag.id,name:ag.name,channel:ag.platform,advertiserId:ag.advertiserId,allowBudget:ag.capability.budgetEdit});

  const proModal = proNotice && <PaidPlanModal menuLabel="AI 광고 관리 · PRO" title={AI_PRO_NOTICE.title} body={AI_PRO_NOTICE.body} onClose={()=>setProNotice(false)}/>;
  // 잠긴 계정: 화면 아래 AI 예약 채팅 대신 PRO 안내 줄을 보여줍니다.
  const lockedAiBar = <button type="button" className="card cm-ai-locked" onClick={()=>setProNotice(true)}><Sparkles size={16}/><span><b>AI 예약 비서</b><small>"금요일 6시에 끄고 일요일 12시에 켜줘"처럼 말로 예약해요</small></span><em className="cm-pro-tag"><Lock size={11}/>PRO</em></button>;
  const scheduleModal = schedule && <TargetAutomationModal targetType={schedule.targetType} targetId={schedule.id} targetName={schedule.name} channel={schedule.channel} advertiserId={schedule.advertiserId} allowBudget={schedule.allowBudget} rules={rulesForId(schedule.id).filter(r=>!r.config?.channel||r.config.channel===schedule.channel)} onClose={()=>setSchedule(null)} onChanged={reloadAutoRules}/>;

  // ── 세트(광고그룹) 관리 화면 ──
  if (drillKey) {
    return <div>
      <PageHeader title={drillCampaign?(adsetKey?'소재 성과':`${childLevelLabel(drillCampaign.platform)} 관리`):'캠페인 관리'} description={adsetKey?'세트(광고그룹) 안의 소재별 이미지·문구와 기간 성과(CPC 포함)를 봅니다.':'캠페인 아래 세트(광고그룹)별 상태·예산·성과를 보고 바로 ON/OFF·예산을 바꿉니다.'} />
      {drillCampaign
        ? (adsetKey
          ? <CampaignAdsView campaign={drillCampaign} adgroupId={adsetKey} kpiMode={kpiOf(drillCampaign).mode} onBackToCampaigns={closeCampaign} onBack={closeAdSet} reloadSignal={adsetReload} backLabel={fromDashboard?'대시보드':undefined}/>
          : <CampaignAdSetsView campaign={drillCampaign} kpiMode={kpiOf(drillCampaign).mode} onBack={closeCampaign} onToggleCampaign={toggle} onSchedule={scheduleAdset} scheduleSummary={ag=>ruleText(rulesForId(ag.id))} reloadSignal={adsetReload} onOpenAdSet={openAdSet} backLabel={fromDashboard?'대시보드':undefined} scheduleLocked={aiLocked}/>)
        : <div className="card">{loaded?<>캠페인을 찾을 수 없습니다. 목록이 바뀌었거나 접근 권한이 없을 수 있습니다. <button className="btn" onClick={closeCampaign}>캠페인 전체로</button></>:'캠페인 불러오는 중...'}</div>}
      {scheduleModal}
      {proModal}
      {drillCampaign&&aiLocked&&lockedAiBar}
      {drillCampaign&&!aiLocked&&<><div style={{height:72}} aria-hidden/>
        <CampaignAiChat key={`${drillCampaign.platform}~${drillCampaign.id}~${adsetKey}`} scope={adsetKey?'creative':'adset'} scopeName={drillCampaign.name} getCampaigns={getDrillTargets} period={range} onToggled={afterAiToggle} advertiserNameOf={id=>advertiserNameById.get(String(id))||''} rules={scopedAutoRules} onChanged={reloadAutoRules}/></>}
    </div>;
  }

  return <div className="cm-page">
    <PageHeader title="캠페인 관리" description="매체별 캠페인을 한 곳에서 만들고, ON/OFF 및 날짜·시간 예약을 관리합니다. 캠페인을 누르면 세트(광고그룹) 관리로 들어갑니다."
      action={<div className="toolbar-actions"><button type="button" className="btn btn-primary" title="지금은 네이버 파워링크만 만들 수 있어요" onClick={()=>setShowCreate(true)}><Plus size={15}/>캠페인 만들기</button></div>} />
    <MetricsDateBar/>

    {campaignError&&<div className="card" style={{color:'#b91c1c',borderColor:'#fecaca'}}>{campaignError}</div>}
    {perfError&&<div className="card" style={{color:'#b91c1c',borderColor:'#fecaca'}}>캠페인 성과(소진·매출)를 불러오지 못했습니다: {perfError}</div>}
    {(()=>{const shown=loadFailures.filter(f=>matchesAdvertiserFilter(f.label,filterValue));return shown.length>0&&<div className="card" style={{color:'#b45309',borderColor:'#fde68a'}}>
      <b>일부 광고계정의 캠페인을 매체에서 불러오지 못했습니다.</b> 성과(소진 금액)는 저장된 값으로 보이지만, 아래 계정의 캠페인 목록은 빠져 있습니다.
      <ul style={{margin:'6px 0 0',paddingLeft:18}}>{shown.map((f,i)=><li key={i}><b>{f.label}</b>: {f.error}</li>)}</ul>
    </div>;})()}
    {/* 광고주를 골랐는데 캠페인이 0개면, 서버가 알려준 이유(연결 없음·상태·작업공간·매체 0개)를 보여줍니다. */}
    {(()=>{if(!filterValue.trim())return null;const shown=loadNotices.filter(n=>matchesAdvertiserFilter(n.label,filterValue));return shown.length>0&&<div className="card" style={{color:'#b45309',borderColor:'#fde68a'}}>
      <b>이 광고주의 캠페인이 보이지 않는 이유</b>
      <ul style={{margin:'6px 0 0',paddingLeft:18}}>{shown.map((n,i)=><li key={i}><b>{n.label}</b>: {n.message}</li>)}</ul>
    </div>;})()}
    <div className="summary-grid summary-grid-compact">
      <div className="summary-card"><div className="summary-card-label">{showOff?'전체 캠페인':'불러온 캠페인 (운영 중)'}</div><div className="summary-card-value">{stats.total}</div></div>
      <div className="summary-card"><div className="summary-card-label">운영 중</div><div className="summary-card-value text-success">{stats.on}</div></div>
      <div className="summary-card"><div className="summary-card-label">예약 대기</div><div className="summary-card-value text-accent">{stats.scheduled}</div></div>
      <div className="summary-card"><div className="summary-card-label">확인 필요</div><div className="summary-card-value text-danger">{stats.issue}</div></div>
    </div>
    <div className="summary-grid summary-grid-compact">
      <div className="summary-card"><div className="summary-card-label">{topLabel} 소진 금액</div><div className="summary-card-value">{won(topTotal.spend)}</div></div>
      <div className="summary-card"><div className="summary-card-label">{topLabel} 매출</div><div className="summary-card-value text-success">{won(topTotal.revenue)}</div></div>
      <div className="summary-card"><div className="summary-card-label">{topLabel} ROAS</div><div className="summary-card-value text-accent">{roasPct(topTotal)}</div></div>
      <div className="summary-card"><div className="summary-card-label">{topLabel} 구매</div><div className="summary-card-value">{topTotal.purchases.toLocaleString()}건</div></div>
    </div>

    {hasSalesRules&&<div className="card compact-card sc-card">
      <div className="card-title">판매처별 성과 <span className="cm-muted">선택 기간 · 구글은 전부 자사몰 · 메타는 캠페인명에 TYF가 있으면 자사몰, 없으면 스마트스토어</span></div>
      <div className="sc-grid">
        {([...SALES_CHANNELS,'all'] as ('all'|SalesChannel)[]).map(k=>{const t=k==='all'?totalOf(['own','smartstore']):salesTotals[k];const all=totalOf(['own','smartstore']);const share=all.revenue?t.revenue/all.revenue*100:0;const count=k==='all'?salesTotals.own.campaigns.size+salesTotals.smartstore.campaigns.size:salesTotals[k].campaigns.size;return <button type="button" key={k} className={`sc-item sc-${k}${salesFilter===k?' is-active':''}`} onClick={()=>setSalesFilter(k)} title={k==='all'?'판매처 필터 해제':`${SALES_CHANNEL_LABEL[k]} 캠페인만 보기`}>
          <div className="sc-head"><b>{k==='all'?'합계':SALES_CHANNEL_LABEL[k]}</b><span className="cm-muted">캠페인 {count}개{k!=='all'&&all.revenue?` · 매출 비중 ${share.toFixed(0)}%`:''}</span></div>
          <div className="sc-metrics"><span>소진 <b>{won(t.spend)}</b></span><span>매출 <b>{won(t.revenue)}</b></span><span>ROAS <b>{roasPct(t)}</b></span></div>
        </button>;})}
      </div>
    </div>}

    <div className="card compact-card cm-filter-card">
      {/* 스마트폰: 검색 + 필터 버튼 하나 + 동기화 아이콘만 보여줍니다(PC에서는 숨김). */}
      <div className="cm-mobile-toolbar">
        <div className="campaign-search-box cm-mobile-search"><Search size={15}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="캠페인명 검색" aria-label="캠페인명 검색"/></div>
        <button type="button" className={`btn cm-filter-btn${activeFilterCount?' is-active':''}`} aria-haspopup="dialog" onClick={()=>setFilterSheetOpen(true)}><SlidersHorizontal size={15}/>필터{activeFilterCount>0&&<span className="cm-filter-count">{activeFilterCount}</span>}</button>
        <button type="button" className="btn cm-sync-btn" onClick={syncNow} disabled={campaignsLoading||syncingToday} aria-label="오늘 데이터 동기화" title="지금 보이는 광고주의 오늘 소진·성과를 매체에서 바로 가져옵니다"><RefreshCw size={16}/></button>
      </div>
      <div className="cm-mobile-summary">{syncingToday?'오늘 데이터 불러오는 중 · ':campaignsLoading?'불러오는 중 · ':''}캠페인 {filtered.length.toLocaleString()}개 · {sortKeyLabel[sortKey]} {sortDirLabel(sortDir)}{showOff?' · 꺼진 캠페인 포함':''}</div>
      <div className="filter-row">
        {matchedAdvertiser && <span className="footnote" style={{margin:0}}>상단 검색에서 변경 가능</span>}
        <select value={platform} onChange={e=>setPlatform(e.target.value as any)} className="select-control"><option value="all">전체 매체</option>{platforms.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
        {hasSalesRules&&<select value={salesFilter} onChange={e=>setSalesFilter(e.target.value as 'all'|SalesChannel)} className="select-control" title="판매처(캠페인명 기준 자동 분류)"><option value="all">전체 판매처</option>{SALES_CHANNELS.map(k=><option key={k} value={k}>{SALES_CHANNEL_LABEL[k]}</option>)}</select>}
        <div className="campaign-search-box"><Search size={14}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="캠페인명 검색"/></div>
        <select value={kpiView} onChange={e=>setKpiView(e.target.value as 'auto'|KpiMode)} className="select-control" title="표의 핵심 지표 기준"><option value="auto">핵심 지표: 광고주 KPI 따름</option><option value="revenue">핵심 지표: 매출·ROAS</option><option value="db">핵심 지표: DB 수·DB당 단가</option></select>
        <button type="button" className={`btn cm-off-toggle${showOff?' is-on':''}`} aria-pressed={showOff} disabled={campaignsLoading} onClick={()=>setShowOff(!showOff)}><span className="cm-switch" aria-hidden/>꺼진 캠페인도 보기</button>
        <button className="btn" onClick={syncNow} disabled={campaignsLoading||syncingToday} title="지금 보이는 광고주의 오늘 소진·성과를 매체에서 바로 가져옵니다"><RefreshCw size={14}/>{syncingToday?'오늘 데이터 불러오는 중':campaignsLoading?'불러오는 중':'동기화'}</button>
      </div>
      {syncNote&&<div className="footnote" style={{margin:'8px 0 0',color:syncNote.includes('실패')?'#b91c1c':undefined}}>{syncNote}</div>}
      <div className="footnote cm-long-note" style={{margin:'8px 0 0'}}>{showOff?'':'운영 중인 캠페인만 보여주고 있습니다. 꺼진 캠페인은 "꺼진 캠페인도 보기"를 켰을 때만 불러옵니다. '}소진 금액과 성과 지표(매출·ROAS 또는 DB 수·DB당 단가)는 위에서 고른 기간 기준이며, 소진 금액이 큰 순서로 정렬됩니다(머리글을 누르면 정렬 변경). 핵심 지표는 KPI·예산 메뉴의 광고주 목표(ROAS → 매출, CPA → DB)를 따릅니다.{kpiNote&&<> <b>{kpiNote}</b></>}</div>
    </div>

    <div className="card cm-table-card" style={{padding:0}}>
      <div className="table-scroll fixed-scroll-box"><table className="data-table campaign-table cm-table"><thead><tr><th>매체</th><th style={{cursor:'pointer'}} onClick={()=>toggleSort('name')}>캠페인{sortArrow('name')}</th>{hasSalesRules&&<th>판매처</th>}<th>세트·광고그룹</th><th className="num cm-sort-th" onClick={()=>toggleSort('spend')}>소진 금액{sortArrow('spend')}</th><th className="num cm-sort-th" onClick={()=>toggleSort('result')}>{kh.result}{sortArrow('result')}</th><th className="num cm-sort-th" onClick={()=>toggleSort('eff')}>{kh.eff}{sortArrow('eff')}</th><th className="num" style={{cursor:'pointer'}} onClick={()=>toggleSort('budget')}>예산{sortArrow('budget')}</th><th>광고계정</th><th>운영 기간</th><th>자동 일정</th><th style={{cursor:'pointer'}} onClick={()=>toggleSort('status')}>상태{sortArrow('status')}</th><th>최근 동기화</th><th>작업</th></tr></thead><tbody>
        {filtered.map(r=>{const myRules=rulesFor(r);const isEditingBudget=editingBudget===`${r.platform}~${r.id}`;const canDrill=ADSET_PLATFORMS.includes(r.platform);const p=perfOf(r);const isDb=kpiOf(r).mode==='db';return <tr key={`${r.platform}~${r.id}`}>
        <td><ChannelTag channel={r.platform}/></td>
        <td><div className="cm-name-cell">{canDrill?<button type="button" className="cm-name-link" title={`${childLevelLabel(r.platform)} 관리로 이동`} onClick={()=>openCampaign(r)}>{r.name}</button>:<strong>{r.name}</strong>}{r.campaignType&&<CampaignTypeTag type={r.campaignType}/>}</div></td>
        {hasSalesRules&&<td>{(()=>{const sc=channelOf(r.name,r.advertiserId,r.platform);return sc?<span className={`sc-tag sc-tag-${sc}`}>{SALES_CHANNEL_LABEL[sc]}</span>:<span className="cm-muted">—</span>;})()}</td>}
        <td>{canDrill?<button type="button" className="cm-drill-btn" onClick={()=>openCampaign(r)}>{childLevelLabel(r.platform)} 보기<ChevronRight size={13}/></button>:<span className="cm-muted">—</span>}</td>
        <td className="num cm-metric-strong">{p.spend?`₩${Math.round(p.spend).toLocaleString()}`:<span className="cm-muted">-</span>}</td>
        {isDb
          ?<><td className="num cm-metric-strong">{mixedKpi&&<small className="cm-kpi-tag">DB</small>}{p.spend||p.dbCount?`${p.dbCount.toLocaleString()}건`:<span className="cm-muted">-</span>}</td>
            <td className="num">{mixedKpi&&<small className="cm-kpi-tag">단가</small>}<CpaText spend={p.spend} count={p.dbCount}/></td></>
          :<><td className="num">{mixedKpi&&<small className="cm-kpi-tag">매출</small>}{p.revenue?`₩${Math.round(p.revenue).toLocaleString()}`:<span className="cm-muted">-</span>}</td>
            <td className="num"><RoasText spend={p.spend} revenue={p.revenue}/></td></>}
        <td className="num metric-emphasis" style={{minWidth:150}}>{isEditingBudget?<BudgetEditor initial={r.budget} budgetType={r.budgetType} saving={budgetSaving} onSave={v=>saveBudget(r,v)} onCancel={()=>setEditingBudget(null)}/>:<BudgetText budget={r.budget} budgetType={r.budgetType} budgetLevel={r.budgetLevel} level="campaign" sharedBudget={r.sharedBudget}/>}</td>
        <td>{r.accountName}</td>
        <td>{r.startAt?<>{formatDateTime(r.startAt)}<br/><span className="cm-muted">{r.endAt?formatDateTime(r.endAt):'종료일 없음'}</span></>:<span className="cm-muted">-</span>}</td>
        <td>{myRules.length===0?'-':<span title={myRules.map(x=>`${x.name}(${x.enabled?'ON':'중지'})`).join('\n')}>{ruleText(myRules)}</span>}</td>
        <td><Badge tone={statusTone[r.status]}>{statusLabel[r.status]}</Badge></td>
        <td className="cm-muted">{formatSyncTime(r.lastSyncedAt)}</td>
        <td><div className="row-actions"><button className="icon-btn" title={r.status==='on'?'끄기':'켜기'} disabled={!r.capability.toggle} onClick={()=>toggle(r)}><Power size={15}/></button><button className="icon-btn" title={r.capability.budgetEdit?'예산 즉시 수정':(r.budgetLevel==='adset'?'세트별 예산 캠페인입니다. 세트에서 수정하세요.':'예산을 수정할 수 없습니다')} disabled={!r.capability.budgetEdit} onClick={()=>setEditingBudget(`${r.platform}~${r.id}`)}><Pencil size={14}/></button><button className={`icon-btn${aiLocked?' cm-pro-btn':''}`} title={aiLocked?'예약은 AI 광고 관리(PRO)에서 쓸 수 있어요':'ON/OFF·예산 예약 설정'} disabled={!r.capability.schedule} onClick={()=>scheduleCampaign(r)}>{aiLocked?<Lock size={14}/>:<CalendarClock size={15}/>}</button>{r.platform==='naver' && <Link className="icon-btn" title="네이버 검색광고 관리" to="/search-ads/naver"><ExternalLink size={15}/></Link>}{r.platform==='meta' && <Link className="icon-btn" title="메타 광고 관리" to="/meta-ads"><ExternalLink size={15}/></Link>}</div></td></tr>;})}
        {loaded&&!campaignsLoading&&filtered.length===0&&<tr><td colSpan={hasSalesRules?14:13} className="cm-empty">{showOff?'캠페인이 없습니다.':<>운영 중인 캠페인이 없습니다. <button type="button" className="cm-name-link" style={{color:'#2563eb'}} onClick={()=>setShowOff(true)}>꺼진 캠페인 불러오기</button></>}</td></tr>}
      </tbody></table></div>
      {/* 스마트폰: 캠페인마다 카드 한 장(이름 전체, 숫자 3개). 누르면 예산·기간·일정과 작업 버튼이 펼쳐집니다. PC에서는 숨김. */}
      <div className="cm-mobile-list">
        {filtered.map(r=>{const key=`${r.platform}~${r.id}`;const open=openCard===key;const myRules=rulesFor(r);const isEditingBudget=editingBudget===key;const canDrill=ADSET_PLATFORMS.includes(r.platform);const p=perfOf(r);const isDb=kpiOf(r).mode==='db';const sc=hasSalesRules?channelOf(r.name,r.advertiserId,r.platform):null;
          return <div className={`cm-card${open?' is-open':''}`} key={key}>
            <button type="button" className="cm-card-head" aria-expanded={open} onClick={()=>setOpenCard(open?null:key)}>
              <span className="cm-card-tags"><ChannelTag channel={r.platform}/><Badge tone={statusTone[r.status]}>{statusLabel[r.status]}</Badge>{sc&&<span className={`sc-tag sc-tag-${sc}`}>{SALES_CHANNEL_LABEL[sc]}</span>}{r.campaignType&&<CampaignTypeTag type={r.campaignType}/>}</span>
              <span className="cm-card-name">{r.name}</span>
              {r.accountName&&<span className="cm-card-sub">{r.accountName}</span>}
              <span className="cm-card-metrics">
                <span><small>소진 금액</small><b>{p.spend?`₩${Math.round(p.spend).toLocaleString()}`:<span className="cm-muted">-</span>}</b></span>
                {isDb
                  ?<><span><small>DB</small><b>{p.spend||p.dbCount?`${p.dbCount.toLocaleString()}건`:<span className="cm-muted">-</span>}</b></span><span><small>DB당 단가</small><b><CpaText spend={p.spend} count={p.dbCount}/></b></span></>
                  :<><span><small>매출</small><b>{p.revenue?`₩${Math.round(p.revenue).toLocaleString()}`:<span className="cm-muted">-</span>}</b></span><span><small>ROAS</small><b><RoasText spend={p.spend} revenue={p.revenue}/></b></span></>}
              </span>
              <ChevronDown size={18} className="cm-card-chevron" aria-hidden/>
            </button>
            {open&&<div className="cm-card-body">
              <dl className="cm-card-details">
                <div className="cm-card-detail-wide"><dt>예산</dt><dd>{isEditingBudget?<BudgetEditor initial={r.budget} budgetType={r.budgetType} saving={budgetSaving} onSave={v=>saveBudget(r,v)} onCancel={()=>setEditingBudget(null)}/>:<BudgetText budget={r.budget} budgetType={r.budgetType} budgetLevel={r.budgetLevel} level="campaign" sharedBudget={r.sharedBudget}/>}</dd></div>
                <div><dt>운영 기간</dt><dd>{r.startAt?<>{formatDateTime(r.startAt)} ~<br/>{r.endAt?formatDateTime(r.endAt):'종료일 없음'}</>:<span className="cm-muted">-</span>}</dd></div>
                <div><dt>자동 일정</dt><dd>{myRules.length===0?<span className="cm-muted">없음</span>:ruleText(myRules)}</dd></div>
                <div><dt>최근 동기화</dt><dd>{formatSyncTime(r.lastSyncedAt)}</dd></div>
              </dl>
              <div className="cm-card-actions">
                {canDrill&&<button type="button" className="btn btn-primary sm" onClick={()=>openCampaign(r)}>{childLevelLabel(r.platform)} 보기<ChevronRight size={14}/></button>}
                <button type="button" className="btn sm" disabled={!r.capability.toggle} onClick={()=>toggle(r)}><Power size={14}/>{r.status==='on'?'끄기':'켜기'}</button>
                <button type="button" className="btn sm" disabled={!r.capability.budgetEdit} title={r.capability.budgetEdit?'예산 즉시 수정':(r.budgetLevel==='adset'?'세트별 예산 캠페인입니다. 세트에서 수정하세요.':'예산을 수정할 수 없습니다')} onClick={()=>setEditingBudget(key)}><Pencil size={13}/>예산</button>
                <button type="button" className={`btn sm${aiLocked?' cm-pro-btn':''}`} disabled={!r.capability.schedule} onClick={()=>scheduleCampaign(r)}>{aiLocked?<Lock size={13}/>:<CalendarClock size={14}/>}예약{aiLocked&&<em className="cm-pro-tag">PRO</em>}</button>
                {r.platform==='naver'&&<Link className="btn sm" to="/search-ads/naver"><ExternalLink size={13}/>네이버 관리</Link>}
                {r.platform==='meta'&&<Link className="btn sm" to="/meta-ads"><ExternalLink size={13}/>메타 관리</Link>}
              </div>
              {!r.capability.toggle&&!r.capability.schedule&&<p className="cm-card-note">{r.campaignType==='메시지'?'카카오 메시지는 카카오모먼트에서 보내고 관리해요. 여기서는 성과만 보여요.':'이 매체는 아직 이 화면에서 켜기·끄기·예약을 할 수 없어요.'}</p>}
            </div>}
          </div>;})}
        {loaded&&!campaignsLoading&&filtered.length===0&&<div className="cm-mobile-empty">{showOff?'캠페인이 없습니다.':<>운영 중인 캠페인이 없습니다. <button type="button" className="cm-name-link" style={{color:'#2563eb'}} onClick={()=>setShowOff(true)}>꺼진 캠페인 불러오기</button></>}</div>}
        {!loaded&&<div className="cm-mobile-empty">캠페인 불러오는 중...</div>}
      </div>
    </div>

    {/* 매체별로 이 화면에서 할 수 있는 작업을 로고와 아이콘 한 줄로 보여줍니다. 회색 아이콘은 그 매체에서 아직 안 되는 작업입니다. */}
    <div className={`card capability-strip${capabilityOpen?' is-open':''}`}>
      <span className="capability-strip-title">매체별 가능 작업</span>
      {/* 스마트폰에서는 접어 두고, 누르면 펼칩니다(PC에서는 숨김). */}
      <button type="button" className="capability-strip-toggle" aria-expanded={capabilityOpen} onClick={()=>setCapabilityOpen(!capabilityOpen)}>매체별 가능 작업<span className="capability-strip-hint">{capabilityOpen?'접기':'펼치기'}</span><ChevronDown size={16} aria-hidden/></button>
      <div className="capability-strip-items">
        {capabilityPlatforms.map(([key,label])=>{const c=capabilityOf(key);const readOnly=!c.toggle&&!c.schedule; return <span className={`capability-chip${readOnly?' is-readonly':''}`} key={key} title={`${label}: ON/OFF ${c.toggle?'가능':'제한'} · 예약 ${c.schedule?'가능':'제한'}`}>
          <MediaLogo name={key} size={16}/><b>{label}</b>
          <span className={`cap-item ${c.toggle?'on':'off'}`}><Power size={13} className={c.toggle?'on':'off'} aria-label={`ON/OFF ${c.toggle?'가능':'제한'}`}/><em className="cap-text">켜기·끄기</em></span>
          <span className={`cap-item ${c.schedule?'on':'off'}`}><CalendarClock size={13} className={c.schedule?'on':'off'} aria-label={`예약 ${c.schedule?'가능':'제한'}`}/><em className="cap-text">예약</em></span>
          {readOnly&&<em className="cap-text cap-pending">준비 중</em>}
        </span>;})}
      </div>
      <details className="capability-strip-help"><summary>안내</summary><div className="footnote">회색 아이콘은 그 매체에서 아직 안 되는 작업이에요. Instagram은 Meta, YouTube는 Google Ads 계정 체계를 공유합니다. Karrot은 공식 권한 확보 전까지 보고서·수동 상태 관리로 동작합니다. Kakao(카카오모먼트)는 캠페인 켜기·끄기와 예약이 되고, 예산 수정은 아직 카카오모먼트 관리자에서 해 주세요. 네이버 캠페인은 "네이버 검색광고 관리" 메뉴에서도 같은 ON/OFF·예산 데이터를 확인·수정할 수 있습니다(행의 바로가기 버튼). Meta·네이버·구글 캠페인은 이름을 누르면 세트(광고그룹) 단위로 관리할 수 있습니다.</div></details>
    </div>

    <div className="keyword-analysis-cards">
      <div className="card"><div className="card-title">고성과 캠페인</div>{highPerf.length?highPerf.map(r=><p key={r.id} className="analysis-item analysis-item-high"><span className="analysis-name-block"><small className="analysis-advertiser">{r.advertiserName}</small><b className="analysis-target analysis-target-high">{r.name}</b></span><span className="analysis-metrics">ROAS {r.roas.toFixed(0)}% · CVR {r.cvr.toFixed(1)}% · DB {r.dbCount}건 · 구매 {r.purchases}건 · 클릭 {r.clicks.toLocaleString()}</span></p>):<p className="muted-text">선택 기간에 확실한 고성과 캠페인이 없습니다.</p>}</div>
      <div className="card"><div className="card-title">저성과 캠페인</div>{lowPerf.length?lowPerf.map(r=><p key={r.id} className="analysis-item analysis-item-low"><span className="analysis-name-block"><small className="analysis-advertiser">{r.advertiserName}</small><b className="analysis-target analysis-target-low">{r.name}</b></span><span className="analysis-metrics">광고비 ₩{Math.round(r.spend).toLocaleString()} · DB {r.dbCount}건 · 구매 {r.purchases}건 · CVR {r.cvr.toFixed(1)}% · ROAS {r.roas.toFixed(0)}%</span></p>):<p className="muted-text">선택 기간에 뚜렷한 저성과 캠페인이 없습니다.</p>}</div>
    </div>
    <div className="footnote">고성과·저성과는 선택하신 기간의 실제 매체 성과(캠페인명 기준 매칭)를 ROAS·전환수·CVR·클릭수 종합 기준으로 판단합니다. 성과 데이터가 없는 캠페인(연동 전·집행 전)은 집계에서 제외됩니다.</div>

    {showCreate && <NaverCampaignCreateModal advertisers={advertisers} defaultAdvertiserId={matchedAdvertiser?String(matchedAdvertiser.id):undefined} onClose={()=>setShowCreate(false)} onCreated={({campaignCreated})=>{allCampaignsCache.current=null;if(campaignCreated&&!showOff)setShowOff(true);else reloadCampaigns();setAdsetReload(n=>n+1);}} />}
    {filterSheetOpen&&<div className="cm-sheet-backdrop" onClick={()=>setFilterSheetOpen(false)}>
      <div className="cm-sheet" role="dialog" aria-modal="true" aria-label="캠페인 필터·정렬" onClick={e=>e.stopPropagation()}>
        <div className="cm-sheet-handle" aria-hidden/>
        <div className="cm-sheet-head"><b>필터·정렬</b><button type="button" className="icon-btn" aria-label="닫기" onClick={()=>setFilterSheetOpen(false)}><X size={20}/></button></div>
        <label className="cm-sheet-field"><span>매체</span><select value={platform} onChange={e=>setPlatform(e.target.value as any)}><option value="all">전체 매체</option>{platforms.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
        {hasSalesRules&&<label className="cm-sheet-field"><span>판매처</span><select value={salesFilter} onChange={e=>setSalesFilter(e.target.value as 'all'|SalesChannel)}><option value="all">전체 판매처</option>{SALES_CHANNELS.map(k=><option key={k} value={k}>{SALES_CHANNEL_LABEL[k]}</option>)}</select></label>}
        <label className="cm-sheet-field"><span>정렬 기준</span><select value={sortKey} onChange={e=>{const k=e.target.value as SortKey;setSortKey(k);setSortDir(k==='name'||k==='status'?'asc':'desc');}}>{(['spend','result','eff','budget','name','status'] as SortKey[]).map(k=><option key={k} value={k}>{sortKeyLabel[k]}</option>)}</select></label>
        <div className="cm-sheet-field"><span>순서</span><div className="cm-seg">{(isTextSort?(['asc','desc'] as const):(['desc','asc'] as const)).map(d=><button type="button" key={d} aria-pressed={sortDir===d} onClick={()=>setSortDir(d)}>{sortDirLabel(d)}</button>)}</div></div>
        <label className="cm-sheet-field"><span>핵심 지표</span><select value={kpiView} onChange={e=>setKpiView(e.target.value as 'auto'|KpiMode)}><option value="auto">광고주 KPI 따름</option><option value="revenue">매출·ROAS</option><option value="db">DB 수·DB당 단가</option></select></label>
        <div className="cm-sheet-field"><button type="button" className={`btn cm-off-toggle${showOff?' is-on':''}`} aria-pressed={showOff} disabled={campaignsLoading} onClick={()=>setShowOff(!showOff)}><span className="cm-switch" aria-hidden/>꺼진 캠페인도 보기</button></div>
        <p className="cm-sheet-note">소진 금액과 성과는 위에서 고른 기간 기준이에요.{kpiNote&&<> {kpiNote}</>}</p>
        <div className="cm-sheet-actions"><button type="button" className="btn" onClick={resetMobileFilters}>초기화</button><button type="button" className="btn btn-primary" onClick={()=>setFilterSheetOpen(false)}>캠페인 {filtered.length.toLocaleString()}개 보기</button></div>
      </div>
    </div>}
    {scheduleModal}
    {proModal}
    {aiLocked?lockedAiBar:<><div style={{height:72}} aria-hidden/>
    <CampaignAiChat getCampaigns={getChatCampaigns} period={range} onToggled={afterAiToggle} advertiserNameOf={id=>advertiserNameById.get(String(id))||''} rules={scopedAutoRules} onChanged={reloadAutoRules}/></>}
  </div>
}

/** 캠페인 하나에 대한 ON/OFF 예약 규칙을 관리합니다 - 예약 작업(AI 자동화) 화면과 완전히
 * 같은 서버 저장소(automation_rules)를 씁니다. 이 화면에서 만든 규칙은 예약 작업 화면에서도
 * 그대로 보이고, 예약 작업 화면에서 만든 규칙도 여기서 함께 관리할 수 있습니다. */
export function TargetAutomationModal({targetType,targetId,targetName,channel,advertiserId,rules,onClose,onChanged,allowBudget}:{targetType:'campaign'|'adset'|'creative'|'keyword';allowBudget?:boolean;targetId:string;targetName:string;channel:string;advertiserId:string;rules:AutomationRule[];onClose:()=>void;onChanged:()=>void}){
  const WEEKDAYS:[string,number][]=[['일',0],['월',1],['화',2],['수',3],['목',4],['금',5],['토',6]];
  const [tab,setTab]=useState<'onoff'|'budget'>('onoff');
  const [action,setAction]=useState<'on'|'off'>('on');
  const [cadence,setCadence]=useState<'once'|'daily'|'weekly'|'monthly'>('daily');
  const [weekdays,setWeekdays]=useState<number[]>([1]);
  const [dayOfMonth,setDayOfMonth]=useState(1);
  const todayStr=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  const [onceDate,setOnceDate]=useState(todayStr());
  const [time,setTime]=useState('09:00');
  const [saving,setSaving]=useState(false);
  // 예산 예약 전용 상태
  const [budgetAmount,setBudgetAmount]=useState('');
  const [budgetType,setBudgetType]=useState<'daily'|'total'>('daily');
  const isBudgetChannel=allowBudget??['meta','naver'].includes(channel);
  const label=targetType==='creative'?'소재':targetType==='keyword'?'키워드':targetType==='adset'?(channel==='meta'?'광고세트':'광고그룹'):'캠페인';
  const toggleWeekday=(v:number)=>setWeekdays(prev=>prev.includes(v)?prev.filter(x=>x!==v):[...prev,v].sort());
  const onoffRules=rules.filter(r=>r.config?.action!=='budget_change');
  const budgetRules=rules.filter(r=>r.config?.action==='budget_change');

  const addRule=async()=>{
    if(tab==='budget'){
      const budget=Number(budgetAmount.replace(/,/g,''));
      if(!budget||budget<=0){alert('유효한 예산 금액을 입력하세요.');return;}
      if(cadence==='weekly'&&weekdays.length===0){alert('요일을 하나 이상 선택하세요.');return;}
      if(cadence==='once'&&!onceDate){alert('실행할 날짜를 선택하세요.');return;}
      setSaving(true);
      try{
        const config={targetType,targetId,targetName,channel,action:'budget_change',budget,budgetType,cadence,weekdays,dayOfMonth,date:onceDate,time};
        const name=`${targetName} 예산 ₩${budget.toLocaleString()} 변경`;
        await automationApi.rules.create({type:'campaign',advertiserId,name,config});
        onChanged();setBudgetAmount('');
      }catch(e){alert(e instanceof Error?e.message:'저장에 실패했습니다.');}
      finally{setSaving(false);}
      return;
    }
    if(cadence==='weekly'&&weekdays.length===0){alert('요일을 하나 이상 선택하세요.');return;}
    if(cadence==='once'&&!onceDate){alert('실행할 날짜를 선택하세요.');return;}
    setSaving(true);
    try{
      const config={targetType,targetId,targetName,channel,action,cadence,weekdays,dayOfMonth,date:onceDate,time};
      const name=`${targetName} ${action==='on'?'ON':'OFF'}`;
      await automationApi.rules.create({type:'campaign',advertiserId,name,config});
      onChanged();
    }catch(e){alert(e instanceof Error?e.message:'저장에 실패했습니다.');}
    finally{setSaving(false);}
  };
  const removeRule=async(id:string)=>{if(!confirm('이 예약을 삭제할까요?'))return;await automationApi.rules.remove(id);onChanged();};
  const toggleEnabled=async(rule:AutomationRule)=>{await automationApi.rules.update(rule.id,{enabled:!rule.enabled});onChanged();};

  return <div className="modal-backdrop" onClick={onClose}><div className="modal-card" onClick={e=>e.stopPropagation()} style={{maxWidth:540}}>
    <div className="modal-title">{targetName} 예약 설정</div>
    <p className="muted-text">정해진 요일·시각에 서버가 실제로 이 {label}의 ON/OFF 또는 예산을 변경합니다.</p>

    {/* 탭 */}
    <div style={{display:'flex',gap:8,marginBottom:16,borderBottom:'1px solid #e5eaf2',paddingBottom:10}}>
      <button type="button" className={tab==='onoff'?'btn btn-primary sm':'btn secondary sm'} onClick={()=>setTab('onoff')}>⏱ ON/OFF 예약</button>
      {isBudgetChannel&&<button type="button" className={tab==='budget'?'btn btn-primary sm':'btn secondary sm'} onClick={()=>setTab('budget')}>💰 예산 변경 예약</button>}
    </div>

    {/* 등록된 규칙 */}
    {tab==='onoff'&&onoffRules.length>0&&<div style={{marginBottom:14}}>
      <label style={{marginBottom:6,display:'block',fontWeight:700,fontSize:13}}>등록된 ON/OFF 규칙 ({onoffRules.length}개)</label>
      <div style={{display:'flex',flexDirection:'column',gap:6}}>
        {onoffRules.map(r=><div key={r.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',background:'#f8fafc',borderRadius:6,padding:'8px 10px',fontSize:12.5}}>
          <span>{ruleScheduleSummary(r)} · <b>{r.config?.action==='on'?'켜기':'끄기'}</b>{!r.enabled&&<em style={{color:'#94a3b8'}}> (중지됨)</em>}</span>
          <div style={{display:'flex',gap:6}}>
            <button type="button" className="btn secondary sm" onClick={()=>toggleEnabled(r)}>{r.enabled?'중지':'재개'}</button>
            <button type="button" className="icon-btn danger" onClick={()=>removeRule(r.id)}>×</button>
          </div>
        </div>)}
      </div>
    </div>}

    {tab==='budget'&&budgetRules.length>0&&<div style={{marginBottom:14}}>
      <label style={{marginBottom:6,display:'block',fontWeight:700,fontSize:13}}>등록된 예산 변경 규칙 ({budgetRules.length}개)</label>
      <div style={{display:'flex',flexDirection:'column',gap:6}}>
        {budgetRules.map(r=><div key={r.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',background:'#f0f9ff',borderRadius:6,padding:'8px 10px',fontSize:12.5}}>
          <span>{ruleScheduleSummary(r)} · <b>₩{Number(r.config?.budget||0).toLocaleString()}</b> ({r.config?.budgetType==='total'?'총':'일'} 예산){!r.enabled&&<em style={{color:'#94a3b8'}}> (중지됨)</em>}</span>
          <div style={{display:'flex',gap:6}}>
            <button type="button" className="btn secondary sm" onClick={()=>toggleEnabled(r)}>{r.enabled?'중지':'재개'}</button>
            <button type="button" className="icon-btn danger" onClick={()=>removeRule(r.id)}>×</button>
          </div>
        </div>)}
      </div>
    </div>}

    {/* 규칙 추가 폼 */}
    <div className="final-form">
      {tab==='budget'&&<>
        <label style={{display:'block',marginBottom:8}}>변경할 예산 금액 (₩)<input type="text" className="form-select" style={{width:'100%',marginTop:4}} placeholder="예: 50000" value={budgetAmount} onChange={e=>setBudgetAmount(e.target.value)}/></label>
        <label style={{display:'block',marginBottom:8}}>예산 유형<select className="form-select" style={{width:'100%',marginTop:4}} value={budgetType} onChange={e=>setBudgetType(e.target.value as any)}><option value="daily">일 예산</option><option value="total">총 예산</option></select></label>
      </>}
      {tab==='onoff'&&<label style={{display:'block',marginBottom:8}}>동작<select className="form-select" style={{width:'100%',marginTop:4}} value={action} onChange={e=>setAction(e.target.value as any)}><option value="on">켜기(ON)</option><option value="off">끄기(OFF)</option></select></label>}
      <label style={{display:'block',marginBottom:8}}>주기<select className="form-select" style={{width:'100%',marginTop:4}} value={cadence} onChange={e=>setCadence(e.target.value as any)}><option value="once">1회(특정 날짜)</option><option value="daily">매일</option><option value="weekly">매주(요일 지정)</option><option value="monthly">매월</option></select></label>
      {cadence==='once'&&<label style={{display:'block',marginBottom:8}}>실행 날짜<input type="date" className="form-select" style={{width:'100%',marginTop:4}} value={onceDate} onChange={e=>setOnceDate(e.target.value)}/></label>}
      {cadence==='weekly'&&<div style={{marginBottom:8}}><span style={{fontSize:13,fontWeight:700}}>요일(복수 선택 가능)</span><div style={{display:'flex',gap:6,marginTop:6}}>{WEEKDAYS.map(([label,v])=><button type="button" key={v} className={weekdays.includes(v)?'btn primary sm':'btn secondary sm'} onClick={()=>toggleWeekday(v)}>{label}</button>)}</div></div>}
      {cadence==='monthly'&&<label style={{display:'block',marginBottom:8}}>매월 실행일<input type="number" min={1} max={28} className="form-select" style={{width:'100%',marginTop:4}} value={dayOfMonth} onChange={e=>setDayOfMonth(Math.max(1,Math.min(28,Number(e.target.value)||1)))}/></label>}
      <label style={{display:'block',marginBottom:8}}>실행 시각<input type="time" className="form-select" style={{width:'100%',marginTop:4}} value={time} onChange={e=>setTime(e.target.value)}/></label>
      <button type="button" className="btn full" onClick={addRule} disabled={saving}>{saving?'저장 중...':'+ 규칙 추가'}</button>
    </div>
    <div className="modal-actions"><button className="btn" onClick={onClose}>닫기</button></div>
  </div></div>;
}
