import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from './useApi';
import { useMetricsQuery } from '../context/MetricsQueryContext';
import { metricCacheUserId, readMetricCache, writeMetricCache } from '../utils/metricCache';
import type { MetricsMeta, MetricsResponse } from '../types/metrics';

export function metricQuery(range:{from:string;to:string}, extra:{advertiserId?:string;channel?:string}={}){
  const q=new URLSearchParams({from:range.from,to:range.to});if(extra.advertiserId)q.set('advertiserId',extra.advertiserId);if(extra.channel)q.set('channel',extra.channel);return q.toString();
}
/**
 * refreshKey가 바뀌면 같은 조건으로 DB를 다시 읽습니다(홈 자동 다시 읽기·새로고침 버튼).
 * 다시 읽을 때는 로딩 표시를 켜지 않아 숫자가 깜빡이지 않습니다.
 * cacheMs를 주면 같은 조건의 응답을 그 시간 동안 다시 요청하지 않고 그대로 씁니다(키워드처럼 하루 한 번만 바뀌는 큰 응답용).
 */
export function useMetricRows<T>(endpoint:string, extra:{advertiserId?:string;channel?:string}={}, refreshKey:number=0, cacheMs:number=0){
  const {range}=useMetricsQuery();const key=useMemo(()=>metricQuery(range,extra),[range.from,range.to,extra.advertiserId,extra.channel]);
  const [rows,setRows]=useState<T[]>([]);const [meta,setMeta]=useState<MetricsMeta|null>(null);const [loading,setLoading]=useState(true);const [error,setError]=useState('');
  const loadedFor=useRef('');
  useEffect(()=>{let alive=true;const target=`${endpoint}?${key}`;const quiet=loadedFor.current===target;if(!quiet){setLoading(true);setError('')}
    const userId=cacheMs?metricCacheUserId():'';const cached=userId?readMetricCache<MetricsResponse<T>>(userId,target,cacheMs):null;
    (cached?Promise.resolve(cached):apiFetch<MetricsResponse<T>>(target).then(r=>{if(userId)writeMetricCache(userId,target,r);return r})).then(r=>{if(!alive)return;loadedFor.current=target;setError('');setRows(r.rows||[]);setMeta(r.meta||null)}).catch(e=>{if(!alive)return;if(quiet)return;setRows([]);setError(e instanceof Error?e.message:String(e))}).finally(()=>alive&&setLoading(false));return()=>{alive=false}},[endpoint,key,refreshKey,cacheMs]);
  return {rows,meta,loading,error,range};
}
