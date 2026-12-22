import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { apiFetch } from '../hooks/useApi';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';

export type AdvertiserActivityCategory = 'permission' | 'manager' | 'contract' | 'share' | 'connection';
export type AdvertiserActivityItem = {
  id: string;
  createdAt: string | null;
  action: string;
  category: AdvertiserActivityCategory;
  categoryLabel: string;
  title: string;
  detail: string;
  actor: string;
  result: 'success' | 'fail';
};
type ActivityPage = { items: AdvertiserActivityItem[]; nextBefore: string | null };

const FILTERS: Array<{ key: 'all' | AdvertiserActivityCategory; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'permission', label: '권한' },
  { key: 'manager', label: '담당자' },
  { key: 'contract', label: '계약·승인' },
  { key: 'share', label: '공유 자료' },
  { key: 'connection', label: '연동' },
];

function when(value: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** 광고주 > 활동 기록: 서버에 추가만 되는 기록(activity_logs)을 상단에서 고른 광고주 기준으로 보여줍니다. */
export function AdvertiserActivityPanel() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => advertiserList.filter(a => a.id !== 'default').sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue, setFilter } = useAdvertiserFilter();
  const fromTop = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [picked, setPicked] = useState('');
  const advertiserId = fromTop ? String(fromTop.id) : (picked || (advertisers[0] ? String(advertisers[0].id) : ''));

  const [items, setItems] = useState<AdvertiserActivityItem[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [category, setCategory] = useState<'all' | AdvertiserActivityCategory>('all');

  const load = useCallback(async (id: string) => {
    setItems([]); setNextBefore(null); setError('');
    if (!id) return;
    setLoading(true);
    try {
      const page = await apiFetch<ActivityPage>(`/advertiser-activity?advertiserId=${encodeURIComponent(id)}`);
      setItems(page.items || []); setNextBefore(page.nextBefore || null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '활동 기록을 불러오지 못했어요.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(advertiserId); }, [advertiserId, load]);

  const loadMore = async () => {
    if (!nextBefore || !advertiserId) return;
    setLoadingMore(true);
    try {
      const page = await apiFetch<ActivityPage>(`/advertiser-activity?advertiserId=${encodeURIComponent(advertiserId)}&before=${encodeURIComponent(nextBefore)}`);
      setItems(prev => [...prev, ...(page.items || [])]); setNextBefore(page.nextBefore || null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '활동 기록을 더 불러오지 못했어요.');
    } finally {
      setLoadingMore(false);
    }
  };

  const shown = category === 'all' ? items : items.filter(i => i.category === category);

  return <div className="ctrl-page">
    <PageHeader title="활동 기록" description="광고주와 관련된 권한·담당자·계약(승인)·공유 자료·연동 변경을 한 타임라인에서 확인합니다." />
    <div className="ctrl-toolbar">
      {advertisers.length <= 1
        ? <b>{advertisers[0]?.name || '광고주 없음'}</b>
        : <select className="ctrl-select" value={advertiserId} aria-label="광고주" onChange={e => { setPicked(e.target.value); const a = advertisers.find(x => String(x.id) === e.target.value); if (a) setFilter(a.name); }}>
          {advertisers.map(a => <option value={String(a.id)} key={a.id}>{a.name}</option>)}
        </select>}
      <span className="ctrl-muted">서버에 저장된 기록이에요. 기록은 고치거나 지울 수 없어요.</span>
    </div>
    <ControlPanel title="광고주 활동 타임라인">
      <div className="ctrl-chip-row ctrl-activity-filters" role="group" aria-label="기록 종류">
        {FILTERS.map(f => <button type="button" key={f.key} data-no-action-modal className={`ctrl-chip${category === f.key ? ' active' : ''}`} onClick={() => setCategory(f.key)}>{f.label}</button>)}
      </div>
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-timeline ctrl-activity-timeline">
        {shown.map(e => <div key={e.id}>
          <time>{when(e.createdAt)}</time>
          <div>
            <b>{e.title}</b>
            {e.detail && <small>{e.detail}</small>}
            <small>처리: {e.actor}</small>
          </div>
          <span className="ctrl-activity-badges">
            <ControlStatus tone="info">{e.categoryLabel}</ControlStatus>
            {e.result === 'fail' && <ControlStatus tone="danger">실패</ControlStatus>}
          </span>
        </div>)}
      </div>
      {loading && <ControlEmpty>불러오는 중...</ControlEmpty>}
      {!loading && !error && !shown.length && <ControlEmpty>{items.length ? '이 종류의 기록이 없어요.' : '아직 기록된 활동이 없어요. 권한·담당자·계약·연동을 바꾸면 여기에 쌓여요.'}</ControlEmpty>}
      {nextBefore && !loading && <div className="ctrl-action-line"><button type="button" data-no-action-modal className="btn secondary" disabled={loadingMore} onClick={loadMore}>{loadingMore ? '불러오는 중...' : '더 보기'}</button></div>}
    </ControlPanel>
  </div>;
}
