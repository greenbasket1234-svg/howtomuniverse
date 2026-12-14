import { useEffect, useMemo, useRef, useState } from 'react';
import { Grid3X3, List, Search, X, Play, Power } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge } from '../components/Badge';
import { MetricsDateBar } from '../components/MetricsDateBar';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAuth } from '../context/AuthContext';
import { useMetricRows } from '../hooks/useMetrics';
import { useSortableRows } from '../hooks/useSortableRows';
import { ModalPortal } from '../components/ModalPortal';
import { apiFetch } from '../hooks/useApi';
import type { CreativeMetricRow, KeywordMetricRow } from '../types/metrics';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';

const won=(n:number)=>`₩${Math.round(n||0).toLocaleString()}`;
const channelLabel=(v:string)=>v==='meta'?'Meta':v==='naver'?'네이버':v;
const roasClass=(v:number)=>v>=200?'metric-positive':v>0&&v<100?'metric-negative':'';

// 슬라이드 소재는 정지된 대표 이미지 한 장 대신, 카드 안에서 실제로 카드들이 자동으로
// 넘어가는 미리보기를 보여줍니다. IntersectionObserver로 화면에 보이는 카드만 타이머를
// 돌려서, 소재가 많아도 화면 밖 카드까지 다 애니메이션이 도는 부담을 줄입니다.
function SlideThumb({images,name}:{images:string[];name:string}){
  const [idx,setIdx]=useState(0);
  const [visible,setVisible]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=ref.current; if(!el) return;
    const io=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:0.2});
    io.observe(el);
    return ()=>io.disconnect();
  },[]);
  useEffect(()=>{
    if(!visible||images.length<2) return;
    const t=setInterval(()=>setIdx(i=>(i+1)%images.length),1800);
    return ()=>clearInterval(t);
  },[visible,images.length]);
  return <div ref={ref} className="library-thumb-square library-thumb-slide">
    {images.map((url,i)=><img key={url} src={proxiedThumbUrl(url)||url} alt={`${name} ${i+1}`} style={{opacity:i===idx?1:0}}/>)}
    <div className="library-slide-dots">{images.map((_,i)=><span key={i} className={i===idx?'active':''}/>)}</div>
  </div>;
}

// 영상 소재도 정지된 썸네일+재생 아이콘 대신, 카드 안에서 바로 재생되는 미리보기로 보여줍니다.
// 실제 원본 영상 소스가 없는 경우(매체 권한 등으로)는 정지 썸네일로 자연스럽게 폴백합니다.
function VideoThumb({videoUrl,posterUrl,name}:{videoUrl:string;posterUrl?:string|null;name:string}){
  const [visible,setVisible]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const el=ref.current; if(!el) return;
    const io=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:0.2});
    io.observe(el);
    return ()=>io.disconnect();
  },[]);
  useEffect(()=>{
    const v=videoRef.current; if(!v) return;
    if(visible) v.play().catch(()=>{}); else v.pause();
  },[visible]);
  return <div ref={ref} className="library-thumb-square library-thumb-video">
    <video ref={videoRef} src={videoUrl} poster={posterUrl||undefined} muted loop playsInline preload="metadata" aria-label={name}/>
  </div>;
}

// 카드마다 API를 부르면 화면 밖 카드까지 다 요청이 나가 느려지므로, 같은 adId는 한 번만
// 불러오도록 모듈 스코프에 캐시합니다. 탭을 옮겨 다시 들어와도 재요청하지 않습니다.
// Meta/Instagram CDN 이미지는 브라우저 직접 로드 시 CORS 차단·URL 만료로 검게 보입니다.
// 서버 프록시(/api/proxy-thumb)를 경유해 이미지를 가져옵니다.
const META_CDN_HOSTS = ['scontent','fbcdn.net','cdninstagram','instagram.com','fbsbx.com','akamaihd.net'];
function proxiedThumbUrl(url?: string | null): string | null {
  if (!url) return null;
  try { const h = new URL(url).hostname; if (META_CDN_HOSTS.some(m => h.includes(m))) return `/api/proxy-thumb?url=${encodeURIComponent(url)}`; } catch { /* pass */ }
  return url;
}

const previewCache = new Map<string, string | null>();
const thumbUrlCache = new Map<string, string | null>();

// 슬라이드·영상 소재는 원본 파일(videoUrl)이나 수집된 캐러셀 이미지가 없을 때가 많아, 모달에서
// 쓰던 "실제 미리보기"(Meta 광고 미리보기 API, 재생·슬라이드 넘김이 되는 iframe)를 카드 썸네일
// 자리에 그대로 가져와 보여줍니다. 화면에 보이는 카드만 IntersectionObserver로 걸러서 호출합니다.
function ApiPreviewThumb({adId,posterUrl,name}:{adId:string;posterUrl?:string|null;name:string}){
  const [previewUrl,setPreviewUrl]=useState<string|null|undefined>(previewCache.get(adId));
  const [iframeLoaded,setIframeLoaded]=useState(false);
  const [thumbSrc,setThumbSrc]=useState<string|null>(null);
  const [thumbOk,setThumbOk]=useState<boolean|null>(null); // null=pending, true=ok, false=fail
  const ref=useRef<HTMLDivElement>(null);
  const fetchedRef=useRef(false);

  useEffect(()=>{
    const el=ref.current; if(!el) return;
    const io=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting||fetchedRef.current) return;
      fetchedRef.current=true;
      // 1. ad_preview iframe — Meta가 권한 없이도 항상 제공 (최우선)
      if(!previewCache.has(adId)){
        apiFetch<{previewUrl:string|null}>(`/creative-preview?adId=${encodeURIComponent(adId)}`)
          .then(r=>{previewCache.set(adId,r.previewUrl);setPreviewUrl(r.previewUrl)})
          .catch(()=>{previewCache.set(adId,null);setPreviewUrl(null)});
      }
      // 2. 썸네일 이미지 — 가능하면 이미지로도 표시 (보조)
      // 광고 번호로 이미지를 찾는 건 로그인·광고주 범위를 확인하는 API로 받아옵니다.
      if(adId){
        const cached=thumbUrlCache.get(adId);
        if(cached!==undefined){ if(cached) setThumbSrc(cached); else setThumbOk(false); }
        else apiFetch<{imageUrl:string|null}>(`/creative-thumb-url?adId=${encodeURIComponent(adId)}`)
          .then(r=>{const u=r.imageUrl||null;thumbUrlCache.set(adId,u);if(u) setThumbSrc(u); else setThumbOk(false);})
          .catch(()=>{thumbUrlCache.set(adId,null);setThumbOk(false);});
      } else {
        setThumbSrc(proxiedThumbUrl(posterUrl));
      }
    },{threshold:0.1});
    io.observe(el);
    return ()=>io.disconnect();
  },[adId,posterUrl]);

  // 썸네일 이미지 로드 성공 시 iframe은 표시하지 않습니다.
  // iframe은 썸네일이 완전히 실패했을 때만 폴백으로 사용합니다.
  const showIframe = previewUrl && iframeLoaded && thumbOk === false;

  return <div ref={ref} className="library-thumb-square library-thumb-apipreview" style={{position:'relative'}}>
    {/* 썸네일 이미지 우선 표시 */}
    {thumbSrc && thumbOk !== false && <img
      src={thumbSrc} alt={name}
      style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover'}}
      onLoad={()=>setThumbOk(true)}
      onError={()=>setThumbOk(false)}
    />}
    {/* 썸네일 실패 시에만 ad_preview iframe 폴백 */}
    {thumbOk === false && previewUrl && <iframe
      title={name} src={previewUrl} loading="lazy" scrolling="no"
      style={{
        position:'absolute',inset:0,width:'100%',height:'100%',border:'none',
        opacity: showIframe ? 1 : 0,
        transition:'opacity .4s',
        pointerEvents:'none',
      }}
      onLoad={()=>setIframeLoaded(true)}
    />}
    {/* 둘 다 없으면 플레이스홀더 */}
    {thumbOk === false && !previewUrl && <span style={{color:'#475569',fontSize:11,padding:8,textAlign:'center'}}>미리보기 없음</span>}
    {thumbSrc && thumbOk === null && <span style={{color:'#94a3b8',fontSize:10,position:'absolute',bottom:4,right:6}}>...</span>}
  </div>;
}


type Kind='이미지'|'영상'|'슬라이드';
type Item = {
  key:string; kind:Kind; advertiserId:string; advertiserName?:string; channel:string; adId?:string; keywordId?:string;
  name:string; campaignName?:string; impressions:number; clicks:number; spend:number; dbCount:number; purchases?:number; unconfirmed?:number;
  revenue?:number; roas?:number; thumbnailUrl?:string|null; videoUrl?:string|null; carouselImages?:string[]|null;
  title?:string; body?:string; description?:string; cta?:string; status?:'on'|'off'|'unknown';
};

export function CreativeLibraryPage(){
  const {rows:creativeRows,meta,loading,error}=useMetricRows<CreativeMetricRow>('/metrics/creatives');
  // 키워드(검색광고)는 소재 관리에서 제외합니다 — 이미지·영상만 표시합니다.
  // const keywordRows: KeywordMetricRow[] = [];  // 사용 안 함
  const {filterValue}=useAdvertiserFilter();
  const {isAdmin}=useAuth();
  const [q,setQ]=useState('');
  const [channel,setChannel]=useState('all');
  const [kind,setKind]=useState<'전체'|Kind>('전체');
  const [advertiser,setAdvertiser]=useState('전체');
  const [view,setView]=useState<'grid'|'list'>('grid');
  const [selected,setSelected]=useState<Item|null>(null);
  const [previewUrl,setPreviewUrl]=useState<string|null>(null);
  const [previewLoading,setPreviewLoading]=useState(false);
  // 서버에 실제로 반영된 뒤 다음 자동 동기화까지 기다리지 않고, 이 화면에서 방금 바꾼
  // 상태를 즉시 보여주기 위한 오버라이드입니다(새로고침하면 실제 동기화 결과로 대체됩니다).
  const [statusOverride,setStatusOverride]=useState<Record<string,'on'|'off'>>({});
  const [togglingKey,setTogglingKey]=useState<string|null>(null);
  const toggleItemStatus=(item:Item)=>{
    const targetId=item.adId||item.keywordId; if(!targetId)return;
    const targetType='creative';
    const current=statusOverride[item.key]||item.status;
    const nextStatus=current==='on'?'off':'on';
    if(!confirm(`${item.name} 소재를 실제로 ${nextStatus==='off'?'중지':'재개'}할까요? 이 작업은 실제 광고 계정에 바로 반영됩니다.`))return;
    setTogglingKey(item.key);
    apiFetch('/campaigns',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:targetId,targetType,channel:item.channel,advertiserId:item.advertiserId,status:nextStatus})})
      .then(()=>setStatusOverride(prev=>({...prev,[item.key]:nextStatus})))
      .catch(err=>alert(err instanceof Error?err.message:'상태 변경에 실패했습니다.'))
      .finally(()=>setTogglingKey(null));
  };
  useEffect(()=>{
    setPreviewUrl(null);
    // 원본 영상 파일(source)은 매체 권한에 따라 막힐 수 있어, Meta가 직접 제공하는 재생 가능한
    // 광고 미리보기(iframe)를 그 소재를 열 때만 불러옵니다.
    if((selected?.kind==='영상'||selected?.kind==='슬라이드')&&selected.channel==='meta'&&selected.adId){
      setPreviewLoading(true);
      apiFetch<{previewUrl:string|null}>(`/creative-preview?adId=${encodeURIComponent(selected.adId)}`)
        .then(r=>setPreviewUrl(r.previewUrl))
        .catch(()=>setPreviewUrl(null))
        .finally(()=>setPreviewLoading(false));
    }
  },[selected?.key]);

    // 검색광고(mediaType==='text' 또는 keywordRows)는 소재 관리에서 제외합니다.
  // 이미지·영상·슬라이드 소재만 표시합니다.
  const items:Item[]=useMemo(()=>[
    ...creativeRows
      .filter(r => r.mediaType !== 'text')
      .map((r):Item=>({
        key:`${r.channel}-${r.adId}`, kind:(r.mediaType==='video'?'영상':r.mediaType==='carousel'?'슬라이드':'이미지'), advertiserId:r.advertiserId, advertiserName:r.advertiserName, channel:r.channel, adId:r.adId,
        name:r.adName, campaignName:r.campaignName, impressions:r.impressions, clicks:r.clicks, spend:r.spend, dbCount:r.dbCount, purchases:r.purchases, unconfirmed:r.unconfirmed,
        revenue:r.revenue, roas:Number(r.roas||0), thumbnailUrl:r.thumbnailUrl, videoUrl:r.videoUrl, carouselImages:r.carouselImages,
        title:r.title, body:r.body, description:r.description, cta:r.cta, status:r.status,
      })),
  ],[creativeRows]);

  const channels=useMemo(()=>['all',...new Set(items.map(r=>r.channel))],[items]);
  const advertisers=useMemo(()=>['전체',...new Set(items.map(r=>r.advertiserName||r.advertiserId).filter(Boolean))],[items]);
  // 비어드민: 광고주 목록이 1개이면 자동 선택하고 드롭다운을 숨깁니다.
  const isSingleAdvertiser=!isAdmin&&advertisers.length===2; // ['전체', '광고주명']
  if(isSingleAdvertiser&&advertiser==='전체'&&advertisers[1]){
    setAdvertiser(advertisers[1]);
  }
  const filteredRaw=useMemo(()=>items.filter(r=>
    matchesAdvertiserFilter(r.advertiserName||r.advertiserId,filterValue)
    &&(channel==='all'||r.channel===channel)
    &&(kind==='전체'||r.kind===kind)
    &&(advertiser==='전체'||(r.advertiserName||r.advertiserId)===advertiser)
    &&(`${r.name} ${r.campaignName||''} ${r.title||''} ${r.body||''}`).toLowerCase().includes(q.trim().toLowerCase())
  ),[items,filterValue,channel,kind,advertiser,q]);
  const {sorted:filtered,sortKey,toggleSort,arrow}=useSortableRows(filteredRaw,'spend',(r,k)=>k==='roas'?Number(r.roas||0):(r as any)[k]);
  const connections=meta?.connections||[];
  const connected=[...new Set(connections.filter(c=>c.status==='connected').map(c=>c.channel))];
  const unavailable=connections.filter(c=>c.status!=='connected');
  const isLoading=loading;
  const kindCount=(k:Kind)=>items.filter(r=>r.kind===k).length;

  return <div>
    <PageHeader title="소재 라이브러리" description="연결된 매체에서 수집한 실제 광고 소재·키워드와 선택 기간의 성과를 함께 봅니다." action={<div className="library-actions"><div className="ops-search compact"><Search size={15}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="소재·캠페인·문구 검색"/></div><select value={channel} onChange={e=>setChannel(e.target.value)}>{channels.map(c=><option key={c} value={c}>{c==='all'?'전체 매체':channelLabel(c)}</option>)}</select>{isSingleAdvertiser
            ?<span style={{display:'inline-flex',alignItems:'center',height:32,padding:'0 12px',background:'#eff6ff',color:'#1d4ed8',border:'1px solid #bfdbfe',borderRadius:6,fontSize:13,fontWeight:700,whiteSpace:'nowrap'}}>{advertisers[1]}</span>
            :<select value={advertiser} onChange={e=>setAdvertiser(e.target.value)}>{advertisers.map(a=><option key={a} value={a}>{a==='전체'?'전체 광고주':a}</option>)}</select>}<select value={sortKey} onChange={e=>toggleSort(e.target.value)} title="정렬 기준"><option value="spend">광고비순</option><option value="impressions">노출순</option><option value="clicks">클릭순</option><option value="dbCount">전환순</option><option value="roas">ROAS순</option></select><button className={view==='grid'?'icon-btn active':'icon-btn'} onClick={()=>setView('grid')} aria-label="카드 보기"><Grid3X3 size={17}/></button><button className={view==='list'?'icon-btn active':'icon-btn'} onClick={()=>setView('list')} aria-label="목록 보기"><List size={17}/></button></div>}/>
    <MetricsDateBar/>
    <div className="media-type-toggle" style={{marginBottom:12}}>
      {(['전체','이미지','영상','슬라이드'] as const).map(k=><button key={k} className={kind===k?'active':''} onClick={()=>setKind(k)}>{k}{k!=='전체'&&` (${kindCount(k as Kind)})`}</button>)}
    </div>
    <div className="status-banner neutral" style={{marginBottom:12}}>{connected.length?`실제 성과 연동: ${connected.map(channelLabel).join(', ')}`:'연동된 소재 성과 매체가 없습니다.'}{unavailable.length?` · ${unavailable.map(c=>`${channelLabel(c.channel)} ${c.status==='connector_unimplemented'?'커넥터 미구현':c.status==='error'?'수집 오류':'미연동'}`).join(' / ')}`:''}</div>
    {error&&<div className="status-banner danger">{error}</div>}
    {isLoading?<div className="card empty-state">소재 데이터를 불러오는 중입니다.</div>:filtered.length===0?<div className="card empty-state"><div className="empty-state-title">선택 기간에 소재 데이터가 없습니다.</div><div>매체 연결 및 동기화 상태를 확인해주세요. 연결되지 않은 매체는 0으로 표시하지 않습니다.</div></div>:view==='grid'?<div className="library-grid-compact actual-creative-grid">{filtered.map((r,i)=><article key={r.key} className="library-card" style={{position:'relative'}} onClick={()=>setSelected(r)}>
      {r.kind==='영상'
        ? (r.videoUrl
            ? <VideoThumb videoUrl={r.videoUrl} posterUrl={r.thumbnailUrl} name={r.name}/>
            : r.channel==='meta'&&r.adId
              ? <ApiPreviewThumb adId={r.adId} posterUrl={r.thumbnailUrl} name={r.name}/>
              : <div className="library-thumb-square">{r.thumbnailUrl?<img src={proxiedThumbUrl(r.thumbnailUrl)||r.thumbnailUrl} alt={r.name}/>:<span>소재</span>}<span style={{position:'absolute',bottom:6,right:6,background:'rgba(0,0,0,.6)',color:'#fff',borderRadius:999,padding:'3px 6px',display:'flex',alignItems:'center'}}><Play size={11} fill="#fff"/></span></div>)
        : r.kind==='슬라이드'
          ? (r.carouselImages&&r.carouselImages.length>1
              ? <SlideThumb images={r.carouselImages} name={r.name}/>
              : r.channel==='meta'&&r.adId
                ? <ApiPreviewThumb adId={r.adId} posterUrl={r.thumbnailUrl} name={r.name}/>
                : <div className="library-thumb-square">{r.thumbnailUrl?<img src={proxiedThumbUrl(r.thumbnailUrl)||r.thumbnailUrl} alt={r.name}/>:<span>소재</span>}<span style={{position:'absolute',bottom:6,right:6,background:'rgba(0,0,0,.6)',color:'#fff',borderRadius:999,padding:'3px 8px',fontSize:11,fontWeight:700}}>슬라이드</span></div>)
          : <div className="library-thumb-square">
              {r.thumbnailUrl?<img src={proxiedThumbUrl(r.thumbnailUrl)||r.thumbnailUrl} alt={r.name}/>:<span>소재</span>}
            </div>}
      {i<3&&<span className={`home-rank-badge r${i+1}`} style={{position:'absolute',top:6,left:6,zIndex:2}}>{i+1}</span>}
      <div className="library-body"><div className="library-meta"><span>● {r.advertiserName||r.advertiserId}</span><b>{channelLabel(r.channel)}</b></div><h3>{r.name}</h3><p>{r.campaignName||'캠페인 정보 없음'}</p><hr/><small>노출 {r.impressions.toLocaleString()} · 클릭 {r.clicks.toLocaleString()} · 전환 {(r.dbCount+(r.purchases||0)+(r.unconfirmed||0)).toLocaleString()}</small><small className="metric-emphasis">광고비 {won(r.spend)} · ROAS <span className={roasClass(Number(r.roas||0))}>{r.spend?`${Number(r.roas||0).toFixed(0)}%`:'-'}</span></small></div></article>)}</div>:<section className="card"><div className="table-scroll fixed-scroll-box"><table className="data-table"><thead><tr>
      <th>소재</th><th>종류</th><th>매체</th><th>광고주</th><th>캠페인</th>
      <th className="num sortable-th" onClick={()=>toggleSort('spend')}>광고비{arrow('spend')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('impressions')}>노출{arrow('impressions')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('clicks')}>클릭{arrow('clicks')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('dbCount')} title="DB·구매·미확인(당일 잠정치) 전환을 모두 합한 값입니다">전환{arrow('dbCount')}</th>
      <th className="num sortable-th" onClick={()=>toggleSort('roas')}>ROAS{arrow('roas')}</th>
      <th>상태</th><th>작업</th>
    </tr></thead><tbody>{filtered.map(r=>{const st=statusOverride[r.key]||r.status;return <tr key={r.key} onClick={()=>setSelected(r)} style={{cursor:'pointer'}}><td><b>{r.name}</b></td><td>{r.kind}</td><td>{channelLabel(r.channel)}</td><td>{r.advertiserName||r.advertiserId}</td><td>{r.campaignName||'-'}</td><td className="num metric-emphasis">{won(r.spend)}</td><td className="num">{r.impressions.toLocaleString()}</td><td className="num">{r.clicks.toLocaleString()}</td><td className="num"><b>{(r.dbCount+(r.purchases||0)+(r.unconfirmed||0)).toLocaleString()}</b></td><td className={`num ${roasClass(Number(r.roas||0))}`}>{r.spend?`${Number(r.roas||0).toFixed(0)}%`:'-'}</td>
      <td><Badge tone={st==='on'?'success':st==='off'?'neutral':'warning'}>{st==='on'?'ON':st==='off'?'OFF':'확인 필요'}</Badge></td>
      <td onClick={e=>e.stopPropagation()}>{(r.adId||r.keywordId)?<button className="icon-btn" title="ON/OFF" disabled={togglingKey===r.key} onClick={()=>toggleItemStatus(r)}><Power size={15}/></button>:'-'}</td>
    </tr>;})}</tbody></table></div></section>}
    {selected&&<ModalPortal onClose={()=>setSelected(null)} wide>
      <div className="modal-head"><div><h3>{selected.name}</h3><p>{selected.advertiserName||selected.advertiserId} · {channelLabel(selected.channel)} · {selected.campaignName||'-'}</p></div>
        <div style={{display:'flex',alignItems:'center',gap:8}}>
          {(() => { const st=statusOverride[selected.key]||selected.status; return <Badge tone={st==='on'?'success':st==='off'?'neutral':'warning'}>{st==='on'?'ON':st==='off'?'OFF':'확인 필요'}</Badge>; })()}
          {(selected.adId||selected.keywordId)&&<button className="btn secondary" disabled={togglingKey===selected.key} onClick={()=>toggleItemStatus(selected)}><Power size={14}/> ON/OFF</button>}
          <button className="icon-btn" onClick={()=>setSelected(null)}><X size={18}/></button>
        </div>
      </div>
      {(selected.kind==='영상'||selected.kind==='슬라이드')&&previewLoading
        ? <div className="creative-detail-preview" style={{display:'flex',alignItems:'center',justifyContent:'center',minHeight:280,background:'#f1f5f9',borderRadius:10,color:'#64748b'}}>미리보기 불러오는 중...</div>
        : previewUrl
          ? <iframe title="광고 미리보기" src={previewUrl} className="creative-detail-preview" style={{width:'100%',height:400,border:0,borderRadius:10,background:'#000'}}/>
          : selected.videoUrl
            ? <video className="creative-detail-preview" src={selected.videoUrl} poster={selected.thumbnailUrl||undefined} controls style={{width:'100%',maxHeight:400,background:'#000',borderRadius:10}}/>
            : selected.kind==='슬라이드'&&selected.carouselImages?.length
              ? <div style={{display:'flex',gap:8,overflowX:'auto',padding:'4px 2px'}}>
                  {selected.carouselImages.map((url,i)=><div key={i} style={{flex:'0 0 auto',width:200}}>
                    <img src={url} alt={`${selected.name} 슬라이드 ${i+1}`} style={{width:200,height:200,objectFit:'cover',borderRadius:10,background:'#f1f5f9'}}/>
                    <div style={{textAlign:'center',fontSize:12,color:'#64748b',marginTop:4}}>{i+1}/{selected.carouselImages!.length}</div>
                  </div>)}
                </div>
              : selected.thumbnailUrl&&<img className="creative-detail-preview" src={selected.thumbnailUrl} alt={selected.name}/>}
      {(selected.title||selected.body||selected.description||selected.cta)&&(
        <div style={{margin:'14px 0',padding:12,background:'#f8fafc',borderRadius:10}}>
          {selected.title&&<div style={{marginBottom:6}}><small className="muted">제목</small><div style={{fontWeight:700}}>{selected.title}</div></div>}
          {selected.body&&<div style={{marginBottom:6}}><small className="muted">광고 문구(설명란)</small><div style={{whiteSpace:'pre-wrap'}}>{selected.body}</div></div>}
          {selected.description&&<div style={{marginBottom:6}}><small className="muted">보조 설명</small><div style={{whiteSpace:'pre-wrap'}}>{selected.description}</div></div>}
          {selected.cta&&<div><small className="muted">CTA 버튼</small> <b>{selected.cta}</b></div>}
        </div>
      )}
      <div className="detail-kpi-grid"><div><span>광고비</span><b>{won(selected.spend)}</b></div><div><span>노출</span><b>{selected.impressions.toLocaleString()}</b></div><div><span>클릭</span><b>{selected.clicks.toLocaleString()}</b></div><div title="DB·구매·미확인(당일 잠정치) 전환을 모두 합한 값입니다"><span>전환</span><b>{(selected.dbCount+(selected.purchases||0)+(selected.unconfirmed||0)).toLocaleString()}</b></div><div><span>매출</span><b>{won(selected.revenue||0)}</b></div><div><span>ROAS</span><b className={roasClass(Number(selected.roas||0))}>{selected.spend?`${Number(selected.roas||0).toFixed(0)}%`:'-'}</b></div></div>
    </ModalPortal>}
  </div>;
}
