import type { CampaignMetricRow, CreativeMetricRow, KeywordMetricRow } from '../../types/metrics';
import type { Recommendation, RecommendationItem, RecommendationSummary, RecommendationType } from './recommendationTypes';

function confidence(sample:number):Recommendation['confidence']{
  if(sample>=30)return{level:'high',label:'신뢰도 높음',reason:'충분한 클릭/전환 표본',sampleNote:`표본 ${sample.toLocaleString()}`};
  if(sample>=10)return{level:'medium',label:'신뢰도 보통',reason:'일정 수준의 표본',sampleNote:`표본 ${sample.toLocaleString()}`};
  return{level:'low',label:'데이터 부족',reason:'표본 부족',sampleNote:`표본 ${sample.toLocaleString()}`};
}
function priority(score:number):Recommendation['priorityLabel']{return score>=85?'긴급':score>=65?'높음':score>=40?'보통':'낮음'}
function rec(base:Omit<Recommendation,'priorityLabel'|'confidence'|'insufficientData'|'signalIds'|'createdAt'>,sample:number):Recommendation{
  const c=confidence(sample);return{...base,priorityLabel:priority(base.priorityScore),confidence:c,insufficientData:c.level==='low',signalIds:[],createdAt:new Date().toISOString().slice(0,10)};
}
/** 예전엔 DB(리드) 전환만 봐서, 구매(이커머스) 전환 위주인 캠페인·소재·키워드가 전부
 * "전환 없음"으로 잘못 판정되던 문제가 있었습니다. 총 전환(DB+구매+미확인) 기준으로 봅니다. */
/**
 * 트래픽·인지도·참여 목적 캠페인은 전환이 KPI가 아닙니다.
 * 이 유형은 CPC·CTR·도달 기준으로 판단해야 합니다.
 */
const TRAFFIC_CAMPAIGN_OBJECTIVES = new Set([
  // Meta 캠페인 목표 (영문 코드)
  'TRAFFIC', 'VIDEO_VIEWS', 'REACH', 'BRAND_AWARENESS',
  'ENGAGEMENT', 'PAGE_LIKES', 'MESSAGES', 'STORE_VISITS',
  'LINK_CLICKS', 'POST_ENGAGEMENT',
  // Meta 한국어 표기
  '트래픽', '동영상 조회', '도달', '브랜드 인지도',
  '참여', '페이지 좋아요', '메시지', '매장 방문',
  // 네이버 캠페인 유형 코드 (campaignTp)
  'POWER_CONTENTS', // 파워컨텐츠 — 도달·클릭 목적
  'BRAND_SEARCH',   // 브랜드검색 — 인지도·방어 목적, 전환 추적 거의 없음
  'PLACE',          // 플레이스 — 방문·클릭 목적, 전환 개념 없음
  // 네이버 캠페인 유형 한국어 (naverCampaignTypeKo 변환 후 값)
  '파워컨텐츠', '브랜드검색', '플레이스',
  // WEB_SITE(파워링크)·SHOPPING(쇼핑검색)은 전환 추적이 핵심이므로 제외
]);

function isTrafficCampaign(row: CampaignMetricRow | CreativeMetricRow | KeywordMetricRow): boolean {
  const campaignType = row.campaignType || '';
  const type = campaignType.toUpperCase();
  // campaignType 필드가 명확하면 이를 우선합니다(이름 추정으로 덮어쓰지 않음).
  if (campaignType && TRAFFIC_CAMPAIGN_OBJECTIVES.has(campaignType)) return true;
  if (type && TRAFFIC_CAMPAIGN_OBJECTIVES.has(type)) return true;
  // 전환 목적 유형이 명확하면 트래픽으로 분류하지 않습니다.
  const CONVERSION_OBJECTIVES = new Set(['CONVERSIONS', 'CATALOG_SALES', 'LEAD_GENERATION', 'SHOPPING', 'WEB_SITE', '쇼핑검색', '파워링크']);
  if (campaignType && CONVERSION_OBJECTIVES.has(campaignType)) return false;
  if (type && CONVERSION_OBJECTIVES.has(type)) return false;
  // campaignType이 없는 경우에만 캠페인명으로 추정합니다.
  if (!campaignType) {
    const name = (('campaignName' in row ? row.campaignName : '') || '').toLowerCase();
    return /트래픽|traffic|동영상(?!.*전환)|video_view|도달(?!.*전환)|reach|인지도|awareness|참여(?!.*전환)|engagement/.test(name);
  }
  return false;
}

function totalConv(row:{dbCount:number;purchases?:number;unconfirmed?:number}){return row.dbCount+(row.purchases||0)+(row.unconfirmed||0);}
function metricEvidence(row:{spend:number;impressions:number;clicks:number;dbCount:number;purchases?:number;unconfirmed?:number;addToCart?:number;completeRegistration?:number;revenue:number;ctr?:number;cpa?:number;roas?:number}){
  const conv=totalConv(row);
  // 서버가 이 목록 API(캠페인/소재/키워드)에서는 cpa·cvr을 채워주지 않으므로, 있는
  // 값(광고비·클릭·전환)으로 여기서 직접 계산합니다(roas는 서버 값을 그대로 씁니다).
  const cpa=conv?row.spend/conv:0;
  const cvr=row.clicks?conv/row.clicks*100:0;
  const items=[
    {label:'광고비',detail:`₩${Math.round(row.spend).toLocaleString()}`},
    {label:'CTR',detail:`${(row.ctr||0).toFixed(2)}%`},
    // 트래픽·검색광고 기준은 CPC를 봐야 해서 클릭이 있으면 CPC도 함께 넘깁니다.
    ...(row.clicks?[{label:'CPC',detail:`₩${Math.round(row.spend/row.clicks).toLocaleString()}`}]:[]),
    {label:'DB 전환',detail:`${row.dbCount.toLocaleString()}건`},
    {label:'구매 전환',detail:`${(row.purchases||0).toLocaleString()}건`},
  ];
  // 미확인 전환(당일 등 세부 분류가 아직 안 된 전환)이 있으면 함께 보여줍니다 - 이게 0이
  // 아닌데 화면에 안 보이면 "전환이 있는데 0건으로 나온다"는 오해를 살 수 있습니다.
  if((row.unconfirmed||0)>0) items.push({label:'미확인 전환',detail:`${(row.unconfirmed||0).toLocaleString()}건`});
  if((row.addToCart||0)>0) items.push({label:'장바구니 담기',detail:`${(row.addToCart||0).toLocaleString()}건`});
  if((row.completeRegistration||0)>0) items.push({label:'회원가입',detail:`${(row.completeRegistration||0).toLocaleString()}건`});
  items.push(
    {label:'CVR',detail:row.clicks?`${cvr.toFixed(2)}%`:'-'},
    {label:'CPA',detail:conv?`₩${Math.round(cpa).toLocaleString()}`:'-'},
    {label:'ROAS',detail:row.revenue?`${(row.roas||0).toFixed(1)}%`:'-'},
  );
  return items;
}
type MetricLikeRow={advertiserId:string;advertiserName?:string;channel:string;campaignType?:string;impressions:number;clicks:number;spend:number;dbCount:number;purchases?:number;unconfirmed?:number;addToCart?:number;completeRegistration?:number;revenue:number;ctr?:number;roas?:number;campaignName?:string;adgroupName?:string};
type Extra={items?:RecommendationItem[];itemsTitle?:string;evidence?:string[];idKind?:string};
function makeActualRecommendation(row:MetricLikeRow,type:RecommendationType,score:number,title:string,summary:string,targetType:'campaign'|'creative'|'keyword',targetId:string,targetLabel:string,to:string,extra:Extra={}):Recommendation{
  const conv=totalConv(row);
  // 소재·키워드 추천은 상위 계층(캠페인·광고세트/광고그룹)을 함께 보여주기 위해 원본 행에서
  // 그대로 가져옵니다 - 캠페인 레벨 행에는 adgroupName 개념 자체가 없어 안전하게 처리합니다.
  const campaignName=targetType!=='campaign'?row.campaignName:undefined;
  const adgroupName=targetType!=='campaign'?row.adgroupName:undefined;
  const campaignType=row.campaignType;
  const evidence=[`실제 ${targetType} 일별 성과 집계 기준`,`광고비 ${Math.round(row.spend).toLocaleString()}원 · 클릭 ${row.clicks.toLocaleString()} · 전환 ${conv.toLocaleString()}`,...(extra.evidence||[])];
  return rec({recommendationId:`live:${extra.idKind||targetType}:${row.advertiserId}:${row.channel}:${encodeURIComponent(targetId)}`,advertiserId:String(row.advertiserId),advertiserName:row.advertiserName||row.advertiserId,targetType,targetId,targetLabel,mediaName:row.channel,campaignName,adgroupName,campaignType,type,title,summary,priorityScore:score,metrics:metricEvidence(row),evidence,suggestedActions:[{label:'관련 성과 보기',to}],items:extra.items,itemsTitle:extra.itemsTitle},Math.max(row.clicks,conv));
}

/** 전환 없이 쓴 광고비가 "그 광고주·매체 평균 CPA × 1.5"를 넘을 때만 키워드·검색 소재를 점검 후보로 올립니다.
 * 평균 CPA를 낼 전환이 없으면 3만원을 기준으로 씁니다. 키워드는 수가 많고 클릭이 적어
 * "클릭 10회·전환 0"만으로는 100원 광고그룹 키워드(광고비 몇천 원)까지 다 걸렸습니다(2026-12-19). */
export const WASTE_CPA_MULTIPLIER=1.5;
export const WASTE_FALLBACK_SPEND=30000;
/** 클릭이 너무 적은 키워드는 우연일 수 있어 최소 클릭 수를 둡니다. */
export const WASTE_MIN_CLICKS=5;
/** 전환 없는 캠페인 카드 안에 보여줄 키워드·소재 최대 개수 */
const CAMPAIGN_CHILD_LIMIT=5;

const SEARCH_CAMPAIGN_TYPES=new Set(['파워링크','쇼핑검색','브랜드검색','파워컨텐츠','플레이스','검색','WEB_SITE','SHOPPING','BRAND_SEARCH','POWER_CONTENTS','PLACE','SEARCH']);
/** 검색광고(네이버 검색광고 전체, 구글 검색 캠페인) 소재인지 봅니다. */
export function isSearchAdRow(row:{channel:string;campaignType?:string}):boolean{
  if(row.channel==='naver')return true;
  const t=(row.campaignType||'').trim();
  return !!t&&(SEARCH_CAMPAIGN_TYPES.has(t)||SEARCH_CAMPAIGN_TYPES.has(t.toUpperCase()));
}

type WasteBasis={cpa:number;threshold:number};
function wasteBasisMap(keywords:KeywordMetricRow[],creatives:CreativeMetricRow[],campaigns:CampaignMetricRow[]):Map<string,WasteBasis>{
  // 키워드 성과로 광고주·매체별 평균 CPA를 냅니다. 키워드가 없는 매체(소재만 있는 경우)는 검색 소재, 그다음 캠페인 합계로 냅니다.
  const sum=(map:Map<string,{spend:number;conv:number}>,row:MetricLikeRow)=>{const k=`${row.advertiserId}|${row.channel}`;const cur=map.get(k)||{spend:0,conv:0};cur.spend+=row.spend||0;cur.conv+=totalConv(row);map.set(k,cur);};
  const kw=new Map<string,{spend:number;conv:number}>();for(const r of keywords)sum(kw,r);
  const cr=new Map<string,{spend:number;conv:number}>();for(const r of creatives)if(isSearchAdRow(r))sum(cr,r);
  const cp=new Map<string,{spend:number;conv:number}>();for(const r of campaigns)sum(cp,r);
  const out=new Map<string,WasteBasis>();
  for(const k of new Set([...kw.keys(),...cr.keys(),...cp.keys()])){
    const src=[kw.get(k),cr.get(k),cp.get(k)].find(v=>v&&v.conv>0);
    const cpa=src?src.spend/src.conv:0;
    out.set(k,{cpa,threshold:cpa>0?cpa*WASTE_CPA_MULTIPLIER:WASTE_FALLBACK_SPEND});
  }
  return out;
}
function basisFor(map:Map<string,WasteBasis>,row:{advertiserId:string;channel:string}):WasteBasis{return map.get(`${row.advertiserId}|${row.channel}`)||{cpa:0,threshold:WASTE_FALLBACK_SPEND}}
function basisText(b:WasteBasis){return b.cpa>0?`평균 CPA ₩${Math.round(b.cpa).toLocaleString()}의 ${WASTE_CPA_MULTIPLIER}배인 ₩${Math.round(b.threshold).toLocaleString()}`:`₩${WASTE_FALLBACK_SPEND.toLocaleString()}(평균 CPA를 낼 전환이 없어 기본값)`}
function campaignKey(row:{advertiserId:string;channel:string;campaignId?:string}){return `${row.advertiserId}|${row.channel}|${row.campaignId||''}`}
function won(v:number){return `₩${Math.round(v).toLocaleString()}`}
function itemDetail(row:MetricLikeRow){const ctr=row.impressions?row.clicks/row.impressions*100:0;return `광고비 ${won(row.spend)} · 클릭 ${row.clicks.toLocaleString()} · 노출 ${row.impressions.toLocaleString()} · CTR ${ctr.toFixed(2)}%`}

type Group={kind:'keyword-waste'|'search-creative-waste'|'search-creative-ctr';rows:(KeywordMetricRow|CreativeMetricRow)[]};
function aggregate(rows:(KeywordMetricRow|CreativeMetricRow)[]):MetricLikeRow{
  const first=rows[0];
  const agg:MetricLikeRow={advertiserId:first.advertiserId,advertiserName:first.advertiserName,channel:first.channel,campaignType:first.campaignType,campaignName:first.campaignName,adgroupName:first.adgroupName,impressions:0,clicks:0,spend:0,dbCount:0,purchases:0,unconfirmed:0,addToCart:0,completeRegistration:0,revenue:0};
  for(const r of rows){agg.impressions+=r.impressions||0;agg.clicks+=r.clicks||0;agg.spend+=r.spend||0;agg.dbCount+=r.dbCount||0;agg.purchases=(agg.purchases||0)+(r.purchases||0);agg.unconfirmed=(agg.unconfirmed||0)+(r.unconfirmed||0);agg.addToCart=(agg.addToCart||0)+(r.addToCart||0);agg.completeRegistration=(agg.completeRegistration||0)+(r.completeRegistration||0);agg.revenue+=r.revenue||0;}
  agg.ctr=agg.impressions?agg.clicks/agg.impressions*100:0;
  agg.roas=agg.spend&&agg.revenue?agg.revenue/agg.spend*100:0;
  return agg;
}
function rowLabel(row:KeywordMetricRow|CreativeMetricRow){return 'keyword' in row&&row.keyword!==undefined?row.keyword:(row as CreativeMetricRow).adName||(row as CreativeMetricRow).title||(row as CreativeMetricRow).adId}
function ctrOf(row:{impressions:number;clicks:number;ctr?:number}){return row.ctr??(row.impressions?row.clicks/row.impressions*100:0)}

export function buildLiveRecommendations(campaigns:CampaignMetricRow[],creatives:CreativeMetricRow[],keywords:KeywordMetricRow[]):Recommendation[]{
  const out:Recommendation[]=[];
  const basis=wasteBasisMap(keywords,creatives,campaigns);
  const keywordChannels=new Set(keywords.map(r=>`${r.advertiserId}|${r.channel}`));
  // 캠페인 전체 전환이 0이면(전환 추적이 안 되거나 캠페인 자체 문제) 그 안 키워드·소재를 하나씩 올리지 않고
  // 캠페인 카드 하나로 보여줍니다.
  const zeroConvCampaigns=new Set<string>();
  for(const row of campaigns)if(row.spend>0&&totalConv(row)===0)zeroConvCampaigns.add(campaignKey(row));
  const childrenByCampaign=new Map<string,{label:string;row:MetricLikeRow}[]>();
  const addChild=(row:KeywordMetricRow|CreativeMetricRow,label:string)=>{const k=campaignKey(row);if(!zeroConvCampaigns.has(k)||!(row.clicks>0))return;const list=childrenByCampaign.get(k)||[];list.push({label,row});childrenByCampaign.set(k,list);};

  // ── 키워드: 광고그룹 단위로 묶기 ──────────────────────────────
  const groups=new Map<string,Group>();
  // 키워드 낭비·검색 소재 전환 없음은 광고그룹 단위, 검색 소재 낮은 클릭률은 광고주·매체 단위로 묶습니다
  // (검색광고 클릭률은 순위 영향이 커서 광고그룹마다 카드를 만들면 소재 하나짜리 카드가 줄줄이 생깁니다).
  const pushGroup=(kind:Group['kind'],row:KeywordMetricRow|CreativeMetricRow)=>{const k=kind==='search-creative-ctr'?`${kind}|${row.advertiserId}|${row.channel}`:`${kind}|${row.advertiserId}|${row.channel}|${row.campaignId||''}|${row.adgroupId||row.adgroupName||''}`;const g=groups.get(k)||{kind,rows:[]};g.rows.push(row);groups.set(k,g);};
  for(const row of keywords){
    if(totalConv(row)>0)continue;
    if(zeroConvCampaigns.has(campaignKey(row))){addChild(row,`키워드 "${row.keyword}"`);continue;}
    if(isTrafficCampaign(row))continue;
    if(row.clicks<WASTE_MIN_CLICKS)continue; // 클릭 0 키워드는 비용이 들지 않아 후보에서 뺍니다.
    if(row.spend<basisFor(basis,row).threshold)continue;
    pushGroup('keyword-waste',row);
  }

  // ── 소재 ────────────────────────────────────────────────────
  for(const row of creatives){
    const conv=totalConv(row);
    // 소재가 속한 캠페인 유형 확인 — 트래픽 캠페인의 소재에는 전환 없음 경고 안 함
    const isTraffic = isTrafficCampaign(row);
    const lowCtr=row.impressions>=1000&&ctrOf(row)<0.5;
    if(isSearchAdRow(row)){
      // 검색광고 소재: 광고그룹 단위로 묶습니다. 전환 없음은 키워드와 같은 광고비 기준을 씁니다.
      if(lowCtr){if(row.spend>0)pushGroup('search-creative-ctr',row);continue;}
      if(isTraffic||conv>0)continue;
      if(zeroConvCampaigns.has(campaignKey(row))){addChild(row,`소재 "${rowLabel(row)}"`);continue;}
      // 키워드 성과가 있는 매체는 키워드 카드가 같은 낭비를 이미 보여주므로 소재로 또 올리지 않습니다.
      if(keywordChannels.has(`${row.advertiserId}|${row.channel}`))continue;
      if(row.clicks>=WASTE_MIN_CLICKS&&row.spend>=basisFor(basis,row).threshold)pushGroup('search-creative-waste',row);
      continue;
    }
    if(lowCtr){out.push(makeActualRecommendation(row,'replace_creative',70,'낮은 CTR 소재 교체 검토','충분한 노출 대비 클릭률이 낮습니다. 후킹·첫 화면·카피 변형 테스트를 검토하세요.','creative',row.adId,row.adName,'/insights/creatives'));continue;}
    if(!isTraffic&&row.spend>0&&row.clicks>=10&&conv===0){
      if(zeroConvCampaigns.has(campaignKey(row))){addChild(row,`소재 "${rowLabel(row)}"`);continue;}
      out.push(makeActualRecommendation(row,'replace_creative',68,'전환 없는 소재 점검','클릭은 발생하지만 전환이 없습니다. 소재 메시지와 랜딩페이지 일치 여부를 확인하세요.','creative',row.adId,row.adName,'/insights/creatives'));
    }
  }

  for(const g of groups.values()){
    const rows=[...g.rows].sort((a,b)=>b.spend-a.spend);
    const agg=aggregate(rows);const first=rows[0];
    const byChannel=g.kind==='search-creative-ctr';
    const groupId=byChannel?'search-ctr':`${first.campaignId||''}|${first.adgroupId||first.adgroupName||''}`;
    if(byChannel)rows.sort((a,b)=>b.impressions-a.impressions);
    const items=rows.map(r=>({label:byChannel&&r.adgroupName?`${r.adgroupName} · ${rowLabel(r)}`:rowLabel(r),detail:itemDetail(r)}));
    if(byChannel){const adgroups=new Set(rows.map(r=>`${r.campaignId||''}|${r.adgroupId||r.adgroupName||''}`));if(adgroups.size>1){agg.campaignName=undefined;agg.adgroupName=undefined;}}
    const b=basisFor(basis,first);
    if(g.kind==='keyword-waste'){
      out.push(makeActualRecommendation(agg,'adjust_keyword',72,'비용 낭비 키워드 점검',`전환 없이 광고비가 기준(${basisText(b)})을 넘은 키워드 ${rows.length}개입니다. 검색어 의도·입찰가·제외키워드를 확인하세요.`,'keyword',groupId,`키워드 ${rows.length}개`,'/keywords',{items,itemsTitle:'걸린 키워드',idKind:'keyword-group',evidence:[`기준: 전환 0 · 클릭 ${WASTE_MIN_CLICKS}회 이상 · 광고비 ${basisText(b)} 이상`]}));
    }else if(g.kind==='search-creative-waste'){
      out.push(makeActualRecommendation(agg,'replace_creative',66,'전환 없는 검색광고 소재 점검',`전환 없이 광고비가 기준(${basisText(b)})을 넘은 소재 ${rows.length}개입니다. 소재 문구와 랜딩페이지가 검색 의도와 맞는지 확인하세요.`,'creative',groupId,`소재 ${rows.length}개`,'/insights/creatives',{items,itemsTitle:'걸린 소재',idKind:'creative-group-waste',evidence:[`기준: 전환 0 · 클릭 ${WASTE_MIN_CLICKS}회 이상 · 광고비 ${basisText(b)} 이상`]}));
    }else{
      out.push(makeActualRecommendation(agg,'replace_creative',55,'클릭률 낮은 검색광고 소재 검토',`노출 1,000회 이상인데 CTR이 0.5% 미만인 소재 ${rows.length}개입니다. 검색광고는 순위 영향이 커서 입찰 순위와 문구를 함께 확인하세요.`,'creative',groupId,`소재 ${rows.length}개`,'/insights/creatives',{items,itemsTitle:'걸린 소재 (광고그룹 · 소재, 노출 많은 순)',idKind:'creative-group-ctr',evidence:['기준: 노출 1,000회 이상 · CTR 0.5% 미만 · 광고비 발생']}));
    }
  }

  // ── 캠페인 ─────────────────────────────────────────────────
  for(const row of campaigns){
    const conv=totalConv(row);
    const isTraffic = isTrafficCampaign(row);

    if (isTraffic) {
      // ── 트래픽·인지도 캠페인: CPC·CTR 기준으로 판단 ──────────────────
      // 전환이 KPI가 아니므로 "전환 없음" 경고를 띄우지 않습니다.
      const cpc = row.clicks > 0 ? row.spend / row.clicks : 0;
      const ctr = row.impressions > 0 ? (row.clicks / row.impressions) * 100 : 0;
      if (row.spend > 0 && row.clicks >= 20 && cpc > 2000)
        out.push(makeActualRecommendation(row,'review_campaign',60,'CPC 높은 트래픽 캠페인 점검',`CPC ₩${Math.round(cpc).toLocaleString()}로 높습니다. 타깃·입찰 방식·소재 관련도를 점검해 클릭 비용 효율을 개선하세요.`,'campaign',row.campaignId,row.campaignName,'/insights/campaigns'));
      else if (row.impressions >= 5000 && ctr < 0.3)
        out.push(makeActualRecommendation(row,'replace_creative',55,'클릭률 낮은 트래픽 소재 검토',`CTR ${ctr.toFixed(2)}%로 낮습니다. 트래픽 캠페인은 클릭률이 핵심 KPI입니다. 후킹·비주얼 개선을 검토하세요.`,'campaign',row.campaignId,row.campaignName,'/insights/campaigns'));
      else if((row.roas||0)>=300&&conv>=3)
        out.push(makeActualRecommendation(row,'increase_budget',58,'확대 후보 캠페인','실제 전환과 ROAS가 양호합니다. 예산 확대 전 최근 추세와 재고·운영 여력을 함께 확인하세요.','campaign',row.campaignId,row.campaignName,'/insights/campaigns'));
    } else {
      // ── 전환 목적 캠페인: CPA·ROAS 기준으로 판단 ────────────────────
      if(row.spend>0&&row.clicks>=10&&conv===0){
        // 이 캠페인 안에서 클릭이 난 키워드·소재를 카드 안에 함께 보여줍니다(따로 카드를 만들지 않음).
        const children=(childrenByCampaign.get(campaignKey(row))||[]).sort((a,b)=>b.row.spend-a.row.spend);
        const items=children.slice(0,CAMPAIGN_CHILD_LIMIT).map(c=>({label:c.label,detail:itemDetail(c.row)}));
        out.push(makeActualRecommendation(row,'review_campaign',78,'전환 없는 캠페인 점검',`광고비와 클릭이 발생했지만 선택 기간 전환이 없습니다. 랜딩·타깃·전환 추적을 점검하세요.${children.length?` 이 캠페인 안 키워드·소재 ${children.length}개도 이 카드에서 함께 봅니다.`:''}`,'campaign',row.campaignId,row.campaignName,'/insights/campaigns',{items:items.length?items:undefined,itemsTitle:children.length>CAMPAIGN_CHILD_LIMIT?`클릭이 난 키워드·소재 (광고비 상위 ${CAMPAIGN_CHILD_LIMIT}개 / 전체 ${children.length}개)`:'클릭이 난 키워드·소재'}));
      }
      else if(row.revenue>0&&(row.roas||0)<100&&row.spend>=100000)out.push(makeActualRecommendation(row,'decrease_budget',72,'낮은 ROAS 캠페인 점검','선택 기간 ROAS가 100% 미만입니다. 수익성과 전환 품질을 확인한 뒤 예산 조정을 검토하세요.','campaign',row.campaignId,row.campaignName,'/insights/campaigns'));
      else if((row.roas||0)>=300&&conv>=3)out.push(makeActualRecommendation(row,'increase_budget',58,'확대 후보 캠페인','실제 전환과 ROAS가 양호합니다. 예산 확대 전 최근 추세와 재고·운영 여력을 함께 확인하세요.','campaign',row.campaignId,row.campaignName,'/insights/campaigns'));
    }
  }
  // 예전엔 전체 광고주를 합쳐 상위 100건만 남겨서, 광고주를 고르면 그 광고주 항목이 빠지기도 했습니다.
  // 이제 전부 돌려주고, 화면에서 광고주를 고른 뒤 보여줄 개수를 정합니다.
  return out.sort((a,b)=>b.priorityScore-a.priorityScore);
}
export function summarizeLiveRecommendations(rows:Recommendation[]):RecommendationSummary{return{urgent:rows.filter(r=>r.priorityLabel==='긴급').length,needsImprovement:rows.filter(r=>['review_campaign','decrease_budget','replace_creative','adjust_keyword'].includes(r.type)).length,expansionCandidate:rows.filter(r=>r.type==='increase_budget').length,monitoring:rows.filter(r=>r.type==='monitor').length,insufficientData:rows.filter(r=>r.insufficientData).length}}
