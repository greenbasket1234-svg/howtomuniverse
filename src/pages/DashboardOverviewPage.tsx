import { KEYWORD_CACHE_MS } from '../utils/metricCache';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CalendarDays, Check, ChevronDown, ChevronRight, Lock, RefreshCw, Search, ShieldCheck, X, ArrowUpRight, AlertTriangle, Sparkles } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DashboardPerformanceDrilldown, type PerfDrillTarget } from './DashboardPerformanceDrilldown';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricRows, metricQuery } from '../hooks/useMetrics';
import { apiFetch } from '../hooks/useApi';
import { useTodaySync } from '../hooks/useTodaySync';
import type { MetricsResponse } from '../types/metrics';
import { useAuth } from '../context/AuthContext';
import type { DailyMetricRow as CentralDailyMetricRow, CampaignMetricRow, CreativeMetricRow, KeywordMetricRow } from '../types/metrics';
import { computeMetric, enumerateDates, sumFields, type RawFields, type BrandReportConfig, type BrandDailyData } from '../types/brandReport';
import { getBudgetStatus } from '../types/common';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { scopeDbKpi, KPI_SOURCE_LABEL } from '../utils/kpiMode';
import { buildLiveRecommendations, summarizeLiveRecommendations } from '../analytics/recommendations/liveRecommendationEngine';
import { useAutomationPlan } from '../utils/automationPlan';
import { AI_PRO_NOTICE, PaidPlanModal } from '../features/paidPlan/PaidPlanNotice';
import { salesChannelOf, salesChannelRuleFor, salesRuleAdvertisersInScope, SALES_CHANNEL_LABEL, SALES_CHANNELS, type SalesChannel } from '../utils/salesChannel';

// 매체 계정 연동에서 실제로 동기화된 dailyMetrics를, 이 화면이 원래 쓰던 liveReports와
// 같은 모양({config, data})으로 변환합니다. 아래 로직은 전부 그대로 재사용합니다.
type DailyMetricRow = CentralDailyMetricRow;
const SALES_CHANNEL_KEY='howtom-dashboard-sales-channel';
// 캠페인별 일별 성과를 판매처로 걸러서 일별 성과(광고주·매체·날짜 합계) 모양으로 다시 합칩니다.
// 판매처 규칙이 없는 광고주의 캠페인은 "자사몰/스마트스토어" 어느 쪽에도 넣지 않습니다.
function campaignRowsToDaily(rows: any[], names: Map<string,string>, target: SalesChannel): DailyMetricRow[] {
  const map = new Map<string, any>();
  const fields = ['impressions','clicks','spend','dbCount','purchases','revenue','addToCart','completeRegistration','initiateCheckout','unconfirmed'];
  for (const r of rows) {
    const advName = names.get(String(r.advertiserId)) || r.advertiserName || '';
    if (salesChannelOf(r.campaignName || '', advName, r.channel) !== target) continue;
    const key = `${r.advertiserId}|${r.channel}|${r.date}`;
    let cur = map.get(key);
    if (!cur) { cur = { advertiserId: r.advertiserId, advertiserName: advName, channel: r.channel, date: r.date }; for (const f of fields) cur[f] = 0; map.set(key, cur); }
    for (const f of fields) cur[f] += Number(r[f]) || 0;
  }
  return Array.from(map.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
const CHANNEL_LABELS: Record<string, string> = { meta: '메타', naver: '네이버', google: '구글', daangn: '당근', tiktok: '틱톡', kakao: '카카오' };
function buildLiveBrandReports(advertisers: { id: string; name: string; monthlyBudget: number }[], rows: DailyMetricRow[]): { config: BrandReportConfig; data: BrandDailyData }[] {
  return advertisers.map(adv => {
    const advRows = rows.filter(r => r.advertiserId === adv.id);
    const channels = Array.from(new Set(advRows.map(r => r.channel)));
    // 매출(구매전환값)이 단 하루도 안 잡히는 광고주는 애초에 구매 픽셀 추적이 없는 것으로 보고,
    // revenue 필드 자체를 생략합니다. 값을 0으로 채우면 "ROAS 0%"로 오인되어 순위가 왜곡됩니다.
    const tracksRevenue = advRows.some(r => (r.revenue ?? 0) > 0);
    const data: BrandDailyData = {};
    for (const ch of channels) {
      data[ch] = {};
      for (const row of advRows.filter(r => r.channel === ch)) {
        data[ch][row.date] = { impressions: row.impressions, clicks: row.clicks, spend: row.spend, dbCount: row.dbCount, purchases: row.purchases ?? 0, addToCart: row.addToCart ?? 0, completeRegistration: row.completeRegistration ?? 0, ...(tracksRevenue ? { revenue: row.revenue ?? 0 } : {}) };
      }
    }
    return {
      config: { brandId: adv.id, brandName: adv.name, hasRealData: true, lineItems: channels.map(ch => ({ key: ch, label: CHANNEL_LABELS[ch] ?? ch })), rowGroups: [], monthlyBudget: adv.monthlyBudget },
      data,
    };
  });
}

import { PLATFORM_COLOR as MEDIA_COLORS } from '../utils/platformColors';
import { TrendComboChart } from '../components/charts/TrendComboChart';
import { MediaLogo } from '../components/MediaLogo';
// 채널별 대표 소재/키워드 예시명입니다. 실제 소재 라이브러리·키워드 데이터가 연결되기 전까지,
// 어떤 광고주가 그 채널에서 1등인지는 실제 스펜드/CTR로 계산하고, 소재·키워드명은 예시로 표시합니다.
const TOP_ITEM_BY_CHANNEL: Record<string, { itemType: '소재' | '키워드'; itemName: string }> = {
  메타: { itemType: '소재', itemName: '여름 성수기 프로모션 카드뉴스' },
  네이버: { itemType: '키워드', itemName: '지역명+업종 검색 키워드' },
  구글: { itemType: '키워드', itemName: '브랜드명 검색 키워드' },
  당근: { itemType: '소재', itemName: '동네 인증 후기형 이미지 소재' },
  틱톡: { itemType: '소재', itemName: '숏폼 비포애프터 영상' },
  카카오: { itemType: '소재', itemName: '카카오톡 채널 친구 추가 배너' },
  기타: { itemType: '소재', itemName: '대표 이미지 소재' },
};
const CHANNEL_KEY_MAP: Record<string, string> = { 메타: 'meta', 네이버: 'naver', 구글: 'google', 당근: 'daangn', 틱톡: 'tiktok', 카카오: 'kakao' };
const CHANNEL_COLORS: Record<string,string> = {
  meta:MEDIA_COLORS.메타,facebook:MEDIA_COLORS.메타,naver:MEDIA_COLORS.네이버,gfa:MEDIA_COLORS.네이버,
  google:MEDIA_COLORS.구글,google_sa:MEDIA_COLORS.구글,youtube:MEDIA_COLORS.구글,danggeun:MEDIA_COLORS.당근,
  tiktok:MEDIA_COLORS.틱톡,kakao_keyword:MEDIA_COLORS.카카오,kakao_plus_friend:MEDIA_COLORS.카카오,
  kakao_channel_add:MEDIA_COLORS.카카오
};
const money=(v:number)=>`₩${Math.round(v).toLocaleString()}`;
const datesOf=(data:Record<string,Record<string,RawFields>>)=>Array.from(new Set(Object.values(data).flatMap(v=>Object.keys(v)))).sort();
const aggregate=(data:Record<string,Record<string,RawFields>>,key:string,dates:string[])=>sumFields(dates.map(d=>data[key]?.[d]??{}));
const platformName=(key:string)=>key.includes('facebook')||key==='meta'?'메타':key.includes('naver')||key==='gfa'?'네이버':key.includes('google')||key==='youtube'?'구글':key.includes('danggeun')?'당근':key.includes('tiktok')?'틱톡':key.includes('kakao')?'카카오':'기타';

function Modal({title,children,onClose}:{title:string;children:React.ReactNode;onClose:()=>void}){
  return <div className="dash-modal-backdrop" onMouseDown={onClose}><div className="dash-modal" onMouseDown={e=>e.stopPropagation()}>
    <div className="dash-modal-head"><h3>{title}</h3><button onClick={onClose}><X size={17}/></button></div>
    <div className="dash-modal-body">{children}</div>
    <div className="dash-modal-actions"><button className="secondary" onClick={onClose}>닫기</button><button onClick={onClose}>확인</button></div>
  </div></div>
}

export function DashboardOverviewPage(){
  const {isAdmin}=useAuth();
  const {brandId}=useParams(); const navigate=useNavigate();
  const { filterValue } = useAdvertiserFilter();
  const [advertisers]=useAdvertisers();
  // 새로고침이 끝나면 값이 올라가고, 오늘치로 바뀌는 숫자(일별·캠페인·이번 달 광고비)만 조용히 다시 읽습니다.
  const [refreshKey,setRefreshKey]=useState(0);
  const dailyMetrics=useMetricRows<DailyMetricRow>('/metrics/daily',{},refreshKey);
  const creativeMetrics=useMetricRows<CreativeMetricRow>('/metrics/creatives');
  const keywordMetrics=useMetricRows<KeywordMetricRow>('/metrics/keywords',{},0,KEYWORD_CACHE_MS);
  // 2026-12-30: 대시보드 AI 카드는 AI 광고 관리 > AI 진단과 같은 계산(실제 캠페인·소재·키워드 성과)으로 채웁니다.
  const campaignMetrics=useMetricRows<CampaignMetricRow>('/metrics/campaigns',{},refreshKey);
  const plan=useAutomationPlan();
  const aiLocked=plan.gated&&!plan.allowed;
  const [proNotice,setProNotice]=useState(false);
  const creativeRows=creativeMetrics.rows;
  const keywordRows=keywordMetrics.rows;
  const range=dailyMetrics.range;
  // '이번 달 광고비'는 선택 기간과 무관하게 항상 이번 달 1일 ~ 오늘(KST) 누적으로 따로 불러옵니다.
  // 이전에는 선택 기간 데이터 안에서만 합산해서, 기간이 '오늘'이면 선택 기간 광고비와 같은 값이 나왔습니다.
  const kstToday=new Date(Date.now()+9*3600*1000).toISOString().slice(0,10);
  const monthRange=useMemo(()=>({from:`${kstToday.slice(0,7)}-01`,to:kstToday}),[kstToday]);
  const [allMonthRows,setMonthRows]=useState<DailyMetricRow[]>([]);
  const monthLoadedFor=useRef('');
  useEffect(()=>{let alive=true;const quiet=monthLoadedFor.current===monthRange.to;apiFetch<MetricsResponse<DailyMetricRow>>(`/metrics/daily?${metricQuery(monthRange)}`).then(r=>{if(alive){monthLoadedFor.current=monthRange.to;setMonthRows(r.rows||[])}}).catch(()=>{if(alive&&!quiet)setMonthRows([])});return()=>{alive=false}},[monthRange.from,monthRange.to,refreshKey]);
  // 판매처(자사몰/스마트스토어) 선택 - 판매처 규칙이 있는 광고주(땡큐파머스 등)가 있을 때만 보입니다.
  // 판매처를 고르면 캠페인별 성과에서 그 판매처 캠페인만 골라 합산한 값으로 화면 전체(상단 지표·성과 표·차트·이번 달 광고비)를 다시 계산합니다.
  const [salesFilter,setSalesFilterState]=useState<'all'|SalesChannel>(()=>{try{const v=localStorage.getItem(SALES_CHANNEL_KEY);return v==='own'||v==='smartstore'?v:'all';}catch{return 'all';}});
  const setSalesFilter=(v:'all'|SalesChannel)=>{setSalesFilterState(v);try{localStorage.setItem(SALES_CHANNEL_KEY,v);}catch{}};
  // 지금 보고 있는 광고주(주소의 브랜드 → 상단 검색 → 전체 순) 안에 판매처 규칙이 있는 광고주가 있을 때만 판매처 선택을 보이고 적용합니다.
  // 저장된 선택(자사몰만 등)은 지우지 않으므로 땡큐파머스로 돌아오면 다시 그대로 적용됩니다.
  const ruleAdvertisers=useMemo(()=>salesRuleAdvertisersInScope(advertisers,{brandId,filterValue}),[advertisers,brandId,filterValue]);
  const ruleAdvKey=ruleAdvertisers.map(a=>`${a.id}:${a.name}`).join(',');
  const hasSalesRule=ruleAdvertisers.length>0;
  const salesActive=hasSalesRule&&salesFilter!=='all';
  const [salesRows,setSalesRows]=useState<{period:DailyMetricRow[];month:DailyMetricRow[]}|null>(null);
  const [salesState,setSalesState]=useState<'idle'|'loading'|'error'>('idle');
  const salesLoadedFor=useRef('');
  useEffect(()=>{
    if(!salesActive){salesLoadedFor.current='';setSalesRows(null);setSalesState('idle');return;}
    // 새로고침으로 같은 조건을 다시 읽을 때는 화면 숫자를 비우지 않습니다(전체 판매처 숫자가 잠깐 보이는 것 방지).
    const target=[salesFilter,range.from,range.to,monthRange.from,monthRange.to,ruleAdvKey].join('|');
    const quiet=salesLoadedFor.current===target;
    let alive=true;if(!quiet){salesLoadedFor.current='';setSalesRows(null);setSalesState('loading');}
    const names=new Map(ruleAdvertisers.map(a=>[String(a.id),a.name]));
    // 판매처 규칙이 있는 광고주가 하나뿐이면 그 광고주 캠페인만 불러옵니다.
    const extra=ruleAdvertisers.length===1?{advertiserId:String(ruleAdvertisers[0].id)}:{};
    const load=(q:{from:string;to:string})=>apiFetch<{dailyRows?:any[]}>(`/metrics/campaigns?${metricQuery(q,extra)}`).then(r=>campaignRowsToDaily(r.dailyRows||[],names,salesFilter as SalesChannel));
    Promise.all([load(range),load(monthRange)]).then(([period,month])=>{if(alive){salesLoadedFor.current=target;setSalesRows({period,month});setSalesState('idle');}}).catch(()=>{if(alive&&!quiet){setSalesRows(null);setSalesState('error');}});
    return()=>{alive=false};
  },[salesActive,salesFilter,range.from,range.to,monthRange.from,monthRange.to,ruleAdvKey,refreshKey]);
  const metricRows=salesRows?.period??dailyMetrics.rows;
  const monthRows=salesRows?.month??allMonthRows;
  const liveReports=useMemo(()=>buildLiveBrandReports(advertisers,metricRows),[advertisers,metricRows]);
  const topItemForChannel=(channelName:string,advertiserName:string):{itemType:'소재'|'키워드';itemName:string}|null=>{
    const channelKey=CHANNEL_KEY_MAP[channelName];
    const advertiserId=advertisers.find(a=>a.name===advertiserName)?.id;
    if(!channelKey||!advertiserId)return null;
    const isKeywordChannel=TOP_ITEM_BY_CHANNEL[channelName]?.itemType==='키워드';
    if(isKeywordChannel){
      const best=keywordRows.filter(r=>r.channel===channelKey&&r.advertiserId===advertiserId).sort((a,b)=>b.spend-a.spend)[0];
      return best?{itemType:'키워드',itemName:best.keyword}:null;
    }
    const best=creativeRows.filter(r=>r.channel===channelKey&&r.advertiserId===advertiserId).sort((a,b)=>b.spend-a.spend)[0];
    return best?{itemType:'소재',itemName:best.adName}:null;
  };
  const selectedId=brandId&&liveReports.some(r=>r.config.brandId===brandId)?brandId:'all';
  // URL로 특정 브랜드가 지정된 경우엔 그 브랜드를 우선하고,
  // 그렇지 않으면(전체 대시보드) 상단 전역 검색 필터를 브랜드명 기준 부분 검색으로 적용합니다.
  // 이전에는 이 페이지가 URL 파라미터만 보고 상단 검색창 입력을 완전히 무시했습니다.
  const selectedReports=useMemo(()=>{
    // 판매처를 고르면 판매처 규칙이 있는 광고주만 남깁니다(다른 광고주가 0원으로 섞이지 않도록).
    const base=salesActive?liveReports.filter(r=>salesChannelRuleFor(r.config.brandName)):liveReports;
    if(selectedId!=='all')return base.filter(r=>r.config.brandId===selectedId);
    if(filterValue.trim())return base.filter(r=>matchesAdvertiserFilter(r.config.brandName,filterValue));
    return base;
  },[selectedId,filterValue,liveReports,salesActive]);
  const allDates=useMemo(()=>Array.from(new Set(selectedReports.flatMap(r=>datesOf(r.data)))).sort(),[selectedReports]);
  // '마지막 동기화' 배지: 예전엔 02:47로 고정된 문구였습니다. 지금 화면에 보이는 광고주의 매체 계정 중
  // 가장 최근에 실제로 동기화된 시각(자동 동기화·캠페인 관리 동기화 버튼·매체 계정 연동 수동 동기화 모두 반영)을 한국 시간으로 보여줍니다.
  const lastSync=useMemo(()=>{
    const ids=new Set(selectedReports.map(r=>String(r.config.brandId)));
    const conns=(dailyMetrics.meta?.connections||[]).filter(c=>c.lastSyncedAt&&ids.has(String(c.advertiserId)));
    const latest=conns.reduce<number>((m,c)=>Math.max(m,Date.parse(c.lastSyncedAt as string)||0),0);
    if(!latest)return {label:dailyMetrics.loading||advertisers.length===0?'확인 중':'기록 없음',title:'아직 동기화된 매체 계정이 없습니다.'};
    const kst=(t:number)=>new Date(t+9*3600*1000).toISOString();
    const iso=kst(latest);const sameDay=iso.slice(0,10)===kst(Date.now()).slice(0,10);
    const label=sameDay?iso.slice(11,16):`${iso.slice(5,10).replace('-','/')} ${iso.slice(11,16)}`;
    return {label,title:`${iso.slice(0,10)} ${iso.slice(11,16)} (한국 시간) · 표시 중인 광고주 매체 계정 ${conns.length}개 중 가장 최근 동기화 시각`};
  },[selectedReports,dailyMetrics.meta,dailyMetrics.loading,advertisers.length]);
  // 새로고침은 지금 화면에 보이는 광고주만 받습니다. 거르지 않은 전체 화면이면 비워 보내 전체를 받습니다.
  const syncIds=selectedReports.map(r=>String(r.config.brandId));
  const todaySync=useTodaySync(syncIds.length>1&&syncIds.length===liveReports.length?undefined:syncIds,()=>setRefreshKey(k=>k+1));

  const [modal,setModal]=useState<{title:string;body:React.ReactNode}|null>(null);
  const [mode,setModeState]=useState<'media'|'account'|'period'>('media');
  // 광고 성과 지표 표 드릴다운: 매체(또는 계정) 행을 누르면 그 아래 캠페인 → 세트 → 소재로 들어갑니다.
  // 주소(?pd=media:네이버 / ?pd=account:광고주ID, 캠페인은 ?pc=, 세트는 ?ps=)에 남겨서 뒤로가기로 한 단계씩 나올 수 있습니다.
  const [drillParams,setDrillParams]=useSearchParams();
  const pd=drillParams.get('pd')||'';
  const openPerfDrill=(value:string)=>{const next=new URLSearchParams(drillParams);next.set('pd',value);next.delete('pc');next.delete('ps');setDrillParams(next);};
  const closePerfDrill=()=>{if(!drillParams.has('pd')&&!drillParams.has('pc'))return;const next=new URLSearchParams(drillParams);next.delete('pd');next.delete('pc');next.delete('ps');setDrillParams(next);};
  const setMode=(m:'media'|'account'|'period')=>{setModeState(m);closePerfDrill();};
  type PerfSortKey='name'|'spend'|'impressions'|'clicks'|'cpm'|'ctr'|'cpc'|'conversions'|'cvr'|'revenue'|'cpa'|'roas';
  const [perfSortKey,setPerfSortKey]=useState<PerfSortKey>('spend');
  const [perfSortDir,setPerfSortDir]=useState<'asc'|'desc'>('desc');
  const togglePerfSort=(key:PerfSortKey)=>{if(perfSortKey===key)setPerfSortDir(perfSortDir==='asc'?'desc':'asc');else{setPerfSortKey(key);setPerfSortDir('desc')}};
  const perfSortArrow=(key:PerfSortKey)=>perfSortKey===key?(perfSortDir==='asc'?' ▲':' ▼'):'';
  // '전환' 셀에 합계 숫자만 보여주면 "DB전환 0인데 왜 전환이 있지?"처럼 헷갈릴 수 있어서,
  // 합계 아래에 DB/구매 세부 내역을 작게 함께 보여줍니다. 장바구니·회원가입은 참고용이라
  // 값이 있을 때만 이어서 보여주고, CVR·CPA 계산에는 포함하지 않습니다(요청사항).
  const totalConversionsOf=(r:RawFields)=>((r.dbCount??0)+(r.purchases??0));
  const totalCvrOf=(r:RawFields)=>r.clicks?totalConversionsOf(r)/r.clicks*100:0;
  const totalCpaOf=(r:RawFields)=>{const total=totalConversionsOf(r);return total?(r.spend??0)/total:0;};
  const conversionCell=(r:RawFields)=>{
    const total=(r.dbCount===undefined&&r.purchases===undefined)?null:totalConversionsOf(r);
    const parts:string[]=[];
    if((r.dbCount??0)>0)parts.push(`DB ${(r.dbCount??0).toLocaleString()}`);
    if((r.purchases??0)>0)parts.push(`구매 ${(r.purchases??0).toLocaleString()}`);
    if((r.addToCart??0)>0)parts.push(`장바구니 ${(r.addToCart??0).toLocaleString()}`);
    if((r.completeRegistration??0)>0)parts.push(`가입 ${(r.completeRegistration??0).toLocaleString()}`);
    return <span className="conversion-breakdown-cell"><b>{total!=null?total.toLocaleString():'-'}</b>{parts.length>0&&<small>{parts.join(' · ')}</small>}</span>;
  };
  const perfValueOf=(name:string,r:RawFields)=>{
    if(perfSortKey==='name')return name;
    if(perfSortKey==='spend')return r.spend??0;
    if(perfSortKey==='impressions')return r.impressions??0;
    if(perfSortKey==='cpm')return r.impressions?(r.spend??0)/r.impressions*1000:0;
    if(perfSortKey==='clicks')return r.clicks??0;
    if(perfSortKey==='ctr')return computeMetric('ctr',r)??0;
    if(perfSortKey==='cpc')return computeMetric('cpc',r)??0;
    if(perfSortKey==='conversions')return totalConversionsOf(r);
    if(perfSortKey==='cvr')return totalCvrOf(r);
    if(perfSortKey==='revenue')return r.revenue??0;
    if(perfSortKey==='cpa')return totalCpaOf(r);
    return computeMetric('roas',r)??0;
  };
  const perfSort=<T,>(list:T[],nameOf:(item:T)=>string,rawOf:(item:T)=>{spend?:number;impressions?:number;clicks?:number;dbCount?:number;purchases?:number;revenue?:number})=>[...list].sort((a,b)=>{
    const av=perfValueOf(nameOf(a),rawOf(a)),bv=perfValueOf(nameOf(b),rawOf(b));
    if(typeof av==='string'||typeof bv==='string')return perfSortDir==='asc'?String(av).localeCompare(String(bv)):String(bv).localeCompare(String(av));
    return perfSortDir==='asc'?(av as number)-(bv as number):(bv as number)-(av as number);
  });
  // "필터값 중 선택": 매체별·계정별·기간별 표에서 특정 항목만 골라서 볼 수 있는 체크박스
  // 필터입니다. 탭(mode)을 바꾸면 그 모드의 항목 이름이 달라지므로 선택을 초기화합니다.
  const [perfNameFilter,setPerfNameFilter]=useState<string[]>([]);
  useEffect(()=>{setPerfNameFilter([])},[mode]);
  const togglePerfNameFilter=(name:string)=>setPerfNameFilter(prev=>prev.includes(name)?prev.filter(n=>n!==name):[...prev,name]);
  const applyPerfNameFilter=<T,>(list:T[],nameOf:(item:T)=>string)=>perfNameFilter.length===0?list:list.filter(item=>perfNameFilter.includes(nameOf(item)));
  // 값 범위 필터: "지금 정렬 기준으로 선택된 지표"(예: CTR, 광고비)를 기준으로 최소·최대 값을
  // 지정해서 그 범위 안에 있는 행만 봅니다. 정렬 기준을 바꾸면 그 지표로 범위가 다시 적용됩니다.
  const [perfRangeMin,setPerfRangeMin]=useState('');
  const [perfRangeMax,setPerfRangeMax]=useState('');
  const applyPerfRangeFilter=<T,>(list:T[],nameOf:(item:T)=>string,rawOf:(item:T)=>{spend?:number;impressions?:number;clicks?:number;dbCount?:number;purchases?:number;revenue?:number})=>{
    if(perfSortKey==='name'||(!perfRangeMin&&!perfRangeMax))return list;
    const min=perfRangeMin?Number(perfRangeMin):-Infinity;
    const max=perfRangeMax?Number(perfRangeMax):Infinity;
    return list.filter(item=>{const v=perfValueOf(nameOf(item),rawOf(item)) as number;return v>=min&&v<=max;});
  };


  const dates=useMemo(()=>enumerateDates(range.from,range.to),[range]);
  const brandSummaries=useMemo(()=>selectedReports.map(report=>{
    const raws=report.config.lineItems.map(i=>aggregate(report.data,i.key,dates));
    return {report,total:sumFields(raws),raws};
  }),[selectedReports,range.from,range.to]);
  const total=sumFields(brandSummaries.map(b=>b.total));
  const periodSpend=total.spend??0; const revenue=total.revenue??0; const conversions=totalConversionsOf(total);
  const monthSpend=useMemo(()=>{
    const ids=new Set(selectedReports.map(r=>String(r.config.brandId)));
    return monthRows.filter(r=>ids.has(String(r.advertiserId))&&r.date>=monthRange.from&&r.date<=monthRange.to).reduce((s,r)=>s+(Number(r.spend)||0),0);
  },[monthRows,selectedReports,monthRange.from,monthRange.to]);
  const platformMap=useMemo(()=>{
    const map=new Map<string,RawFields>();
    selectedReports.forEach(r=>r.config.lineItems.forEach(i=>{
      const name=platformName(i.key);
      map.set(name,sumFields([map.get(name)??{},aggregate(r.data,i.key,dates)]));
    }));
    return Array.from(map.entries()).map(([name,raw])=>({name,raw,color:MEDIA_COLORS[name]??MEDIA_COLORS.기타}));
  },[selectedReports,range.from,range.to]);

  // 일자별 추이 차트용 데이터입니다. 선택된 광고주 범위에서 날짜별 광고비·전환·매출을 합산합니다.
  const dailySeries=useMemo(()=>{
    return dates.map(d=>{
      const dayTotal=sumFields(selectedReports.flatMap(r=>r.config.lineItems.map(i=>aggregate(r.data,i.key,[d]))));
      return { spend: dayTotal.spend??0, db: dayTotal.dbCount??0, purchases: dayTotal.purchases??0, revenue: dayTotal.revenue??0 };
    });
  },[selectedReports,dates]);
  const chartDates=useMemo(()=>dates.map(d=>{const [,m,day]=d.split('-');return `${Number(m)}/${Number(day)}`;}),[dates]);
  const cpa=conversions?periodSpend/conversions:null; const roas=computeMetric('roas',total);
  // KPI가 DB(리드) 수집인 광고주(다방이사 등)만 보고 있으면 상단 '전환·ROAS' 칸 대신 'DB 수·DB 단가'를 보여줍니다.
  // 판단 순서는 캠페인 관리와 같습니다: KPI 관리 목표 → 광고주 운영 유형 → 매출 유무(이번 달 매출까지 봄).
  // DB 수는 매체가 보고한 DB 전환(메타 잠재고객·네이버 DB 전환 등, 아래 성과 표의 'DB'와 같은 값)이고, 구매는 넣지 않습니다.
  const monthRevenueById=useMemo(()=>{const m=new Map<string,number>();for(const r of allMonthRows)m.set(String(r.advertiserId),(m.get(String(r.advertiserId))||0)+(Number(r.revenue)||0));return m;},[allMonthRows]);
  const dbKpi=useMemo(()=>salesActive?null:scopeDbKpi(brandSummaries.map(b=>({name:b.report.config.brandName,spend:b.total.spend??0,revenue:(b.total.revenue??0)+(monthRevenueById.get(String(b.report.config.brandId))||0)}))),[salesActive,brandSummaries,monthRevenueById]);
  const dbCount=total.dbCount??0;
  const dbCpa=dbCount?periodSpend/dbCount:null;
  const dbRate=total.clicks?dbCount/total.clicks*100:null;
  const dbKpiNote=dbKpi?(dbKpi.name?`${dbKpi.name}: DB 수·DB 단가 기준 (판단 근거: ${dbKpi.source==='mixed'?'여러 기준':KPI_SOURCE_LABEL[dbKpi.source]}).`:'지금 보이는 광고주가 모두 DB 수집형이라 DB 수·DB 단가 기준으로 보여줍니다.'):'';

  // TOP5 매체 순위: ROAS가 있으면 ROAS 기준, 없으면 CPA(낮을수록 좋음) 기준으로 정렬합니다.
  // 효율 순으로 정렬합니다. ROAS(매출 있는 광고주·매체)와 CPA(DB 전환 중심)는 단위가 달라 직접 비교할 수 없으므로,
  // ROAS가 있는 항목을 먼저(ROAS 높은 순), 그다음 CPA만 있는 항목을(CPA 낮은 순) 순서로 둡니다.
  // (하나의 비교 함수 안에서 두 기준을 섞으면 Array.sort가 일관되게 정렬하지 못해 순서가 뒤죽박죽될 수 있습니다.)
  const [rankMetric, setRankMetric] = useState<'auto' | 'roas' | 'cpa' | 'cpc'>('auto');
  const [showAllBudgets, setShowAllBudgets] = useState(false);
  function rankByEfficiency<T extends { roas: number | null; cpa: number | null; cpc: number | null; spend: number }>(items: T[]): T[] {
    if (rankMetric === 'roas') return [...items].filter(i=>i.roas!=null).sort((a,b)=>(b.roas as number)-(a.roas as number));
    if (rankMetric === 'cpa') return [...items].filter(i=>i.cpa!=null).sort((a,b)=>(a.cpa as number)-(b.cpa as number));
    if (rankMetric === 'cpc') return [...items].filter(i=>i.cpc!=null).sort((a,b)=>(a.cpc as number)-(b.cpc as number));
    // 자동: ROAS(매출 있는 광고주)를 우선하고, 없으면 CPA(DB 전환) 기준으로 이어붙입니다.
    const withRoas = items.filter(i => i.roas != null).sort((a, b) => (b.roas as number) - (a.roas as number));
    const cpaOnly = items.filter(i => i.roas == null && i.cpa != null).sort((a, b) => (a.cpa as number) - (b.cpa as number));
    const neither = items.filter(i => i.roas == null && i.cpa == null).sort((a, b) => b.spend - a.spend);
    return [...withRoas, ...cpaOnly, ...neither];
  }
  const rankLabel = (roas: number|null, cpa: number|null, cpc: number|null) => {
    if (rankMetric === 'cpc') return cpc!=null?`CPC ${money(cpc)}`:'-';
    if (rankMetric === 'cpa') return cpa!=null?`CPA ${money(cpa)}`:'-';
    if (rankMetric === 'roas') return roas!=null?`ROAS ${roas.toFixed(0)}%`:'-';
    return roas!=null?`ROAS ${roas.toFixed(0)}%`:cpa!=null?`CPA ${money(cpa)}`:'-';
  };
  // 0원/0%는 "효율이 나쁘다"가 아니라 사실상 데이터가 없는 경우라, null(데이터 없음)과 동일하게 취급해 순위에서 뺍니다.
  const nz = (v: number | null | undefined): number | null => (v == null || v === 0) ? null : v;
  const rankedPlatforms=useMemo(()=>{
    const items = platformMap.map(p=>{
      const r=nz(computeMetric('roas',p.raw)); const c=nz(computeMetric('cost_per_db',p.raw)); const cc=nz(computeMetric('cpc',p.raw));
      return { name:p.name, color:p.color, spend:p.raw.spend??0, roas:r, cpa:c, cpc:cc };
    }).filter(p=>p.spend>0 && (rankMetric==='roas'?p.roas!=null:rankMetric==='cpa'?p.cpa!=null:rankMetric==='cpc'?p.cpc!=null:(p.roas!=null||p.cpa!=null)));
    return rankByEfficiency(items);
  },[platformMap,rankMetric]);
  const topPlatforms=useMemo(()=>rankedPlatforms.slice(0,5),[rankedPlatforms]);
  // WORST5: 같은 순위표의 꼴찌 쪽에서 뽑되, TOP5와 항목이 겹치면(전체가 5개 이하일 때) 제외합니다.
  const worstPlatforms=useMemo(()=>{
    if(rankedPlatforms.length<=topPlatforms.length) return []; // 구분해서 보여줄 만큼 항목이 충분치 않으면 TOP5를 그대로 복제해 보여주지 않습니다.
    const topNames=new Set(topPlatforms.map(p=>p.name));
    return [...rankedPlatforms].reverse().filter(p=>!topNames.has(p.name)).slice(0,5);
  },[rankedPlatforms,topPlatforms]);
  // TOP5/WORST5 광고주 순위: 같은 기준으로, 광고주(브랜드) 단위 합계를 정렬합니다.
  const rankedAdvertisers=useMemo(()=>{
    // 광고주가 매체를 2개 이상 연동했어도, 합산(평균)이 아니라 그중 성과가 가장 좋은 매체 "하나"만
    // 이 광고주의 대표값으로 순위에 반영합니다 (예: 메타 ROAS 300% + 네이버 ROAS 50%를 섞지 않고, 메타만 사용).
    const items = brandSummaries.flatMap(b=>{
      const perChannel = b.report.config.lineItems.map((li,idx)=>{
        const raw=b.raws[idx];
        const r=nz(computeMetric('roas',raw)); const c=nz(computeMetric('cost_per_db',raw)); const cc=nz(computeMetric('cpc',raw));
        return { channelKey:li.key, channelLabel:li.label, spend:raw.spend??0, roas:r, cpa:c, cpc:cc };
      }).filter(p=>p.spend>0 && (rankMetric==='roas'?p.roas!=null:rankMetric==='cpa'?p.cpa!=null:rankMetric==='cpc'?p.cpc!=null:(p.roas!=null||p.cpa!=null)));
      if(!perChannel.length) return [];
      const best = rankByEfficiency(perChannel)[0]; // 이 광고주의 채널 중 가장 좋은 성과 하나만 선택
      const channels=[{key:best.channelKey,label:best.channelLabel,color:CHANNEL_COLORS[best.channelKey]??'#9ca3af'}];
      return [{ name:b.report.config.brandName, spend:best.spend, roas:best.roas, cpa:best.cpa, cpc:best.cpc, channels }];
    });
    return rankByEfficiency(items);
  },[brandSummaries,rankMetric]);
  const topAdvertisers=useMemo(()=>rankedAdvertisers.slice(0,5),[rankedAdvertisers]);
  const worstAdvertisers=useMemo(()=>{
    if(rankedAdvertisers.length<=topAdvertisers.length) return [];
    const topNames=new Set(topAdvertisers.map(a=>a.name));
    return [...rankedAdvertisers].reverse().filter(a=>!topNames.has(a.name)).slice(0,5);
  },[rankedAdvertisers,topAdvertisers]);
  // 분석/문제점/대응방안: 지금 선택된 기간·광고주 범위의 실제 숫자를 근거로 생성합니다.
  const dashboardInsights=useMemo(()=>{
    const analysis:string[]=[]; const problems:string[]=[]; const actions:string[]=[];
    if(periodSpend<=0){ analysis.push('이 기간에는 집계된 데이터가 없습니다.'); return {analysis,problems,actions}; }
    analysis.push(dbKpi?`이 기간 총 광고비는 ${money(periodSpend)}, DB는 ${dbCount.toLocaleString()}건, DB 단가는 ${dbCpa!=null?money(dbCpa):'-'}입니다.`:`이 기간 총 광고비는 ${money(periodSpend)}, 전환은 ${conversions.toLocaleString()}건, 평균 CPA는 ${cpa!=null?money(cpa):'-'}입니다.`);
    if(rankedPlatforms.length>=2){
      const best=rankedPlatforms[0], worst=rankedPlatforms[rankedPlatforms.length-1];
      analysis.push(`매체 중에서는 ${best.name}의 효율이 가장 좋고, ${worst.name}이 상대적으로 낮습니다.`);
      const worstBad = rankMetric==='cpc' ? (worst.cpc!=null && best.cpc!=null && worst.cpc > best.cpc*1.5)
        : rankMetric==='cpa' ? (worst.cpa!=null && best.cpa!=null && worst.cpa > best.cpa*1.5)
        : rankMetric==='roas' ? (worst.roas!=null && best.roas!=null && worst.roas < best.roas*0.6)
        : worst.roas!=null ? worst.roas < (best.roas??0)*0.6 : (worst.cpa!=null && best.cpa!=null && worst.cpa > best.cpa*1.5);
      if(worstBad){
        problems.push(`${worst.name}의 효율이 ${best.name} 대비 크게 낮습니다.`);
        actions.push(`${worst.name}은 소재·타겟팅을 재점검하고, 개선이 없으면 예산 비중을 줄이는 것을 검토하세요.`);
      }
    }
    const zeroConv = platformMap.filter(p=>(p.raw.spend??0)>0 && totalConversionsOf(p.raw)===0 && (p.raw.revenue??0)===0);
    if(zeroConv.length){
      problems.push(`${zeroConv.map(p=>p.name).join(', ')} — 광고비는 있는데 전환·매출이 0입니다.`);
      actions.push(`${zeroConv.map(p=>p.name).join(', ')}은 소재를 점검하거나 예산 재배분을 검토하세요.`);
    }
    if(!problems.length){
      analysis.push('현재 특별한 위험 신호는 감지되지 않았습니다.');
      if(rankedPlatforms[0]) actions.push(`효율이 가장 좋은 ${rankedPlatforms[0].name} 위주로 예산 증액 테스트를 검토해 볼 수 있습니다.`);
    }
    return {analysis,problems,actions};
  },[periodSpend,conversions,cpa,rankedPlatforms,platformMap,rankMetric,dbKpi,dbCount,dbCpa]);

  // 기간별 보기: 선택 구간이 14일 이하면 하루씩, 그보다 길면 7일 단위로 묶어서 보여줍니다.
  const periodBuckets=useMemo(()=>{
    const bucketSize=dates.length<=14?1:7;
    const buckets:{label:string;dates:string[]}[]=[];
    for(let i=0;i<dates.length;i+=bucketSize){
      const chunk=dates.slice(i,i+bucketSize);
      const label=bucketSize===1?chunk[0]:`${chunk[0]} ~ ${chunk[chunk.length-1]}`;
      buckets.push({label,dates:chunk});
    }
    return buckets.map(bucket=>{
      const raws=selectedReports.flatMap(report=>report.config.lineItems.map(i=>aggregate(report.data,i.key,bucket.dates)));
      return {label:bucket.label,raw:sumFields(raws)};
    });
  },[dates,selectedReports]);
  // 특정 채널에서 실제로 가장 CTR이 높은 광고주를 전체 데이터에서 계산합니다.
  const topBrandForChannel=(channelName:string)=>{
    let best:{brandName:string;ctr:number;cpc:number|null;roas:number|null;cpa:number|null;spend:number}|null=null;
    for(const r of selectedReports){
      const items=r.config.lineItems.filter(i=>platformName(i.key)===channelName);
      if(items.length===0)continue;
      const raw=sumFields(items.map(i=>aggregate(r.data,i.key,dates)));
      const ctr=computeMetric('ctr',raw)??0; const cpc=computeMetric('cpc',raw);
      const roas=computeMetric('roas',raw); const cpa=computeMetric('cost_per_db',raw); const spend=raw.spend??0;
      if(spend<=0)continue;
      const candidate={brandName:r.config.brandName,ctr,cpc,roas,cpa,spend};
      // 대시보드 전체 순위 기준(rankMetric)과 같은 기준으로 이 매체 안의 베스트 광고주를 고릅니다.
      // '자동' 기준은 상단 토글의 "자동(ROAS/CPA)" 표시와 맞춰, ROAS를 우선하고 없으면 CPA로 판단합니다.
      const isBetter = !best ? true
        : rankMetric==='roas' ? (roas??-Infinity) > (best.roas??-Infinity)
        : rankMetric==='cpa' ? (cpa!=null && (best.cpa==null || cpa < best.cpa))
        : rankMetric==='cpc' ? (cpc!=null && (best.cpc==null || cpc < best.cpc))
        : (roas!=null && best.roas!=null) ? roas>best.roas
        : (roas!=null) ? true
        : (best.roas!=null) ? false
        : (cpa!=null && (best.cpa==null || cpa < best.cpa));
      if(isBetter)best=candidate;
    }
    return best;
  };
  // 브랜드 예산 소진율도 월 예산 대비이므로, 선택 기간이 아니라 이번 달 1일 ~ 오늘(KST) 누적 광고비로 계산합니다.
  const budgetRows=useMemo(()=>selectedReports.map(report=>{
    const id=String(report.config.brandId);
    const advRows=monthRows.filter(r=>String(r.advertiserId)===id&&r.date>=monthRange.from&&r.date<=monthRange.to);
    const keys=Array.from(new Set([...report.config.lineItems.map(i=>i.key),...advRows.map(r=>r.channel)]));
    const channels=keys.map(key=>({key,label:report.config.lineItems.find(i=>i.key===key)?.label??CHANNEL_LABELS[key]??key,color:CHANNEL_COLORS[key]??'#9ca3af',spend:advRows.filter(r=>r.channel===key).reduce((s,r)=>s+(Number(r.spend)||0),0)}));
    const spend=channels.reduce((s,c)=>s+c.spend,0),budget=report.config.monthlyBudget??0,pct=budget?spend/budget*100:0;
    return {name:report.config.brandName,spend,budget,pct,status:getBudgetStatus({monthlyBudget:budget,currentSpend:spend}),channels};
  }),[selectedReports,monthRows,monthRange.from,monthRange.to]);

  const drillAdvertiserIds=useMemo(()=>selectedReports.map(r=>String(r.config.brandId)),[selectedReports]);
  const perfDrill:PerfDrillTarget|null=useMemo(()=>{
    if(pd.startsWith('media:'))return {kind:'media',name:pd.slice(6)};
    if(pd.startsWith('account:')){const id=pd.slice(8);const rep=liveReports.find(r=>String(r.config.brandId)===id);return rep?{kind:'account',advertiserId:id,name:rep.config.brandName}:null;}
    return null;
  },[pd,liveReports]);
  // 주소로 바로 들어온 경우에도 탭이 드릴다운 종류와 맞게 보이도록 맞춥니다.
  useEffect(()=>{if(perfDrill)setModeState(perfDrill.kind==='media'?'media':'account');},[perfDrill?.kind]);
  const open=(title:string,body:React.ReactNode)=>setModal({title,body});
  // AI 진단(무료): 지금 보고 있는 광고주 범위의 점검 후보. 숫자는 실제 성과 데이터로만 계산하고, 없으면 0건으로 보여줍니다.
  const aiDiag=useMemo(()=>{
    const ids=new Set(selectedReports.map(r=>String(r.config.brandId)));
    const names=new Set(selectedReports.map(r=>r.config.brandName));
    const recs=buildLiveRecommendations(campaignMetrics.rows,creativeMetrics.rows,keywordMetrics.rows)
      .filter(rec=>(rec.advertiserId&&ids.has(String(rec.advertiserId)))||names.has(rec.advertiserName))
      .sort((a,b)=>b.priorityScore-a.priorityScore);
    return {recs,summary:summarizeLiveRecommendations(recs)};
  },[campaignMetrics.rows,creativeMetrics.rows,keywordMetrics.rows,selectedReports]);
  const aiDiagLoading=campaignMetrics.loading||creativeMetrics.loading||keywordMetrics.loading;
  const aiActionable=aiDiag.summary.urgent+aiDiag.summary.needsImprovement+aiDiag.summary.expansionCandidate;
  const aiText=dbKpi?`선택 기간 광고비는 ${money(periodSpend)}, DB는 ${dbCount.toLocaleString()}건, DB 단가는 ${dbCpa!=null?money(dbCpa):'-'}입니다.`:`선택 기간 광고비는 ${money(periodSpend)}, 전환은 ${conversions.toLocaleString()}건입니다. ${roas!=null?`통합 ROAS는 ${roas.toFixed(0)}%입니다.`:'매출 추적 데이터가 부족합니다.'}`;

  return <div className="dashboard-v2">
    <header className="dashboard-v2-header">
      <div><span className="eyebrow">OVERVIEW</span><h1>전체 대시보드</h1><p>광고주와 매체의 핵심 성과, 예산, 위험 신호를 한 화면에서 관리합니다.</p></div>
      <div className="dashboard-header-actions">
        <div className="dash-sync"><div className="dash-sync-row">
          <div className="sync-status" title={lastSync.title}><i/> 마지막 동기화 {lastSync.label}</div>
          <button type="button" className="dash-sync-btn" onClick={()=>void todaySync.refresh()} disabled={todaySync.busy||!syncIds.length} title="지금 보이는 광고주의 오늘 숫자를 매체에서 바로 받아옵니다"><RefreshCw size={14} aria-hidden="true" className={todaySync.busy?'spin':undefined}/>{todaySync.busy?'받는 중':'새로고침'}</button>
        </div>
        <div className="dash-sync-msg" role="status" aria-live="polite">{todaySync.message}</div></div>
      </div>
    </header>

    <section className="dashboard-toolbar card">
      {filterValue&&<div className="footnote dash-filter-note" style={{marginBottom:8,width:'100%'}}>광고주 필터: <b>{filterValue}</b> (상단 검색에서 변경) · {selectedReports.length}개 브랜드 표시 중</div>}
      <MetricsDateBar compact/>
      {hasSalesRule&&<select value={salesFilter} aria-label="판매처" onChange={e=>setSalesFilter(e.target.value as 'all'|SalesChannel)} className="select-control" title="판매처: 구글은 전부 자사몰, 메타는 캠페인명에 TYF가 있으면 자사몰"><option value="all">전체 판매처</option>{SALES_CHANNELS.map(k=><option key={k} value={k}>{SALES_CHANNEL_LABEL[k]}만</option>)}</select>}
      <div className="toolbar-summary"><span>{range.from}</span><b>~</b><span>{range.to}</span></div>
      {salesActive&&<div className="footnote dash-sales-note" style={{width:'100%',marginTop:6,color:salesState==='error'?'#b91c1c':undefined}}>{salesState==='loading'?`${SALES_CHANNEL_LABEL[salesFilter as SalesChannel]} 캠페인 성과를 불러오는 중입니다...`:salesState==='error'?'판매처별 캠페인 성과를 불러오지 못해 전체 판매처 기준으로 보여주고 있습니다.':<><b>{SALES_CHANNEL_LABEL[salesFilter as SalesChannel]}</b> 캠페인만 합산 중<span className="dash-note-detail"> (구글은 전부 자사몰, 메타는 캠페인명에 TYF가 있으면 자사몰). 상단 지표·성과 표·추이 차트·이번 달 광고비·예산 소진율에 반영됩니다.</span></>}</div>}
      {range.to === new Date().toISOString().slice(0,10) && <div className="footnote dash-today-note" style={{width:'100%',marginTop:6}}>ℹ️ 오늘 네이버 전환 유형은 잠정치일 수 있습니다.<span className="dash-note-detail"> 네이버 쪽 전환 유형(구매/장바구니/DB 등) 확정 리포트가 아직 생성되지 않아 일부 계정은 잠정치로 표시되며, 익일 자동 동기화 시 정확한 값으로 자동 갱신됩니다.</span></div>}
    </section>

    <section className="metric-grid-v2">
      <button className="metric-card-v2" onClick={()=>open('선택 기간 광고비',<p>선택한 광고주와 기간의 모든 매체 광고비 합계입니다.</p>)}><div className="metric-icon spend">₩</div><div><span>{salesActive?`${SALES_CHANNEL_LABEL[salesFilter as SalesChannel]} `:''}선택 기간 광고비</span><strong>{money(periodSpend)}</strong><small>매체 통합 지출</small></div><ArrowUpRight size={16}/></button>
      <button className="metric-card-v2" onClick={()=>open('이번 달 광고비',<p>{filterValue.trim()||selectedId!=='all'?'현재 선택된 광고주 범위의 이번 달 누적 광고비입니다.':'등록된 전체 광고주의 이번 달 누적 광고비입니다.'}</p>)}><div className="metric-icon month">M</div><div><span>이번 달 광고비</span><strong>{money(monthSpend)}</strong><small>월 예산 대비 자동 집계</small></div><ArrowUpRight size={16}/></button>
      {dbKpi?<>
      <button className="metric-card-v2" onClick={()=>open('DB 수',<><p>매체에서 잡힌 DB(잠재고객·상담 신청 등) 전환 수입니다. 아래 성과 표의 'DB'와 같은 값이고, 구매 전환은 넣지 않습니다.</p><p>{dbKpiNote} 매출·ROAS로 보고 싶으면 KPI 관리에서 목표를 ROAS로 바꿔 주세요.</p></>)}><div className="metric-icon conversion">✓</div><div><span>DB 수</span><strong>{dbCount.toLocaleString()}건</strong><small>{dbRate!=null?`클릭 대비 ${dbRate.toFixed(2)}%`:'클릭 데이터 대기'}</small></div><ArrowUpRight size={16}/></button>
      <button className="metric-card-v2" onClick={()=>open('DB 단가',<><p>광고비 ÷ DB 수로 계산합니다. DB 1건을 얻는 데 든 광고비입니다.</p><p>{dbKpiNote}</p></>)}><div className="metric-icon roas">₩</div><div><span>DB 단가</span><strong>{dbCpa!=null?money(dbCpa):'-'}</strong><small>{dbCpa!=null?'DB 1건당 광고비':'DB 데이터 대기'}</small></div><ArrowUpRight size={16}/></button>
      </>:<>
      <button className="metric-card-v2" onClick={()=>open('전환 성과',<p>DB, 예약, 구매 등 연결된 전환 이벤트를 합산합니다.</p>)}><div className="metric-icon conversion">✓</div><div><span>전환</span><strong>{conversions.toLocaleString()}건</strong><small>{cpa!=null?`평균 CPA ${money(cpa)}`:'CPA 계산 대기'}</small></div><ArrowUpRight size={16}/></button>
      <button className="metric-card-v2" onClick={()=>open('ROAS 성과',<p>전환매출 ÷ 광고비 × 100으로 계산됩니다.</p>)}><div className="metric-icon roas">%</div><div><span>{salesActive?`${SALES_CHANNEL_LABEL[salesFilter as SalesChannel]} `:''}ROAS</span><strong>{roas!=null?`${roas.toFixed(0)}%`:'-'}</strong><small>{revenue?`전환매출 ${money(revenue)}`:'매출 데이터 대기'}</small></div><ArrowUpRight size={16}/></button>
      </>}
    </section>

    <div className="dashboard-primary-grid">
      <section className="card dashboard-ai-card">
        <div className="card-title-row"><div><span className="section-kicker">AI 진단 · 무료</span><h2><Bot size={18}/> AI 성과 분석</h2></div><button className="btn btn-primary btn-sm" onClick={()=>navigate('/insights/ai-recommendations')}><Sparkles size={13}/> AI 진단 전체 보기</button></div>
        <div className="ai-summary-box"><Sparkles size={18}/><div><strong>핵심 진단</strong><p>{aiText}</p></div></div>
        {aiDiagLoading?<p className="footnote">캠페인·소재·키워드 성과를 분석하는 중입니다.</p>
          :aiDiag.recs.length===0?<p className="footnote">선택한 광고주와 기간의 실제 성과에서 점검할 곳을 찾지 못했어요.</p>
          :<ul className="dashboard-ai-recs">{aiDiag.recs.slice(0,3).map(rec=><li key={rec.recommendationId}><button type="button" onClick={()=>navigate(`/insights/ai-recommendations/${encodeURIComponent(rec.recommendationId)}`)}><span className={`insight-status ${rec.priorityLabel==='긴급'?'warning':rec.type==='increase_budget'?'good':'action'}`}>{rec.priorityLabel}</span><b>{rec.title}</b><small>{rec.advertiserName}{rec.mediaName?` · ${rec.mediaName}`:''} · {rec.targetLabel}</small></button></li>)}</ul>}
      </section>
      <section className="card rule-card-v2">
        <div className="card-title-row"><div><span className="section-kicker">AI 광고 관리</span><h2><ShieldCheck size={18}/> AI가 손볼 곳</h2></div><span className={`status-chip ${aiActionable?'warning':'neutral'}`}>{aiDiagLoading?'확인 중':`${aiActionable}건`}</span></div>
        <div className="rule-stat-list">
          <button onClick={()=>navigate('/insights/ai-recommendations?type=urgent')}><span>긴급 대응</span><strong>{aiDiag.summary.urgent}건</strong></button>
          <button onClick={()=>navigate('/insights/ai-recommendations')}><span>개선 필요</span><strong>{aiDiag.summary.needsImprovement}건</strong></button>
          <button onClick={()=>navigate('/insights/ai-recommendations?type=increase_budget')}><span>확대 후보</span><strong>{aiDiag.summary.expansionCandidate}건</strong></button>
        </div>
        {aiLocked
          ? <button className="btn btn-primary full dashboard-ai-pro" onClick={()=>setProNotice(true)}><Lock size={13}/> 유니버스 PRO로 바로 조치하기</button>
          : <button className="btn btn-secondary full" onClick={()=>navigate('/ai-actions')}>오늘의 조치 보기</button>}
      </section>
    </div>

    <section className="card media-mix-v2">
      <div className="card-title-row"><div><span className="section-kicker">MEDIA MIX</span><h2>미디어믹스</h2><p>광고주별 매체 광고비 비중</p></div><div className="media-legend">{platformMap.map(p=><span key={p.name}><i style={{background:p.color}}/>{p.name}</span>)}</div></div>
      <div className="mix-list-v2">{brandSummaries.map(({report,total})=>{
        const spend=total.spend??0;
        const parts=report.config.lineItems.map(i=>{const value=aggregate(report.data,i.key,dates).spend??0;return {name:platformName(i.key),value,color:CHANNEL_COLORS[i.key]??MEDIA_COLORS.기타}}).filter(x=>x.value>0);
        return <article className="mix-row-v2" key={report.config.brandId}>
          <div className="mix-brand"><strong>{report.config.brandName}</strong><span>{money(spend)}</span></div>
          <div className="mix-content"><div className="mix-bar-v2">{parts.map((part,index)=><i key={`${part.name}-${index}`} style={{width:`${spend?part.value/spend*100:0}%`,background:part.color}} title={`${part.name} ${money(part.value)}`}/>)}</div>
          <div className="mix-breakdown">{parts.map((part,index)=><span key={`${part.name}-${index}`}><i style={{background:part.color}}/>{part.name}<b>{spend?`${(part.value/spend*100).toFixed(1)}%`:'0%'}</b></span>)}</div></div>
        </article>
      })}</div>
    </section>

    <section className="card performance-v2">
      <div className="card-title-row performance-head-v2"><div><span className="section-kicker">PERFORMANCE</span><h2>광고 성과 지표{!perfDrill&&mode!=='period'&&<span className="perf-drill-hint">행을 누르면 캠페인 → 세트 → 소재로 들어갑니다</span>}</h2></div><div className="view-mode-tabs"><button className={mode==='media'?'active':''} onClick={()=>setMode('media')}>매체별</button><button className={mode==='account'?'active':''} onClick={()=>setMode('account')}>계정별</button><button className={mode==='period'?'active':''} onClick={()=>setMode('period')}>기간별</button></div></div>
      {perfDrill?<DashboardPerformanceDrilldown refreshKey={refreshKey} target={perfDrill} advertiserIds={drillAdvertiserIds} platformOf={platformName} onBackToTop={closePerfDrill}/>:<>
      <div className="perf-filter-row" style={{display:'flex',flexWrap:'wrap',gap:6,padding:'0 20px 10px',fontSize:12}}>
        <span style={{color:'#94a3b8',alignSelf:'center'}}>필터:</span>
        {(mode==='media'?platformMap.map(p=>p.name):mode==='account'?brandSummaries.map(b=>b.report.config.brandName):periodBuckets.map(b=>b.label)).map(name=>(
          <button key={name} type="button" onClick={()=>togglePerfNameFilter(name)} className={`btn sm ${perfNameFilter.includes(name)?'primary':'secondary'}`} style={mode==='media'?{display:'inline-flex',alignItems:'center',gap:6}:undefined}>{mode==='media'&&<MediaLogo name={name} size={14}/>}{name}</button>
        ))}
        {perfNameFilter.length>0 && <button type="button" className="btn sm secondary" onClick={()=>setPerfNameFilter([])}>필터 해제</button>}
        {perfSortKey!=='name' && (
          <span style={{display:'flex',alignItems:'center',gap:5,marginLeft:8,color:'#64748b'}}>
            {perfSortKey.toUpperCase()} 범위:
            <input type="number" placeholder="최소" value={perfRangeMin} onChange={e=>setPerfRangeMin(e.target.value)} style={{width:80,padding:'3px 6px',border:'1px solid #e2e8f0',borderRadius:5,fontSize:12}}/>
            ~
            <input type="number" placeholder="최대" value={perfRangeMax} onChange={e=>setPerfRangeMax(e.target.value)} style={{width:80,padding:'3px 6px',border:'1px solid #e2e8f0',borderRadius:5,fontSize:12}}/>
            {(perfRangeMin||perfRangeMax) && <button type="button" className="btn sm secondary" onClick={()=>{setPerfRangeMin('');setPerfRangeMax('')}}>해제</button>}
          </span>
        )}
      </div>
      <div className="capture-table-wrap"><table><thead><tr><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('name')}>{mode==='media'?'매체':mode==='account'?'계정(광고주)':'기간'}{perfSortArrow('name')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('spend')}>광고비{perfSortArrow('spend')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('impressions')}>노출{perfSortArrow('impressions')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('cpm')}>CPM{perfSortArrow('cpm')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('clicks')}>클릭{perfSortArrow('clicks')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('ctr')}>CTR{perfSortArrow('ctr')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('cpc')}>CPC{perfSortArrow('cpc')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('conversions')}>전환{perfSortArrow('conversions')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('cvr')}>전환율{perfSortArrow('cvr')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('revenue')}>전환매출{perfSortArrow('revenue')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('cpa')}>CPA{perfSortArrow('cpa')}</th><th style={{cursor:'pointer'}} onClick={()=>togglePerfSort('roas')}>ROAS{perfSortArrow('roas')}</th></tr></thead><tbody>
        {mode==='media'&&perfSort(applyPerfRangeFilter(applyPerfNameFilter(platformMap,p=>p.name),p=>p.name,p=>p.raw),p=>p.name,p=>p.raw).map(p=>{const r=p.raw;return <tr key={p.name} className="perf-drill-row" title={`${p.name} 캠페인 보기`} onClick={()=>openPerfDrill(`media:${p.name}`)}><td><span className="media-name-cell"><MediaLogo name={p.name} size={16} fallbackColor={p.color}/>{p.name}<ChevronRight size={14} className="perf-drill-chevron"/></span></td><td>{money(r.spend??0)}</td><td>{(r.impressions??0).toLocaleString()}</td><td>{money(r.impressions?(r.spend??0)/r.impressions*1000:0)}</td><td>{(r.clicks??0).toLocaleString()}</td><td>{(computeMetric('ctr',r)??0).toFixed(2)}%</td><td>{money(computeMetric('cpc',r)??0)}</td><td>{conversionCell(r)}</td><td>{totalCvrOf(r).toFixed(2)}%</td><td>{r.revenue!=null?money(r.revenue):'-'}</td><td>{totalConversionsOf(r)?money(totalCpaOf(r)):'-'}</td><td>{computeMetric('roas',r)!=null?`${computeMetric('roas',r)!.toFixed(0)}%`:'-'}</td></tr>})}
        {mode==='account'&&perfSort(applyPerfRangeFilter(applyPerfNameFilter(brandSummaries,b=>b.report.config.brandName),b=>b.report.config.brandName,b=>b.total),b=>b.report.config.brandName,b=>b.total).map(({report,total:r})=><tr key={report.config.brandId} className="perf-drill-row" title={`${report.config.brandName} 캠페인 보기`} onClick={()=>openPerfDrill(`account:${report.config.brandId}`)}><td><span className="media-name-cell">{report.config.brandName}<ChevronRight size={14} className="perf-drill-chevron"/></span></td><td>{money(r.spend??0)}</td><td>{(r.impressions??0).toLocaleString()}</td><td>{money(r.impressions?(r.spend??0)/r.impressions*1000:0)}</td><td>{(r.clicks??0).toLocaleString()}</td><td>{(computeMetric('ctr',r)??0).toFixed(2)}%</td><td>{money(computeMetric('cpc',r)??0)}</td><td>{conversionCell(r)}</td><td>{totalCvrOf(r).toFixed(2)}%</td><td>{r.revenue!=null?money(r.revenue):'-'}</td><td>{totalConversionsOf(r)?money(totalCpaOf(r)):'-'}</td><td>{computeMetric('roas',r)!=null?`${computeMetric('roas',r)!.toFixed(0)}%`:'-'}</td></tr>)}
        {mode==='period'&&perfSort(applyPerfRangeFilter(applyPerfNameFilter(periodBuckets,b=>b.label),b=>b.label,b=>b.raw),b=>b.label,b=>b.raw).map(({label,raw:r})=><tr key={label}><td><span className="media-name-cell">{label}</span></td><td>{money(r.spend??0)}</td><td>{(r.impressions??0).toLocaleString()}</td><td>{money(r.impressions?(r.spend??0)/r.impressions*1000:0)}</td><td>{(r.clicks??0).toLocaleString()}</td><td>{(computeMetric('ctr',r)??0).toFixed(2)}%</td><td>{money(computeMetric('cpc',r)??0)}</td><td>{conversionCell(r)}</td><td>{totalCvrOf(r).toFixed(2)}%</td><td>{r.revenue!=null?money(r.revenue):'-'}</td><td>{totalConversionsOf(r)?money(totalCpaOf(r)):'-'}</td><td>{computeMetric('roas',r)!=null?`${computeMetric('roas',r)!.toFixed(0)}%`:'-'}</td></tr>)}
        <tr className="sum"><td>전체 합산</td><td>{money(total.spend??0)}</td><td>{(total.impressions??0).toLocaleString()}</td><td>{money(total.impressions?(total.spend??0)/total.impressions*1000:0)}</td><td>{(total.clicks??0).toLocaleString()}</td><td>{(computeMetric('ctr',total)??0).toFixed(2)}%</td><td>{money(computeMetric('cpc',total)??0)}</td><td>{conversionCell(total)}</td><td>{totalCvrOf(total).toFixed(2)}%</td><td>{revenue?money(revenue):'-'}</td><td>{totalConversionsOf(total)?money(totalCpaOf(total)):'-'}</td><td>{roas!=null?`${roas.toFixed(0)}%`:'-'}</td></tr>
      </tbody></table></div>
      </>}
    </section>

    <div className="dashboard-bottom-grid">
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">BUDGET</span><h2>브랜드 예산 소진율</h2></div></div><div className="budget-list-v2">{(showAllBudgets?budgetRows:budgetRows.slice(0,6)).map(b=>{return <button key={b.name} onClick={()=>open(`${b.name} 예산`,<div><p>{money(b.spend)} / {money(b.budget)} · {b.pct.toFixed(1)}% 소진</p>{b.channels.filter(c=>c.spend>0).map(c=><p key={c.key} style={{fontSize:13,display:'flex',alignItems:'center',gap:6}}><MediaLogo name={c.key} size={14} fallbackColor={c.color}/>{c.label}: {money(c.spend)}</p>)}</div>)}><div><span style={{display:'inline-flex',alignItems:'center',gap:6}}>{b.channels.map(c=><MediaLogo key={c.key} name={c.key} title={c.label} size={14} fallbackColor={c.color}/>)}{b.name}</span><b>{b.pct.toFixed(1)}%</b></div><small>{money(b.spend)} / {money(b.budget)}</small><div className="budget-track">{b.budget>0?b.channels.filter(c=>c.spend>0).map(c=><i key={c.key} title={`${c.label} ${money(c.spend)}`} style={{width:`${Math.min(100,c.spend/b.budget*100)}%`,background:c.color}}/>):null}</div></button>})}</div>{budgetRows.length>6&&<button className="btn secondary" style={{marginTop:10,width:'100%'}} onClick={()=>setShowAllBudgets(v=>!v)}>{showAllBudgets?'접기':`+ 더 보기 (${budgetRows.length-6}개 더)`}</button>}</section>
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">ACTION</span><h2>추천 조치</h2></div><span className={`status-chip ${dashboardInsights.actions.length?'warning':'neutral'}`}>{dashboardInsights.actions.length}건</span></div>{dashboardInsights.actions.length?(<ul className="dashboard-action-list">{dashboardInsights.actions.map((a,i)=><li key={i}>{a}</li>)}</ul>):(<div className="dashboard-empty"><Check size={24}/><strong>현재 긴급 조치가 없습니다.</strong><p>성과 변화가 감지되면 자동으로 추천합니다.</p></div>)}</section>
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">RISK</span><h2>위험 소재</h2></div></div><div className="dashboard-empty"><AlertTriangle size={24}/><strong>위험 소재 없음</strong><p>피로도 기준을 초과한 소재가 없습니다.</p></div></section>
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">TOP ADS</span><h2>우수 광고</h2></div></div><div className="top-ads-v2">{rankedPlatforms.slice(0,3).map((rp,i)=>{const p=platformMap.find(m=>m.name===rp.name);if(!p)return null;const top=topBrandForChannel(p.name);const item=top?topItemForChannel(p.name,top.brandName):null;const fallback=TOP_ITEM_BY_CHANNEL[p.name]??TOP_ITEM_BY_CHANNEL.기타;const criterionLabel=rankMetric==='roas'?'ROAS 높은':rankMetric==='cpa'?'CPA 낮은':rankMetric==='cpc'?'CPC 낮은':'ROAS 높은(매출 데이터가 없으면 CPA 낮은)';return <button key={p.name} onClick={()=>open(`${p.name} 우수 광고 상세`,<div className="top-ad-detail"><div className="top-ad-detail-row"><span>광고주</span><b>{top?top.brandName:'데이터 없음'}</b></div><div className="top-ad-detail-row"><span>{item?item.itemType:fallback.itemType}</span><b>{item?item.itemName:'연동된 소재/키워드 데이터 없음'}</b></div><div className="top-ad-detail-row"><span>CTR</span><b>{top?top.ctr.toFixed(2):'-'}%</b></div><div className="top-ad-detail-row"><span>CPC</span><b>{top?.cpc!=null?money(top.cpc):'-'}</b></div><p className="footnote">이 매체 안에서 {criterionLabel} 순으로 뽑은 광고주입니다(대시보드 상단 "순위 기준"과 연동됩니다). {item?'광고비 기준 1위 항목의 실제 이름입니다.':'설정 > 매체 계정 연동에서 소재·키워드 데이터가 동기화되면 실제 이름이 표시됩니다.'}</p></div>)}><b>{String(i+1).padStart(2,'0')}</b><span><MediaLogo name={p.name} size={16} fallbackColor={p.color} style={{marginRight:6}}/>{p.name} 고성과 광고</span><em>상세</em></button>})}</div></section>
    </div>

    <TrendComboChart
      title="일자별 광고비 전환 추이"
      subtitle="지금 선택된 광고주 범위·기간 기준입니다. 범례를 눌러 지표를 껐다 켤 수 있고, 하단 슬라이더로 구간을 좁혀 볼 수 있습니다."
      dates={chartDates}
      summary={[
        { label: '기간 총 광고비', value: money(dailySeries.reduce((s,d)=>s+d.spend,0)) },
        { label: '기간 총 전환', value: `${dailySeries.reduce((s,d)=>s+d.db+d.purchases,0).toLocaleString()}건` },
      ]}
      series={[
        { name: '광고비', data: dailySeries.map(d=>d.spend), color: '#2563eb', type: 'bar', format: 'currency' },
        { name: 'DB 전환', data: dailySeries.map(d=>d.db), color: '#16a34a', type: 'line', format: 'number', yAxisIndex: 1 },
        { name: '구매 전환', data: dailySeries.map(d=>d.purchases), color: '#7c3aed', type: 'line', format: 'number', yAxisIndex: 1 },
        { name: '매출', data: dailySeries.map(d=>d.revenue), color: '#f59e0b', type: 'line', format: 'currency' },
      ]}
    />

    <div className="rank-metric-toggle">
      <span>순위 기준</span>
      <button className={rankMetric==='auto'?'active':''} onClick={()=>setRankMetric('auto')}>자동(ROAS/CPA)</button>
      <button className={rankMetric==='roas'?'active':''} onClick={()=>setRankMetric('roas')}>ROAS</button>
      <button className={rankMetric==='cpa'?'active':''} onClick={()=>setRankMetric('cpa')}>CPA</button>
      <button className={rankMetric==='cpc'?'active':''} onClick={()=>setRankMetric('cpc')}>CPC</button>
    </div>
    <div className={isAdmin ? "dashboard-top5-grid" : "dashboard-top5-grid dashboard-top5-grid-2col"}>
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">RANKING</span><h2>매체 성과 TOP 5</h2><p>이 기간·이 광고주 범위 기준</p></div></div>
        <div className="top5-list">{topPlatforms.length===0&&<p className="muted" style={{padding:'12px 4px'}}>집계된 데이터가 없습니다.</p>}
          {topPlatforms.map((p,i)=>(
            <div className="top5-row" key={p.name}>
              <b className={`top5-rank r${i+1}`}>{i+1}</b>
              <MediaLogo name={p.name} size={18} fallbackColor={p.color} style={{marginRight:2}}/>
              <span className="top5-name">{p.name}</span>
              <span className="top5-metric">{rankLabel(p.roas,p.cpa,p.cpc)}</span>
              <span className="top5-spend">{money(p.spend)}</span>
            </div>
          ))}
        </div>
      </section>
      {isAdmin && <section className="card"><div className="card-title-row"><div><span className="section-kicker">RANKING</span><h2>광고주 성과 TOP 5</h2><p>이 기간·이 광고주 범위 기준</p></div></div>
        <div className="top5-list">{topAdvertisers.length===0&&<p className="muted" style={{padding:'12px 4px'}}>집계된 데이터가 없습니다.</p>}
          {topAdvertisers.map((b,i)=>(
            <div className="top5-row advertiser" key={b.name}>
              <b className={`top5-rank r${i+1}`}>{i+1}</b>
              <span className="top5-name">{b.name}</span>
              <span style={{display:'flex',gap:4,marginRight:6}}>{b.channels.map(c=><MediaLogo key={c.key} name={c.key} title={c.label} size={14} fallbackColor={c.color}/>)}</span>
              <span className="top5-metric">{rankLabel(b.roas,b.cpa,b.cpc)}</span>
              <span className="top5-spend">{money(b.spend)}</span>
            </div>
          ))}
        </div>
      </section>}
      <section className="card"><div className="card-title-row"><div><span className="section-kicker">RANKING</span><h2>매체 성과 WORST 5</h2><p>효율이 가장 낮은 매체입니다. 점검이 필요할 수 있습니다.</p></div></div>
        <div className="top5-list">{worstPlatforms.length===0&&<p className="muted" style={{padding:'12px 4px'}}>표시할 항목이 없습니다.</p>}
          {worstPlatforms.map((p,i)=>(
            <div className="top5-row worst" key={p.name}>
              <b className="top5-rank worst-rank">{i+1}</b>
              <MediaLogo name={p.name} size={18} fallbackColor={p.color} style={{marginRight:2}}/>
              <span className="top5-name">{p.name}</span>
              <span className="top5-metric worst-metric">{rankLabel(p.roas,p.cpa,p.cpc)}</span>
              <span className="top5-spend">{money(p.spend)}</span>
            </div>
          ))}
        </div>
      </section>
      {isAdmin && <section className="card"><div className="card-title-row"><div><span className="section-kicker">RANKING</span><h2>광고주 성과 WORST 5</h2><p>효율이 가장 낮은 광고주입니다. 점검이 필요할 수 있습니다.</p></div></div>
        <div className="top5-list">{worstAdvertisers.length===0&&<p className="muted" style={{padding:'12px 4px'}}>표시할 항목이 없습니다.</p>}
          {worstAdvertisers.map((b,i)=>(
            <div className="top5-row advertiser worst" key={b.name}>
              <b className="top5-rank worst-rank">{i+1}</b>
              <span className="top5-name">{b.name}</span>
              <span style={{display:'flex',gap:4,marginRight:6}}>{b.channels.map(c=><MediaLogo key={c.key} name={c.key} title={c.label} size={14} fallbackColor={c.color}/>)}</span>
              <span className="top5-metric worst-metric">{rankLabel(b.roas,b.cpa,b.cpc)}</span>
              <span className="top5-spend">{money(b.spend)}</span>
            </div>
          ))}
        </div>
      </section>}
    </div>

    <section className="card report-insight-card">
      <div className="daily-report-section-head"><div><h3>분석 문제점 대응방안</h3><p>지금 화면의 실제 데이터를 기준으로 자동 생성된 인사이트입니다. 참고용이며 최종 판단은 담당자가 확인해 주세요.</p></div></div>
      <div className="report-insight-grid">
        <div className="report-insight-col analysis"><h4>📊 분석</h4>{dashboardInsights.analysis.map((t,i)=><p key={i}>{t}</p>)}</div>
        <div className="report-insight-col problems"><h4>⚠️ 문제점</h4>{dashboardInsights.problems.length?dashboardInsights.problems.map((t,i)=><p key={i}>{t}</p>):<p className="muted">특별한 문제점이 감지되지 않았습니다.</p>}</div>
        <div className="report-insight-col actions"><h4>💡 대응방안</h4>{dashboardInsights.actions.map((t,i)=><p key={i}>{t}</p>)}</div>
      </div>
    </section>
    {modal&&<Modal title={modal.title} onClose={()=>setModal(null)}>{modal.body}</Modal>}
    {proNotice&&<PaidPlanModal menuLabel="유니버스 PRO" title={AI_PRO_NOTICE.title} body={AI_PRO_NOTICE.body} onClose={()=>setProNotice(false)}/>}
  </div>
}
