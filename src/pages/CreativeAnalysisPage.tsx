import { useMemo, useState, useCallback, type CSSProperties, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CONTENT_STUDIO_URL, contentStudioPath } from '../data/universeMenu';
import { apiFetch } from '../hooks/useApi';
import {
  AlertTriangle, ArrowDownRight, ArrowLeft, ArrowUpRight, BarChart3, ChevronRight,
  CircleDollarSign, Clapperboard, CopyPlus, Database, FileText, Gauge, Image as ImageIcon,
  MousePointerClick, RefreshCw, Search, Sparkles, Target, TrendingDown, TrendingUp,
  UsersRound, Wand2, WalletCards
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { loadDbRows } from '../utils/dbDataStore';
import { loadCreativeAnalysisRows, creativeInsight, normalizeCreativeMedia, type CreativeAnalysisRow } from '../analytics/creativeAnalysis';
import { calculateCreativeFatigue } from '../analytics/creativeFatigueAnalysis';
import { analyzeCreativePatterns, type CreativePattern } from '../analytics/creativePatternAnalysis';
import { saveCreativeBrief } from '../utils/creativeBriefStore';
import { useLiveCreatives } from '../hooks/useLiveCreatives';
import { MediaLogo } from '../components/MediaLogo';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { scopeCreativeAdvertisers } from '../analytics/creativeAdvertiserScope';
import { StoreAttributionPanel } from '../components/StoreAttributionPanel';
import { useStoreAttribution, type StoreAttributionRow } from '../hooks/useStoreAttribution';
import { splitCreativeId, storeKey } from '../utils/storeLinks';

const MEDIA_COLORS:Record<string,string>={'메타':'#4776ff','네이버':'#03c75a','구글 검색':'#6b7280','유튜브':'#ef4444','당근':'#ff6f0f','카카오':'#f5c400','틱톡':'#111827'};
const confidenceTone:Record<string,string>={'높음':'good','보통':'neutral','참고':'warning','판단 보류':'muted'};
const money=(n:number)=>n?`₩${Math.round(n).toLocaleString()}`:'-';
const pct=(n:number,digits=1)=>Number.isFinite(n)?`${n.toFixed(digits)}%`:'-';
function statusTone(row:CreativeAnalysisRow){return row.analysisStatus==='매우 우수'||row.analysisStatus==='우수'?'good':row.analysisStatus==='정상'?'neutral':row.analysisStatus==='주의'?'warning':row.analysisStatus==='개선 필요'?'bad':'muted';}
function fatigueTone(row:CreativeAnalysisRow){const score=row.fatigueScore;return score===undefined?'muted':score>=80?'bad':score>=60?'warning':score>=35?'neutral':'good';}
function previewStyle(row:CreativeAnalysisRow){
  const value=row.creative.thumb;
  if(/^https?:|^data:|^\//.test(value)) return {backgroundImage:`url(${value})`,backgroundSize:'cover',backgroundPosition:'center'} as CSSProperties;
  const hue=(row.creative.id.split('').reduce((a,c)=>a+c.charCodeAt(0),0)*17)%360;
  return {background:`linear-gradient(145deg,hsl(${hue} 52% 28%),hsl(${(hue+48)%360} 68% 72%))`} as CSSProperties;
}
function CreativePreview({row,large=false}:{row:CreativeAnalysisRow;large?:boolean}){return <div className={`creative-analysis-preview ${large?'large':''}`} style={previewStyle(row)}>{!/^https?:|^data:|^\//.test(row.creative.thumb)&&<span>{row.creative.thumb}</span>}<em>{row.creative.type}</em></div>}
function MiniKpi({label,value,sub,icon}:{label:string;value:string;sub?:string;icon:ReactNode}){return <article className="creative-analysis-kpi"><div>{icon}<span>{label}</span></div><strong>{value}</strong>{sub&&<small>{sub}</small>}</article>}
function Sparkline({values}:{values:number[]}){
  if(!values.length)return <div className="creative-spark-empty">데이터 없음</div>;
  const max=Math.max(...values,1),min=Math.min(...values,0),span=Math.max(1,max-min),points=values.map((v,i)=>`${i/(Math.max(1,values.length-1))*100},${90-(v-min)/span*75}`).join(' ');
  return <svg className="creative-spark" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={points}/></svg>;
}
function PatternTable({title,rows}:{title:string;rows:CreativePattern[]}){return <section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>{title}</h3><p>표본 수와 실제 연결 지표를 함께 봅니다.</p></div></div>{rows.length?<div className="creative-pattern-list">{rows.slice(0,8).map(row=><div key={row.key}><div><b>{row.label}</b><small>{row.kind} · {row.count}개 소재</small></div><span>CTR <b>{row.avgCtr?pct(row.avgCtr,2):'-'}</b></span><span>CPA <b>{row.avgCpa?money(row.avgCpa):'-'}</b></span><span>유효DB율 <b>{row.avgValidDbRate?pct(row.avgValidDbRate):'-'}</b></span><em className={confidenceTone[row.confidence]}>{row.confidence}</em></div>)}</div>:<p className="creative-analysis-empty">비교 가능한 패턴 표본이 아직 부족합니다.</p>}</section>}

export function CreativeAnalysisPage(){
  const navigate=useNavigate(); const [params,setParams]=useSearchParams();
  const {range}=useMetricsQuery();
  const [query,setQuery]=useState(''); const [sort,setSort]=useState<'score'|'spend'|'ctr'|'cpa'|'db'|'fatigue'>('score'); const [dir,setDir]=useState<'desc'|'asc'>('desc');
  const [aiStatus,setAiStatus]=useState<'idle'|'loading'|'error'>('idle');
  const [aiResult,setAiResult]=useState<string>('');
  const [aiError,setAiError]=useState('');

  const rawDb=loadDbRows();
  const scopedDb=rawDb.filter(row=>(!range.from||row.date>=range.from)&&(!range.to||row.date<=range.to));
  const liveCreatives=useLiveCreatives();
  const allRows=useMemo(()=>loadCreativeAnalysisRows(scopedDb,liveCreatives),[JSON.stringify(scopedDb),liveCreatives]);
  const pageAdvertiser=params.get('advertiser')||''; const media=params.get('media')||''; const campaign=params.get('campaign')||''; const type=params.get('type')||''; const selectedId=params.get('creative')||'';
  const {isAdmin}=useAuth();
  const {filterValue}=useAdvertiserFilter();
  // 상단 광고주 필터 범위 안에서만 보여 줍니다. 범위 안 광고주가 1곳이면(상단 선택, 광고주 로그인) 고정합니다.
  const scope=scopeCreativeAdvertisers(allRows.map(r=>r.creative.brand),filterValue,pageAdvertiser,isAdmin);
  const {advertisers,advertiser,locked:lockedAdvertiser}=scope;
  const scopedRows=allRows.filter(r=>scope.inScope(r.creative.brand));
  const medias=[...new Set(scopedRows.filter(r=>!advertiser||r.creative.brand===advertiser).map(r=>normalizeCreativeMedia(r.creative.platform)))].sort((a,b)=>a.localeCompare(b,'ko'));
  const campaigns=[...new Set(scopedRows.filter(r=>(!advertiser||r.creative.brand===advertiser)&&(!media||r.creative.platform===media)).map(r=>r.campaignName).filter(v=>v&&v!=='-'))].sort((a,b)=>a.localeCompare(b,'ko'));
  const types=[...new Set(scopedRows.map(r=>r.creative.type))];
  const rows=scopedRows.filter(row=>(!advertiser||row.creative.brand===advertiser)&&(!media||normalizeCreativeMedia(row.creative.platform)===media)&&(!campaign||row.campaignName===campaign)&&(!type||row.creative.type===type));
  const selected=selectedId?scopedRows.find(row=>row.creative.id===selectedId):undefined;
  // 자사몰(GA4) 소재별 주문·매출: utm_content에 넣은 매체 소재 ID로 맞춥니다.
  const store=useStoreAttribution();
  const storeMap=useMemo(()=>{const m=new Map<string,StoreAttributionRow>();for(const r of store.data?.rows||[])m.set(storeKey(r.advertiserName,r.adId),r);return m;},[store.data]);
  const storeLinkedNames=useMemo(()=>new Set((store.data?.advertisers||[]).filter(a=>a.ga4).map(a=>a.name)),[store.data]);
  const storeFor=(row:CreativeAnalysisRow)=>storeMap.get(storeKey(row.creative.brand,splitCreativeId(row.creative.id).adId));
  const storeLinked=(row:CreativeAnalysisRow)=>storeLinkedNames.has(row.creative.brand);
  const showStore=rows.some(storeLinked);
  const storeCreatives=advertiser?scopedRows.filter(r=>r.creative.brand===advertiser).map(r=>({id:r.creative.id,name:r.creative.name,campaignId:r.creative.campaignId,campaignName:r.campaignName,media:splitCreativeId(r.creative.id).channel})).filter(c=>c.media):[];
  const patterns=analyzeCreativePatterns(rows);
  const usable=rows.filter(r=>r.hasPerformance||r.hasDb);
  const totalSpend=usable.reduce((a,r)=>a+r.spend,0),totalImpressions=usable.reduce((a,r)=>a+r.impressions,0),totalClicks=usable.reduce((a,r)=>a+r.clicks,0),totalDb=usable.reduce((a,r)=>a+r.db,0),totalValid=usable.reduce((a,r)=>a+r.validDb,0);
  const avgCpa=totalDb?totalSpend/totalDb:0,avgCtr=totalImpressions?totalClicks/totalImpressions*100:0;
  const scored=[...rows].filter(r=>r.score!==undefined).sort((a,b)=>(b.score||0)-(a.score||0)); const best=scored.slice(0,3),worst=[...scored].reverse().slice(0,3);
  const table=[...rows].filter(r=>(r.creative.name+r.creative.brand+r.creative.platform+r.campaignName+r.hookTypes.join(' ')+r.cta).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>{
    const v=(r:CreativeAnalysisRow)=>sort==='score'?(r.score??-1):sort==='spend'?r.spend:sort==='ctr'?r.ctr:sort==='cpa'?(r.cpa||Number.MAX_SAFE_INTEGER):sort==='db'?r.db:(r.fatigueScore??-1);
    const diff=v(a)-v(b); return dir==='desc'?-diff:diff;
  });
  const expanded=scored.filter(r=>(r.kpiAchievement??r.score??0)>=110 || ((r.score??0)>=82&&(r.fatigueScore??0)<55)).slice(0,4);
  const replace=scored.filter(r=>(r.score??100)<55 || (r.fatigueScore??0)>=70).sort((a,b)=>(a.score??100)-(b.score??100)).slice(0,4);
  const rising=scored.filter(r=>r.performance?.trend?.length&&r.performance.trend[r.performance.trend.length-1]>r.performance.trend[0]*1.15).slice(0,4);
  const falling=scored.filter(r=>r.performance?.trend?.length&&r.performance.trend[r.performance.trend.length-1]<r.performance.trend[0]*0.75).slice(0,4);

  const handleAiAnalysis = useCallback(async()=>{
    if(aiStatus==='loading')return;
    const sample=scored.slice(0,20);
    if(!sample.length){setAiError('분석할 소재 데이터가 없습니다.');setAiStatus('error');return;}
    setAiStatus('loading');setAiError('');setAiResult('');
    const lines=[
      `광고주: ${advertiser||(filterValue.trim()?`${filterValue.trim()} 검색 결과`:'전체')}`,
      `분석 기간: 현재 선택 기간`,
      `총 소재 수: ${rows.length}개 / 유효 성과: ${usable.length}개`,
      `총 광고비: ₩${Math.round(totalSpend).toLocaleString()} / 평균 CTR: ${avgCtr.toFixed(2)}% / 평균 CPA: ${avgCpa?'₩'+Math.round(avgCpa).toLocaleString():'-'}`,
      '',
      '아래는 소재별 성과 데이터입니다. 각 소재의 강약점, 교체/확대 우선순위, 크리에이티브 개선 방향을 구체적인 소재명을 인용해 분석해주세요.',
      '',
      ...sample.map(r=>`- [${r.analysisStatus}] "${r.creative.name}" (${normalizeCreativeMedia(r.creative.platform)}) | 광고비:₩${Math.round(r.spend).toLocaleString()} CTR:${r.ctr.toFixed(2)}% CPA:${r.cpa?'₩'+Math.round(r.cpa).toLocaleString():'-'} 점수:${r.score??'-'} 피로도:${r.fatigueScore??'-'} 추이:${r.performance?.trend?.length?`${r.performance.trend[0].toFixed(1)}→${r.performance.trend[r.performance.trend.length-1].toFixed(1)}%`:'데이터없음'}`),
    ];
    try{
      const data=await apiFetch<Record<string,unknown>>('/ai/recommendations',{method:'POST',body:JSON.stringify({prompt:lines.join('\n')})});
      // 구조화된 JSON 응답을 읽기 좋은 텍스트로 변환합니다.
      let text='';
      if(typeof data.executiveSummary==='string'){
        text+=`📋 요약\n${data.executiveSummary}\n\n`;
      }
      if(Array.isArray(data.findings)&&data.findings.length){
        text+=`🔍 주요 발견\n`;
        for(const f of data.findings as Record<string,unknown>[]){
          text+=`\n▸ ${f.title||''} ${f.confidence?`[신뢰도 ${f.confidence}]`:''}\n${f.description||''}\n`;
          if(Array.isArray(f.evidenceIds)&&f.evidenceIds.length) text+=`  근거: ${(f.evidenceIds as string[]).join(', ')}\n`;
        }
        text+='\n';
      }
      if(Array.isArray(data.priorityActions)&&data.priorityActions.length){
        text+=`✅ 권장 액션\n`;
        (data.priorityActions as Record<string,unknown>[]).forEach((a,i)=>{text+=`${i+1}. ${a.action||''}\n   ${a.reason||''}\n`;});
        text+='\n';
      }
      if(Array.isArray(data.cautions)&&data.cautions.length){
        text+=`⚠️ 주의사항\n${(data.cautions as string[]).map(c=>`• ${c}`).join('\n')}\n`;
      }
      if(!text) text=typeof data==='string'?data:JSON.stringify(data,null,2);
      setAiResult(text.trim());
      setAiStatus('idle');
    }catch(e){setAiError(e instanceof Error?e.message:'AI 분석에 실패했습니다.');setAiStatus('error');}
  },[scored,rows,usable,advertiser,filterValue,totalSpend,avgCtr,avgCpa,aiStatus]);
  const updateParam=(key:string,value:string)=>{const next=new URLSearchParams(params);if(value)next.set(key,value);else next.delete(key);if(key==='advertiser'){next.delete('media');next.delete('campaign');next.delete('creative')}if(key==='media'){next.delete('campaign');next.delete('creative')}if(key==='campaign')next.delete('creative');setParams(next,{replace:true});};
  const createBrief=(row:CreativeAnalysisRow)=>{
    const fatigue=calculateCreativeFatigue(row); const weak:string[]=[];
    if(fatigue.level==='높음'||fatigue.level==='매우 높음')weak.push('소재 피로 신호 완화');
    if(row.hasDb&&row.peerValidRate&&row.validDbRate<row.peerValidRate)weak.push('유효 DB 품질 개선');
    if(row.peerCtr&&row.ctr<row.peerCtr)weak.push('첫 화면/후킹 클릭 반응 개선');
    saveCreativeBrief({sourceCreativeId:row.creative.id,advertiserName:row.creative.brand,campaignId:row.creative.campaignId,campaignName:row.campaignName,creativeType:row.creative.type,winningElements:[...row.hookTypes.filter(x=>x!=='미분류'),...(row.cta!=='미분류'?[`CTA: ${row.cta}`]:[]),...row.creative.tags.slice(0,3)],weakElements:weak,recommendedHook:row.hookTypes.find(x=>x!=='미분류'),recommendedCta:row.cta!=='미분류'?row.cta:undefined,recommendedLength:row.creative.type==='영상'?'기존 우수 패턴 길이 유지 후 짧은 변형 테스트':undefined,objectiveMetric:row.kpiLabel,createdAt:new Date().toISOString()});
    const hook=row.hookTypes.find(x=>x!=='미분류'); const cta=row.cta!=='미분류'?row.cta:undefined;
    const qs=new URLSearchParams();
    qs.set('patternAdvertiser',row.creative.brand);
    qs.set('patternTitle',`${row.creative.brand} · ${row.campaignName||'우수 패턴'} 파생 광고`);
    if(hook)qs.set('patternHook',hook);
    if(cta)qs.set('patternBenefit',`추천 CTA: ${cta}`);
    window.open(`${contentStudioPath('production/ad')}?${qs.toString()}`, '_blank');
  };

  if(selected){
    const fatigue=calculateCreativeFatigue(selected); const dbMatch=selected.hasDb; const peerCpaDiff=selected.peerCpa&&selected.cpa?((selected.peerCpa-selected.cpa)/selected.peerCpa*100):undefined;
    return <div className="creative-analysis-page"><button className="creative-back" onClick={()=>updateParam('creative','')}><ArrowLeft size={16}/> 전체 소재 분석</button><PageHeader title={`소재 분석 · ${selected.creative.name}`} description={`${selected.creative.brand} · ${normalizeCreativeMedia(selected.creative.platform)} · ${selected.campaignName}`}/>
      <section className="card creative-detail-hero"><CreativePreview row={selected} large/><div className="creative-detail-meta"><span className="creative-media-badge" style={{borderColor:MEDIA_COLORS[normalizeCreativeMedia(selected.creative.platform)]||'#64748b',color:MEDIA_COLORS[normalizeCreativeMedia(selected.creative.platform)]||'#475569',alignItems:'center',gap:5}}><MediaLogo name={normalizeCreativeMedia(selected.creative.platform)} size={14}/>{normalizeCreativeMedia(selected.creative.platform)}</span><h2>{selected.creative.name}</h2><p>{selected.creative.copy}</p><div className="creative-tag-row">{selected.hookTypes.map(t=><span key={t}>{t}</span>)}<span>{selected.cta}</span>{selected.creative.tags.slice(0,4).map(t=><span key={t}>{t}</span>)}</div><div className="creative-detail-actions"><Link className="btn secondary" to={`/creatives/library/${selected.creative.id}`}>소재 관리에서 확인</Link><Link className="btn secondary" to={`/assets/creatives?asset=${encodeURIComponent(selected.creative.assetId||`creative-${selected.creative.id}`)}`}>원본 자산 보기</Link><button className="btn primary" onClick={()=>createBrief(selected)}><Wand2 size={15}/> 이 소재 기반 새 광고 만들기</button></div></div></section>
      <section className="creative-analysis-kpi-grid"><MiniKpi icon={<WalletCards/>} label="광고비" value={money(selected.spend)} sub={selected.hasPerformance?'소재 성과 연결':'성과 데이터 미연결'}/><MiniKpi icon={<MousePointerClick/>} label="CTR" value={selected.impressions?pct(selected.ctr,2):'-'} sub={selected.peerCtr?`동일 조건 평균 ${pct(selected.peerCtr,2)}`:'비교 표본 없음'}/><MiniKpi icon={<Database/>} label="실제 DB" value={dbMatch?selected.db.toLocaleString():'-'} sub={dbMatch?`유효 DB ${selected.validDb.toLocaleString()}`:'creativeId/소재명 연결 필요'}/><MiniKpi icon={<UsersRound/>} label="유효 DB율" value={dbMatch?pct(selected.validDbRate):'-'} sub={selected.peerValidRate?`동일 조건 평균 ${pct(selected.peerValidRate)}`:'-'}/><MiniKpi icon={<CircleDollarSign/>} label="DB 비용" value={selected.cpa?money(selected.cpa):'-'} sub={peerCpaDiff===undefined?'-':`동일 조건 대비 ${peerCpaDiff>=0?'우수 ':'높음 '}${Math.abs(peerCpaDiff).toFixed(1)}%`}/><MiniKpi icon={<Target/>} label="성과점수" value={selected.score===undefined?'-':`${selected.score}점`} sub={selected.analysisStatus}/><MiniKpi icon={<Gauge/>} label="피로도" value={fatigue.score===undefined?'-':`${fatigue.score}점`} sub={`${fatigue.level} · ${fatigue.lifecycle}`}/><MiniKpi icon={<Sparkles/>} label="대표 KPI" value={selected.kpiAchievement===undefined?'미설정':`${selected.kpiAchievement.toFixed(0)}%`} sub={selected.kpiLabel}/></section>
      {storeLinked(selected)&&(()=>{const st=storeFor(selected);const stRoas=st&&st.revenue&&selected.spend?st.revenue/selected.spend*100:0;return <section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>자사몰 기준 (GA4)</h3><p>{store.data?.note||'GA4 기준'}. 매체 숫자를 대신하지 않고 나란히 봐요.</p></div></div><div className="creative-peer-grid"><div><span>자사몰 방문</span><b>{st?Math.round(st.sessions).toLocaleString():'0'}</b></div><div><span>자사몰 주문</span><b>{st?st.purchases.toLocaleString():'0'}</b></div><div><span>자사몰 매출</span><b>{st&&st.revenue?money(st.revenue):'-'}</b></div><div><span>자사몰 ROAS</span><b>{stRoas?pct(stRoas,0):'-'}</b></div><div><span>매체 보고 구매</span><b>{selected.purchases?selected.purchases.toLocaleString():'-'}</b></div><div><span>매체 보고 매출</span><b>{selected.revenue?money(selected.revenue):'-'}</b></div><div><span>매체 ROAS</span><b>{selected.spend&&selected.revenue?pct(selected.roas,0):'-'}</b></div><div><span>매체 클릭</span><b>{selected.clicks?selected.clicks.toLocaleString():'-'}</b></div></div>{!st&&<p className="creative-analysis-empty">이 기간에 이 소재 ID로 들어온 자사몰 방문이 없어요. 광고 링크의 utm_content에 소재 ID가 들어가는지 확인해 주세요.</p>}</section>;})()}
      <div className="creative-analysis-two"><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>성과 추이</h3><p>기존 소재 보고서에 연결된 구간 추이입니다.</p></div></div>{selected.performance?.trend?.length?<><Sparkline values={selected.performance.trend}/><div className="creative-trend-labels"><span>초기 {selected.performance.trend[0]}</span><span>최근 {selected.performance.trend[selected.performance.trend.length-1]}</span></div></>:<p className="creative-analysis-empty">기간별 소재 성과 데이터가 없습니다.</p>}</section><section className="card creative-analysis-panel"><h3>전환 퍼널</h3>{selected.hasPerformance||selected.hasDb?<div className="creative-funnel"><div><span>노출</span><b>{selected.impressions?selected.impressions.toLocaleString():'-'}</b></div><i>↓ {selected.impressions?pct(selected.ctr,2):'-'}</i><div><span>클릭</span><b>{selected.clicks?selected.clicks.toLocaleString():'-'}</b></div><i>↓ {selected.clicks&&selected.db?pct(selected.cvr,2):'-'}</i><div><span>실제 DB</span><b>{selected.hasDb?selected.db.toLocaleString():'-'}</b></div><i>↓ {selected.db?pct(selected.validDbRate):'-'}</i><div><span>유효 DB</span><b>{selected.hasDb?selected.validDb.toLocaleString():'-'}</b></div><i>↓ {selected.validDb?pct(selected.contractRate):'-'}</i><div><span>계약</span><b>{selected.hasDb?selected.contracts.toLocaleString():'-'}</b></div></div>:<p className="creative-analysis-empty">전환 퍼널을 계산할 데이터가 없습니다.</p>}</section></div>
      <div className="creative-analysis-two"><section className="card creative-analysis-panel"><h3>성과 변화 원인</h3><div className="creative-driver-card"><b>{creativeInsight(selected)}</b><p>소재 분석은 연결된 CTR·CPC·실제 DB·유효 DB·피로도 지표의 관계를 규칙 기반으로 해석합니다. 직접적인 인과관계로 단정하지 않습니다.</p><ul>{selected.peerCtr&&<li>CTR: 현재 {pct(selected.ctr,2)} / 동일 조건 평균 {pct(selected.peerCtr,2)}</li>}{selected.peerValidRate&&<li>유효 DB율: 현재 {pct(selected.validDbRate)} / 평균 {pct(selected.peerValidRate)}</li>}{selected.peerCpa&&<li>DB 비용: 현재 {money(selected.cpa)} / 평균 {money(selected.peerCpa)}</li>}</ul></div></section><section className="card creative-analysis-panel"><h3>피로도 근거</h3><div className={`creative-fatigue-score ${fatigueTone(selected)}`}><strong>{fatigue.score===undefined?'-':fatigue.score}</strong><span>{fatigue.level}</span></div><ul className="creative-reason-list">{fatigue.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></section></div>
      <div className="creative-analysis-two"><section className="card creative-analysis-panel"><h3>후킹 CTA 소재 태그</h3><div className="creative-attribute-grid"><div><span>후킹</span><b>{selected.hookTypes.join(' · ')}</b></div><div><span>CTA</span><b>{selected.cta}</b></div><div><span>소재 유형</span><b>{selected.creative.type}</b></div><div><span>광고 목표</span><b>{selected.creative.objective}</b></div></div><p className="creative-correlation-note">태그별 성과는 같은 광고주·매체·목적의 유사 소재를 우선 비교합니다. 관찰된 차이를 인과관계로 표현하지 않습니다.</p></section><section className="card creative-analysis-panel"><h3>동일 조건 평균 비교</h3><div className="creative-peer-grid"><div><span>비교 표본</span><b>{selected.peerCount}개</b></div><div><span>CTR</span><b>{selected.peerCtr?pct(selected.peerCtr,2):'-'}</b></div><div><span>DB 비용</span><b>{selected.peerCpa?money(selected.peerCpa):'-'}</b></div><div><span>유효 DB율</span><b>{selected.peerValidRate?pct(selected.peerValidRate):'-'}</b></div></div></section></div>
      <section className="card creative-analysis-panel creative-brief-panel"><div><Sparkles size={22}/><h3>다음 소재 제작 제안</h3><p>{selected.score!==undefined&&selected.score>=80?'현재 우수한 요소를 유지하면서 후킹·CTA·길이 중 한 요소씩 변형해 테스트하세요.':'성과가 낮은 요소를 그대로 복제하기보다 후킹 또는 전환 단계 가설을 하나씩 분리해 새 버전을 테스트하세요.'}</p><div className="creative-tag-row">{selected.hookTypes.filter(x=>x!=='미분류').map(t=><span key={t}>{t}</span>)}{selected.cta!=='미분류'&&<span>CTA {selected.cta}</span>}<span>{selected.creative.type}</span></div></div><button className="btn primary" onClick={()=>createBrief(selected)}><Wand2 size={16}/> 이 분석으로 광고 제작</button><Link className="btn secondary" to={`/content/templates?sourceCreative=${encodeURIComponent(selected.creative.id)}`}><FileText size={16}/> 템플릿으로 저장</Link></section>
      {selected.dataNotes.length>0&&<div className="creative-data-note"><AlertTriangle size={16}/><span>{selected.dataNotes.join(' · ')}</span></div>}
    </div>;
  }

  return <div className="creative-analysis-page"><PageHeader title="소재 분석" description="이미지·영상·카피의 광고 성과, 실제 DB 품질, 피로도와 성공 패턴을 분석하고 콘텐츠 제작으로 연결합니다." action={<button className="btn primary" onClick={handleAiAnalysis} disabled={aiStatus==='loading'||!usable.length}><Sparkles size={14}/>{aiStatus==='loading'?'AI 분석 중...':'AI 심층 분석'}</button>}/>
    {(aiResult||aiError)&&<section className="card" style={{marginBottom:12,position:'relative'}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}><b style={{display:'flex',alignItems:'center',gap:6}}><Sparkles size={14}/>소재 AI 심층 분석 결과</b><button className="icon-btn" onClick={()=>{setAiResult('');setAiError('');setAiStatus('idle');}} title="닫기">×</button></div>{aiError?<p style={{color:'#dc2626',fontSize:13}}>{aiError}</p>:<div className="ai-analysis-body" style={{fontSize:13.5,lineHeight:1.7,whiteSpace:'pre-wrap'}}>{aiResult}</div>}</section>}
    <MetricsDateBar/><section className="card creative-analysis-filters"><label>광고주{lockedAdvertiser
        ? <span style={{display:'inline-flex',alignItems:'center',height:32,padding:'0 12px',background:'#eff6ff',color:'#1d4ed8',border:'1px solid #bfdbfe',borderRadius:6,fontSize:13,fontWeight:700,whiteSpace:'nowrap',marginLeft:6}}>{lockedAdvertiser}</span>
        : <select value={advertiser} onChange={e=>updateParam('advertiser',e.target.value)}><option value="">전체</option>{advertisers.map(v=><option key={v}>{v}</option>)}</select>}</label><label>매체<select value={media} onChange={e=>updateParam('media',e.target.value)}><option value="">전체</option>{medias.map(v=><option key={v}>{v}</option>)}</select></label><label>캠페인<select value={campaign} onChange={e=>updateParam('campaign',e.target.value)}><option value="">전체</option>{campaigns.map(v=><option key={v}>{v}</option>)}</select></label><label>소재 유형<select value={type} onChange={e=>updateParam('type',e.target.value)}><option value="">전체</option>{types.map(v=><option key={v}>{v}</option>)}</select></label><button className="btn secondary" onClick={()=>{setParams({}, {replace:true});setQuery('')}}><RefreshCw size={14}/> 필터 초기화</button></section>
    <section className="creative-analysis-kpi-grid"><MiniKpi icon={<ImageIcon/>} label="분석 소재" value={`${rows.length}개`} sub={`성과 연결 ${usable.length}개`}/><MiniKpi icon={<WalletCards/>} label="광고비" value={money(totalSpend)} sub="연결 소재 합계"/><MiniKpi icon={<MousePointerClick/>} label="클릭" value={totalClicks?totalClicks.toLocaleString():'-'} sub={totalImpressions?`평균 CTR ${pct(avgCtr,2)}`:'광고 성과 미연결'}/><MiniKpi icon={<Database/>} label="실제 DB" value={totalDb?totalDb.toLocaleString():'-'} sub={totalValid?`유효 DB ${totalValid.toLocaleString()}`:'Google Sheets 소재ID 연결 시 집계'}/><MiniKpi icon={<CircleDollarSign/>} label="평균 DB 비용" value={avgCpa?money(avgCpa):'-'} sub="실제 DB 연결 기준"/><MiniKpi icon={<Target/>} label="성과 우수" value={`${scored.filter(r=>(r.score??0)>=80).length}개`} sub="성과점수 80+"/><MiniKpi icon={<Gauge/>} label="피로 주의" value={`${rows.filter(r=>(r.fatigueScore??0)>=60).length}개`} sub="피로도 60+"/><MiniKpi icon={<Sparkles/>} label="패턴 표본" value={`${patterns.patterns.length}개`} sub={`우수 패턴 ${patterns.winning.length}개`}/></section>
    <StoreAttributionPanel advertiserName={advertiser} creatives={storeCreatives} data={store.data} error={store.error} loading={store.loading} onReload={store.reload}/>

    <div className="creative-analysis-two creative-featured-grid"><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>성과 우수 소재</h3><p>성과점수와 KPI/DB 품질을 종합해 봅니다.</p></div></div><div className="creative-featured-cards">{best.length?best.map(row=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><CreativePreview row={row}/><div><b>{row.creative.name}</b><small>{row.creative.brand} · {normalizeCreativeMedia(row.creative.platform)}</small><span><em className="good">{row.score}점</em>{row.db>0&&<>DB {row.db.toLocaleString()}</>}{row.cpa>0&&<>CPA {money(row.cpa)}</>}</span></div><ChevronRight size={16}/></button>):<p className="creative-analysis-empty">평가 가능한 소재 성과가 없습니다.</p>}</div></section><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>개선 필요 소재</h3><p>저성과 또는 피로 신호가 큰 소재를 우선 표시합니다.</p></div></div><div className="creative-featured-cards">{worst.length?worst.map(row=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><CreativePreview row={row}/><div><b>{row.creative.name}</b><small>{row.creative.brand} · {normalizeCreativeMedia(row.creative.platform)}</small><span><em className={statusTone(row)}>{row.score}점</em><>피로 {row.fatigueScore??'-'}</></span></div><ChevronRight size={16}/></button>):<p className="creative-analysis-empty">평가 가능한 소재 성과가 없습니다.</p>}</div></section></div>

    <div className="creative-analysis-two"><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>광고비 vs 소재 성과</h3><p>고비용·저성과 소재와 저비용·고성과 후보를 분리합니다.</p></div></div><div className="creative-matrix"><span className="matrix-y">성과점수 ↑</span><span className="matrix-x">광고비 →</span><i className="matrix-v"/><i className="matrix-h"/>{scored.slice(0,18).map(row=>{const maxSpend=Math.max(...scored.map(r=>r.spend),1),x=10+row.spend/maxSpend*80,y=88-(row.score??0)*0.72;return <button key={row.creative.id} style={{left:`${x}%`,top:`${y}%`,background:MEDIA_COLORS[normalizeCreativeMedia(row.creative.platform)]||'#64748b'}} title={`${row.creative.name} · ${row.score}점`} onClick={()=>updateParam('creative',row.creative.id)}/>})}<b className="quad q1">확대 후보</b><b className="quad q2">핵심 소재</b><b className="quad q3">관찰</b><b className="quad q4">교체 우선</b></div></section><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>소재 효율 순위</h3><p>동일 광고주·매체·목적 내 상대평가를 우선합니다.</p></div></div><div className="creative-ranking">{scored.slice(0,8).map((row,index)=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><span>{index+1}</span><CreativePreview row={row}/><div><b>{row.creative.name}</b><small>{row.creative.brand} · {row.creative.type}</small></div><strong>{row.score}점</strong></button>)}</div></section></div>

    <div className="creative-analysis-two"><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>소재별 성과 추이</h3><p>현재 연결된 기존 소재 보고서 추이를 TOP 소재 기준으로 봅니다.</p></div></div><div className="creative-trend-stack">{scored.filter(r=>r.performance?.trend?.length).slice(0,5).map(row=><div key={row.creative.id}><div><b>{row.creative.name}</b><small>{normalizeCreativeMedia(row.creative.platform)} · {row.lifecycle}</small></div><Sparkline values={row.performance!.trend}/><strong>{row.score}점</strong></div>)}{!scored.some(r=>r.performance?.trend?.length)&&<p className="creative-analysis-empty">기간별 소재 성과 데이터가 없습니다.</p>}</div></section><section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>소재 피로도</h3><p>초기 대비 최근 추이·집행기간·빈도와 소재 관리 상태를 봅니다.</p></div></div><div className="creative-fatigue-list">{[...rows].sort((a,b)=>(b.fatigueScore??-1)-(a.fatigueScore??-1)).slice(0,8).map(row=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><div><b>{row.creative.name}</b><small>{row.lifecycle}</small></div><i><span className={fatigueTone(row)} style={{width:`${row.fatigueScore??0}%`}}/></i><strong>{row.fatigueScore??'-'}</strong></button>)}</div></section></div>

    <div className="creative-analysis-two"><PatternTable title="후킹 CTA 성과" rows={patterns.patterns.filter(p=>p.kind==='후킹'||p.kind==='CTA')}/><PatternTable title="소재 유형 태그 성과" rows={patterns.patterns.filter(p=>p.kind==='소재 유형'||p.kind==='태그')}/></div>

    <section className="card creative-analysis-panel"><div className="creative-panel-head"><div><h3>소재 상세 성과</h3><p>검색·정렬을 이용해 비용·CTR·DB·피로도 기준으로 좁혀볼 수 있습니다.</p></div><div className="creative-table-tools"><div><Search size={14}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="소재명·광고주·태그 검색"/></div><select value={sort} onChange={e=>setSort(e.target.value as typeof sort)}><option value="score">성과점수</option><option value="spend">광고비</option><option value="ctr">CTR</option><option value="cpa">DB 비용</option><option value="db">DB 전환</option><option value="fatigue">피로도</option></select><button onClick={()=>setDir(dir==='desc'?'asc':'desc')}>{dir==='desc'?'내림차순':'오름차순'}</button></div></div><div className="table-scroll fixed-scroll-box"><table className="creative-analysis-table"><thead><tr>
      <th>소재</th><th>광고주</th><th>매체</th><th>캠페인</th><th>유형</th>
      <th className="sortable-th" onClick={()=>setSort('spend')}>광고비{sort==='spend'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th className="sortable-th" onClick={()=>setSort('ctr')}>CTR{sort==='ctr'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th>전환</th>
      <th className="sortable-th" onClick={()=>setSort('db')}>DB 전환{sort==='db'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th>유효DB율</th>
      <th className="sortable-th" onClick={()=>setSort('cpa')}>DB 비용{sort==='cpa'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th>구매 전환</th><th>구매 전환값</th><th>장바구니 담기</th><th>회원가입</th><th>ROAS</th>{showStore&&<><th title="GA4 기준, 링크로 들어온 방문의 구매">자사몰 주문</th><th>자사몰 매출</th><th>자사몰 ROAS</th></>}
      <th>KPI</th>
      <th className="sortable-th" onClick={()=>setSort('fatigue')}>피로도{sort==='fatigue'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th className="sortable-th" onClick={()=>setSort('score')}>점수{sort==='score'?(dir==='asc'?' ▲':' ▼'):''}</th>
      <th></th>
    </tr></thead><tbody>{table.map(row=>{const hasReal=row.hasPerformance||row.hasDb;const totalConv=row.db+row.purchases+row.unconfirmed;const st=storeFor(row);const stOn=storeLinked(row);return <tr key={row.creative.id}><td><div className="creative-table-name"><CreativePreview row={row}/><div><b>{row.creative.name}</b><small>{row.hookTypes.join(' · ')} · {row.cta}</small></div></div></td><td>{row.creative.brand}</td><td><span style={{display:'inline-flex',alignItems:'center',gap:6,whiteSpace:'nowrap'}}><MediaLogo name={normalizeCreativeMedia(row.creative.platform)} size={16} fallbackColor={MEDIA_COLORS[normalizeCreativeMedia(row.creative.platform)]||'#64748b'}/>{normalizeCreativeMedia(row.creative.platform)}</span></td><td>{row.campaignName}</td><td>{row.creative.type}</td><td className="metric-emphasis">{money(row.spend)}</td><td>{row.impressions?pct(row.ctr,2):'-'}</td><td><b>{hasReal?totalConv.toLocaleString():'-'}</b></td><td><b>{hasReal?row.db.toLocaleString():'-'}</b></td><td>{row.hasDb?pct(row.validDbRate):'-'}</td><td>{row.cpa?money(row.cpa):'-'}</td><td>{hasReal?row.purchases.toLocaleString():'-'}</td><td>{row.revenue?money(row.revenue):'-'}</td><td>{hasReal?row.addToCart.toLocaleString():'-'}</td><td>{hasReal?row.completeRegistration.toLocaleString():'-'}</td><td>{row.spend&&row.revenue?pct(row.roas,0):'-'}</td>{showStore&&<><td>{stOn?(st?st.purchases.toLocaleString():'0'):'-'}</td><td>{stOn&&st&&st.revenue?money(st.revenue):'-'}</td><td>{stOn&&st&&st.revenue&&row.spend?pct(st.revenue/row.spend*100,0):'-'}</td></>}<td>{row.kpiAchievement===undefined?'-':`${row.kpiAchievement.toFixed(0)}%`}</td><td><span className={`creative-state ${fatigueTone(row)}`}>{row.fatigueScore??'평가 보류'}</span></td><td><span className={`creative-state ${statusTone(row)}`}>{row.score===undefined?'-':row.score}</span></td><td><button className="creative-text-link" onClick={()=>updateParam('creative',row.creative.id)}>상세 분석</button></td></tr>;})}{!table.length&&<tr><td colSpan={showStore?22:19}><p className="creative-analysis-empty">조건에 맞는 소재가 없습니다.</p></td></tr>}</tbody></table></div></section>

    <div className="creative-analysis-three"><section className="card creative-analysis-panel"><h3>확대 후보</h3><div className="creative-action-list">{expanded.length?expanded.map(row=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><TrendingUp className="good"/><div><b>{row.creative.name}</b><small>{row.score}점 · 피로 {row.fatigueScore??'-'}</small></div><ChevronRight size={15}/></button>):<p className="creative-analysis-empty">최소 표본을 충족한 확대 후보가 없습니다.</p>}</div></section><section className="card creative-analysis-panel"><h3>교체 후보</h3><div className="creative-action-list">{replace.length?replace.map(row=><button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}><TrendingDown className="bad"/><div><b>{row.creative.name}</b><small>{row.score}점 · {row.lifecycle}</small></div><ChevronRight size={15}/></button>):<p className="creative-analysis-empty">뚜렷한 교체 후보가 없습니다.</p>}</div></section><section className="card creative-analysis-panel"><h3>성과 급변</h3><div className="creative-action-list">{[...rising,...falling].slice(0,6).map(row=>{const up=rising.includes(row);return <button key={row.creative.id} onClick={()=>updateParam('creative',row.creative.id)}>{up?<ArrowUpRight className="good"/>:<ArrowDownRight className="bad"/>}<div><b>{row.creative.name}</b><small>{up?'최근 추이 상승':'최근 추이 하락'}</small></div><ChevronRight size={15}/></button>})}{!rising.length&&!falling.length&&<p className="creative-analysis-empty">비교 가능한 급변 소재가 없습니다.</p>}</div></section></div>

    <section className="card creative-analysis-panel creative-winning-pattern"><div className="creative-panel-head"><div><h3>성과 우수 패턴</h3><p>표본이 충분한 패턴만 제작 참고 신호로 사용합니다.</p></div><span>분석 표본 {usable.length}개</span></div>{patterns.winning.length?<div className="creative-winning-grid">{patterns.winning.slice(0,6).map(p=><article key={p.key}><Sparkles size={18}/><b>{p.label}</b><small>{p.kind} · {p.count}개</small><span>성과점수 평균 <strong>{p.avgScore.toFixed(0)}</strong></span><em className={confidenceTone[p.confidence]}>신뢰도 {p.confidence}</em></article>)}</div>:<div className="creative-analysis-empty">현재는 우수 패턴을 확정할 표본이 부족합니다. 소재 성과/API와 creativeId 단위 DB가 쌓이면 자동으로 활성화됩니다.</div>}</section>

    <section className="card creative-analysis-panel creative-production-panel"><div><Wand2 size={24}/><div><h3>다음 소재 제작 제안</h3><p>{patterns.winning[0]?`${patterns.winning[0].label} 패턴을 기준으로 한 요소만 바꾼 파생 소재를 제작해 원본과 비교하세요.`:'현재 우수 소재의 후킹·CTA·형식을 유지하고 한 요소씩 분리해 테스트하는 제작 흐름을 권장합니다.'}</p></div></div>{best[0]?<div className="content-header-actions"><button className="btn primary" onClick={()=>createBrief(best[0])}><CopyPlus size={16}/> 이 패턴으로 새 광고 만들기</button><Link className="btn secondary" to={`/content/templates?sourceCreative=${encodeURIComponent(best[0].creative.id)}`}><FileText size={16}/> 템플릿으로 저장</Link></div>:<a className="btn secondary" href={contentStudioPath('production/ad')} target="_blank" rel="noreferrer">광고 제작 열기 ↗</a>}</section>

    <div className="creative-data-note"><AlertTriangle size={16}/><span>Google Sheets에서 소재 단위 DB를 연결하려면 creativeId 또는 소재명 컬럼을 추가하세요. 식별값이 없으면 캠페인/매체 DB를 소재에 임의 분배하지 않습니다.</span></div>
  </div>;
}
