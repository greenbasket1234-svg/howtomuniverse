import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Search, Power, CalendarClock } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge } from '../components/Badge';
import { CampaignTypeTag } from '../components/ChannelTag';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { apiFetch } from '../hooks/useApi';
import { KEYWORD_PLATFORMS, type KeywordAnalysisGrade, type KeywordPlatform } from '../data/keywordAnalysisMock';
import { getPlatformColor } from '../utils/platformColors';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useMetricRows } from '../hooks/useMetrics';
import { useSortableRows } from '../hooks/useSortableRows';
import type { KeywordMetricRow } from '../types/metrics';
import { automationApi, ruleScheduleSummary, type AutomationRule } from '../automation/automationApi';
import { TargetAutomationModal } from './CampaignManagementPage';
import { MediaLogo } from '../components/MediaLogo';

type KeywordPlatformFilter = '전체' | KeywordPlatform;
const CHANNEL_TO_PLATFORM: Record<string, KeywordPlatform> = { naver: '네이버', google: '구글', kakao: '카카오', daangn: '당근' };
const PLATFORM_TO_CHANNEL: Record<KeywordPlatform, string> = { 네이버: 'naver', 구글: 'google', 카카오: 'kakao', 당근: 'daangn' };

function gradeOf(row: { impressions: number; clicks: number; spend: number; conversions: number }): KeywordAnalysisGrade {
  if (row.spend > 0 && row.conversions === 0 && row.clicks >= 10) return 'waste';
  if (row.impressions > 100 && row.clicks === 0) return 'exclude_candidate';
  const cvr = row.clicks ? row.conversions / row.clicks : 0;
  if (cvr >= 0.05 && row.conversions >= 2) return 'high_performance';
  const ctr = row.impressions ? row.clicks / row.impressions : 0;
  if (ctr >= 0.03 && row.clicks < 20) return 'expansion_candidate';
  return 'stable';
}
const gradeLabel: Record<KeywordAnalysisGrade, string> = {high_performance:'고성과',stable:'안정',waste:'비용 낭비',exclude_candidate:'제외 후보',expansion_candidate:'확장 후보'};
const gradeTone: Record<KeywordAnalysisGrade, 'success'|'neutral'|'danger'|'warning'|'accent'> = {high_performance:'success',stable:'neutral',waste:'danger',exclude_candidate:'warning',expansion_candidate:'accent'};
function pct(n:number,d:number){return d?`${(n/d*100).toFixed(2)}%`:'-'}
function currency(n:number){return `₩${Math.round(n).toLocaleString()}`}
function connectionLabel(status?:string){if(status==='connected')return '연동';if(status==='connector_unimplemented')return '커넥터 미구현';if(status==='error')return '동기화 오류';return '미연동'}

export function KeywordAnalysisBrandListPage(){
  const [query,setQuery]=useState('');
  const [advertisers]=useAdvertisers();
  const {rows:metricRows,meta,loading}=useMetricRows<KeywordMetricRow>('/metrics/keywords');
  const rows=useMemo(()=>advertisers.filter(a=>a.name.toLowerCase().includes(query.trim().toLowerCase())),[advertisers,query]);
  return <div>
    <PageHeader title="키워드 분석" description="매체 API에서 선택 기간에 수집된 실제 키워드 성과만 표시합니다."/>
    <MetricsDateBar/>
    <div className="search-input-wrap"><Search size={15}/><input className="search-input" placeholder="광고주 이름으로 검색" value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="card" style={{padding:0}}><div className="table-scroll"><table className="brand-table"><thead><tr><th>광고주명</th><th>키워드 매체 연동</th><th className="num">실제 키워드 수</th><th></th></tr></thead><tbody>
      {rows.map(advertiser=>{const advRows=metricRows.filter(m=>m.advertiserId===advertiser.id);const conn=(meta?.connections||[]).filter(c=>c.advertiserId===advertiser.id&&['naver','google','kakao','daangn'].includes(c.channel));const uniqueKeywordCount=new Set(advRows.map(r=>r.keywordId||r.keyword)).size;return <tr key={advertiser.id}><td className="brand-name-cell"><Link className="brand-name-link" to={`/keywords/${advertiser.id}/analysis`}>{advertiser.name}</Link></td><td><div className="keyword-platform-badges">{KEYWORD_PLATFORMS.map(platform=>{const channel=PLATFORM_TO_CHANNEL[platform];const c=conn.find(x=>x.channel===channel);return <Badge key={platform} tone={c?.status==='connected'?'success':c?.status==='error'?'danger':'neutral'}>{platform} · {connectionLabel(c?.status)}</Badge>})}</div></td><td className="num">{advRows.length.toLocaleString()}개{uniqueKeywordCount>=2000&&<div title="네이버는 키워드가 많으면 동기화 시간이 오래 걸려 상위 2000개까지만 수집합니다. 캠페인 분석 합계보다 이 화면 합계가 적을 수 있습니다." style={{fontSize:11,color:'#a35b00',marginTop:2}}>⚠ 2000개 제한 도달 가능</div>}</td><td style={{textAlign:'right'}}><Link className="btn btn-primary" to={`/keywords/${advertiser.id}/analysis`}>분석 보기</Link></td></tr>})}
      {!loading&&rows.length===0&&<tr><td colSpan={4} style={{textAlign:'center',padding:28,color:'var(--text-muted)'}}>광고주가 없습니다.</td></tr>}
    </tbody></table></div></div>
  </div>;
}

export function KeywordAnalysisPage(){
  const {brandId}=useParams();
  const [searchParams]=useSearchParams();
  const [query,setQuery]=useState('');
  const [grade,setGrade]=useState<'all'|KeywordAnalysisGrade>('all');
  const [campaign,setCampaign]=useState('전체');
  const requested=searchParams.get('platform');
  const [platform,setPlatform]=useState<KeywordPlatformFilter>(requested&&(KEYWORD_PLATFORMS as string[]).includes(requested)?requested as KeywordPlatform:'전체');
  const [advertisers]=useAdvertisers();
  const found=advertisers.find(a=>a.id===brandId);
  const {rows:metricRows,meta,loading,error}=useMetricRows<KeywordMetricRow>('/metrics/keywords',{advertiserId:brandId});
  // 90일 이상 조회하면 키워드가 많은 계정은 화면이 심하게 느려질 수 있어(수천 개 키워드를
  // 그대로 그리고 정렬해야 함), 90일 이상일 때는 기본으로 전환이 1건이라도 있는 키워드만
  // 보여줍니다. 꺼서 전체를 볼 수도 있습니다.
  const rangeDays=meta?.from&&meta?.to?Math.round((new Date(meta.to).getTime()-new Date(meta.from).getTime())/86_400_000)+1:0;
  const isLongRange=rangeDays>=90;
  const [convertedOnly,setConvertedOnly]=useState(isLongRange);
  useEffect(()=>{setConvertedOnly(isLongRange)},[isLongRange]);

  // found가 아직 없을 때(광고주 목록이 비동기로 로딩 중일 때)도 훅 호출 순서가 항상 같아야 하므로,
  // 조기 리턴(이 아래) 전에 필요한 훅을 전부 미리 호출해둡니다. (React 훅 규칙)
  const allRows=metricRows.filter(m=>platform==='전체'||CHANNEL_TO_PLATFORM[m.channel]===platform).map((m,i)=>({
    id:`${m.channel}-${m.keywordId||m.keyword}-${i}`,platform:CHANNEL_TO_PLATFORM[m.channel]??m.channel,keyword:m.keyword,campaign:m.campaignName||'-',campaignType:m.campaignType||'-',adGroup:m.adgroupName||m.adgroupId||'-',
    impressions:m.impressions,clicks:m.clicks,spend:m.spend,conversions:m.dbCount+(m.purchases||0)+(m.unconfirmed||0),dbCount:m.dbCount,unconfirmed:m.unconfirmed||0,purchases:m.purchases||0,addToCart:m.addToCart||0,completeRegistration:m.completeRegistration||0,revenue:m.revenue||0,
    onOffStatus:m.status||'unknown',keywordId:m.keywordId,channel:m.channel,advertiserId:m.advertiserId,
    grade:gradeOf({impressions:m.impressions,clicks:m.clicks,spend:m.spend,conversions:m.dbCount+(m.purchases||0)+(m.unconfirmed||0)})
  }));
  const zeroConversionCount=allRows.filter(r=>r.conversions===0).length;
  const filteredRowsBase=allRows.filter(r=>(!convertedOnly||r.conversions>0)&&(!query||r.keyword.toLowerCase().includes(query.toLowerCase()))&&(grade==='all'||r.grade===grade)&&(campaign==='전체'||r.campaign===campaign));
  const campaigns=['전체',...new Set(allRows.map(r=>r.campaign).filter(c=>c&&c!=='-'))];
  const filteredRowsWithMetrics=filteredRowsBase.map(row=>({...row,cpm:row.impressions?row.spend/row.impressions*1000:0,cpc:row.clicks?row.spend/row.clicks:0,cvr:row.clicks?row.conversions/row.clicks:0,cpa:row.conversions?row.spend/row.conversions:0,roas:row.spend?row.revenue/row.spend*100:0,ctr:row.impressions?row.clicks/row.impressions:0}));
  const {sorted:filteredRows,toggleSort,arrow}=useSortableRows(filteredRowsWithMetrics,'spend',(r,k)=>(r as any)[k]);
  const [statusOverride,setStatusOverride]=useState<Record<string,'on'|'off'>>({});
  const [togglingId,setTogglingId]=useState<string|null>(null);
  const toggleKeywordStatus=(row:{id:string;keyword:string;keywordId?:string;channel:string;advertiserId?:string;onOffStatus:'on'|'off'|'unknown'})=>{
    if(!row.keywordId||!row.advertiserId)return;
    const current=statusOverride[row.id]||row.onOffStatus;
    const nextStatus=current==='on'?'off':'on';
    if(!confirm(`키워드 "${row.keyword}"를 실제로 ${nextStatus==='off'?'중지':'재개'}할까요? 이 작업은 실제 광고 계정에 바로 반영됩니다.`))return;
    setTogglingId(row.id);
    apiFetch('/campaigns',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.keywordId,targetType:'keyword',channel:row.channel,advertiserId:row.advertiserId,status:nextStatus})})
      .then(()=>setStatusOverride(prev=>({...prev,[row.id]:nextStatus})))
      .catch(err=>alert(err instanceof Error?err.message:'상태 변경에 실패했습니다.'))
      .finally(()=>setTogglingId(null));
  };
  // 키워드 ON/OFF 예약 - 캠페인·소재 관리와 완전히 같은 서버 저장소(automation_rules)를 씁니다.
  const [autoRules,setAutoRules]=useState<AutomationRule[]>([]);
  const reloadAutoRules=()=>{automationApi.rules.list('campaign').then(setAutoRules).catch(()=>setAutoRules([]));};
  useEffect(()=>{reloadAutoRules();},[]);
  const rulesForKeyword=(row:{keywordId?:string;channel:string})=>autoRules.filter(x=>x.config?.targetType==='keyword'&&String(x.config?.targetId)===String(row.keywordId)&&x.config?.channel===row.channel);
  const [scheduleTarget,setScheduleTarget]=useState<{id:string;keyword:string;keywordId?:string;channel:string;advertiserId?:string}|null>(null);

  if(!found)return <div><Link className="breadcrumb-back" to="/keywords">← 광고주 목록으로</Link><PageHeader title="광고주를 찾을 수 없습니다" description="키워드 분석 대상 광고주가 존재하지 않습니다."/></div>;

  const high=allRows.filter(r=>r.grade==='high_performance'),waste=allRows.filter(r=>r.grade==='waste'),exclude=allRows.filter(r=>r.grade==='exclude_candidate'),expansion=allRows.filter(r=>r.grade==='expansion_candidate');
  const connections=(meta?.connections||[]).filter(c=>c.advertiserId===brandId&&['naver','google','kakao','daangn'].includes(c.channel));

  return <div>
    <Link className="breadcrumb-back" to="/keywords">← 광고주 목록으로</Link>
    <PageHeader title={`${found.name} 키워드 분석`} description="선택한 기간의 실제 keyword_daily_metrics로 노출·클릭·광고비·전환 효율을 분석합니다."/>
    <MetricsDateBar/>
    {isLongRange&&<div className="content-notice" style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}>
      <span>{rangeDays}일 조회라 키워드가 많으면 느려질 수 있어, 전환이 1건이라도 있는 키워드만 기본으로 표시합니다{zeroConversionCount>0&&convertedOnly?` (전환 0건 ${zeroConversionCount.toLocaleString()}개 숨김)`:''}.</span>
      <button type="button" className="btn secondary mini" onClick={()=>setConvertedOnly(v=>!v)}>{convertedOnly?'전체 키워드 보기':'전환 있는 키워드만 보기'}</button>
    </div>}
    <div className="keyword-platform-badges" style={{marginBottom:14}}>{KEYWORD_PLATFORMS.map(item=>{const c=connections.find(x=>x.channel===PLATFORM_TO_CHANNEL[item]);return <Badge key={item} tone={c?.status==='connected'?'success':c?.status==='error'?'danger':'neutral'}>{item} · {connectionLabel(c?.status)}</Badge>})}</div>
    {error&&<div className="card" style={{color:'#b91c1c',borderColor:'#fecaca'}}>{error}</div>}
    <div className="summary-grid">
      <div className="summary-card"><div className="summary-card-label">전체 키워드</div><div className="summary-card-value">{allRows.length}개</div></div>
      <div className="summary-card"><div className="summary-card-label">고성과</div><div className="summary-card-value">{high.length}개</div></div>
      <div className="summary-card"><div className="summary-card-label">비용 낭비</div><div className="summary-card-value">{waste.length}개</div></div>
      <div className="summary-card"><div className="summary-card-label">제외 후보</div><div className="summary-card-value">{exclude.length}개</div></div>
      <div className="summary-card"><div className="summary-card-label">확장 후보</div><div className="summary-card-value">{expansion.length}개</div></div>
    </div>
    <div className="keyword-toolbar"><select className="form-select keyword-platform-select" value={platform} onChange={e=>setPlatform(e.target.value as KeywordPlatformFilter)}><option value="전체">전체</option>{KEYWORD_PLATFORMS.map(item=><option key={item}>{item}</option>)}</select><select className="form-select" value={campaign} onChange={e=>setCampaign(e.target.value)}>{campaigns.map(c=><option key={c} value={c}>{c==='전체'?'전체 캠페인':c}</option>)}</select><div className="search-input-wrap" style={{marginBottom:0}}><Search size={15}/><input className="search-input" placeholder="키워드 검색" value={query} onChange={e=>setQuery(e.target.value)}/></div><select className="form-select" value={grade} onChange={e=>setGrade(e.target.value as typeof grade)}><option value="all">전체 분석 등급</option><option value="high_performance">고성과</option><option value="stable">안정</option><option value="waste">비용 낭비</option><option value="exclude_candidate">제외 후보</option><option value="expansion_candidate">확장 후보</option></select></div>
    <div className="card" style={{padding:0}}><div className="table-scroll keyword-scroll-box"><table className="data-table keyword-analysis-table"><thead><tr>
      <th>매체</th>
      <th>상태</th><th>작업</th><th>자동 일정</th>
      <th className="sortable-th" onClick={()=>toggleSort('keyword')}>키워드{arrow('keyword')}</th>
      <th>캠페인</th><th>유형</th><th>광고그룹</th>
      <th className="num sortable-th" onClick={()=>toggleSort('impressions')}>노출{arrow('impressions')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('clicks')}>클릭{arrow('clicks')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('ctr')}>CTR{arrow('ctr')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('cpc')}>CPC{arrow('cpc')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('cpm')}>CPM{arrow('cpm')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('spend')}>광고비{arrow('spend')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('dbCount')}>DB 전환{arrow('dbCount')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('unconfirmed')} title="상세 리포트가 아직 없는 시점(주로 오늘)이라 확정 분류 못 한 전환">미확인 ⓘ{arrow('unconfirmed')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('purchases')}>구매 전환{arrow('purchases')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('addToCart')}>장바구니 담기{arrow('addToCart')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('completeRegistration')}>회원가입{arrow('completeRegistration')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('cvr')}>전환율{arrow('cvr')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('cpa')}>CPA{arrow('cpa')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('revenue')}>전환매출{arrow('revenue')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('roas')}>ROAS{arrow('roas')}</th>
      <th>분석</th>
    </tr></thead><tbody>
      {filteredRows.map(row=>{const st=statusOverride[row.id]||row.onOffStatus;return <tr key={row.id}><td><Badge tone="accent" style={{background:`${getPlatformColor(row.platform)}1a`,color:getPlatformColor(row.platform),border:`1px solid ${getPlatformColor(row.platform)}55`,display:'inline-flex',alignItems:'center',gap:5}}><MediaLogo name={row.platform} size={13}/>{row.platform}</Badge></td>
      <td><Badge tone={st==='on'?'success':st==='off'?'neutral':'warning'}>{st==='on'?'ON':st==='off'?'OFF':'확인 필요'}</Badge></td>
      <td>{row.keywordId&&row.channel==='naver'?<div style={{display:'flex',gap:4}}><button className="icon-btn" title="ON/OFF" disabled={togglingId===row.id} onClick={()=>toggleKeywordStatus(row)}><Power size={15}/></button><button className="icon-btn" title="ON/OFF 일정 설정" onClick={()=>setScheduleTarget(row)}><CalendarClock size={15}/></button></div>:<span title="Meta는 키워드 단위 ON/OFF를 지원하지 않습니다">-</span>}</td>
      <td>{(()=>{const myRules=rulesForKeyword(row);return myRules.length===0?'-':<span title={myRules.map(x=>`${x.name}(${x.enabled?'ON':'중지'})`).join('\n')}>{ruleScheduleSummary(myRules[0])} · {myRules[0].config?.action==='on'?'켜기':'끄기'}{myRules.length>1?` 외 ${myRules.length-1}개`:''}</span>;})()}</td>
      <td><strong>{row.keyword}</strong></td><td>{row.campaign}</td><td><CampaignTypeTag type={row.campaignType}/></td><td>{row.adGroup}</td><td className="num">{row.impressions.toLocaleString()}</td><td className="num">{row.clicks.toLocaleString()}</td><td className="num">{pct(row.clicks,row.impressions)}</td><td className="num">{row.clicks?currency(row.spend/row.clicks):'-'}</td><td className="num">{row.impressions?currency(row.cpm):'-'}</td><td className="num metric-emphasis">{currency(row.spend)}</td><td className="num">{row.dbCount.toLocaleString()}</td><td className="num">{row.unconfirmed?row.unconfirmed.toLocaleString():'-'}</td><td className="num">{row.purchases.toLocaleString()}</td><td className="num">{row.addToCart?row.addToCart.toLocaleString():'-'}</td><td className="num">{row.completeRegistration?row.completeRegistration.toLocaleString():'-'}</td><td className="num">{pct(row.conversions,row.clicks)}</td><td className="num">{row.conversions?currency(row.spend/row.conversions):'-'}</td><td className="num">{row.revenue?currency(row.revenue):'-'}</td><td className={`num ${row.roas>=200?'metric-positive':row.roas>0&&row.roas<100?'metric-negative':''}`}>{row.revenue?`${row.roas.toFixed(1)}%`:'-'}</td><td><Badge tone={gradeTone[row.grade]}>{gradeLabel[row.grade]}</Badge></td>
      </tr>;})}
      {!loading&&filteredRows.length===0&&<tr><td colSpan={20} style={{textAlign:'center',padding:30,color:'var(--text-muted)'}}>선택한 기간에 수집된 실제 키워드 데이터가 없습니다. 미연동 매체는 0으로 생성하지 않습니다.</td></tr>}
    </tbody></table></div></div>
    <div className="keyword-analysis-cards"><div className="card"><div className="card-title">고성과 키워드</div>{high.map(r=><p key={r.id} className="analysis-item"><Badge tone="success">{r.keyword}</Badge> 전환율 {pct(r.conversions,r.clicks)}</p>)}</div><div className="card"><div className="card-title">비용 낭비 키워드</div>{waste.map(r=><p key={r.id} className="analysis-item"><Badge tone="danger">{r.keyword}</Badge> 클릭 대비 전환 0건</p>)}</div><div className="card"><div className="card-title">제외 키워드 후보</div>{exclude.map(r=><p key={r.id} className="analysis-item"><Badge tone="warning">{r.keyword}</Badge> 노출 대비 클릭 0건</p>)}</div><div className="card"><div className="card-title">확장 키워드 후보</div>{expansion.map(r=><p key={r.id} className="analysis-item"><Badge tone="accent">{r.keyword}</Badge> CTR {pct(r.clicks,r.impressions)}</p>)}</div></div>
    {scheduleTarget&&scheduleTarget.keywordId&&scheduleTarget.advertiserId&&(
      <TargetAutomationModal
        targetType="keyword"
        targetId={scheduleTarget.keywordId}
        targetName={scheduleTarget.keyword}
        channel={scheduleTarget.channel}
        advertiserId={scheduleTarget.advertiserId}
        rules={rulesForKeyword(scheduleTarget)}
        onClose={()=>setScheduleTarget(null)}
        onChanged={reloadAutoRules}
      />
    )}
  </div>;
}
