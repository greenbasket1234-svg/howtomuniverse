import type { Recommendation } from './recommendationTypes';
import { normalizeAdvertiserName } from '../../utils/advertiserMatch';

export type RecommendationSection={key:string;title:string;recs:Recommendation[]};
const CATEGORY_ORDER:{key:string;title:string;match:(r:Recommendation)=>boolean}[]=[
  {key:'urgent',title:'긴급',match:r=>r.priorityLabel==='긴급'||r.type==='urgent'},
  {key:'improve',title:'개선 필요',match:r=>['review_campaign','decrease_budget','replace_creative','adjust_keyword'].includes(r.type)},
  {key:'expand',title:'확대 후보',match:r=>r.type==='increase_budget'},
  {key:'monitor',title:'모니터링',match:()=>true},
];
function categoryIndex(r:Recommendation){return CATEGORY_ORDER.findIndex(c=>c.match(r))}
function spendOf(r:Recommendation){const m=r.metrics.find(x=>x.label==='광고비');return m?Number(m.detail.replace(/[^0-9.-]/g,''))||0:0}
function byPriority(a:Recommendation,b:Recommendation){return categoryIndex(a)-categoryIndex(b)||b.priorityScore-a.priorityScore||spendOf(b)-spendOf(a)}
/** 광고주를 골랐으면 긴급·개선 필요·확대 후보·모니터링 순으로, 광고주 전체면 광고주별로 묶습니다. */
export function buildSections(recs:Recommendation[],byAdvertiser:boolean):RecommendationSection[]{
  if(byAdvertiser){
    const map=new Map<string,Recommendation[]>();
    for(const r of recs){const list=map.get(r.advertiserName)||[];list.push(r);map.set(r.advertiserName,list);}
    return [...map.entries()].map(([name,list])=>({key:`adv:${name}`,title:name,recs:list.sort(byPriority)})).sort((a,b)=>categoryIndex(a.recs[0])-categoryIndex(b.recs[0])||b.recs.length-a.recs.length||a.title.localeCompare(b.title,'ko'));
  }
  const out:RecommendationSection[]=[];
  for(const [i,c] of CATEGORY_ORDER.entries()){const list=recs.filter(r=>categoryIndex(r)===i).sort(byPriority);if(list.length)out.push({key:c.key,title:c.title,recs:list});}
  return out;
}
/** 상단 광고주 값과 같은 이름이 있으면 그 광고주만, 없으면 이름에 들어간 광고주를 봅니다(다른 화면과 같은 부분 검색). */
export function advertiserMatcher(filterValue:string,names:string[]):(name:string)=>boolean{
  const q=normalizeAdvertiserName(filterValue||'');
  if(!q)return ()=>true;
  const exact=names.some(n=>normalizeAdvertiserName(n||'')===q);
  return exact?(name=>normalizeAdvertiserName(name||'')===q):(name=>normalizeAdvertiserName(name||'').includes(q));
}
