import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { assetSyncState, ensureAssetSync, humanFileSize, loadAssets, type Asset } from '../utils/assetStore';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { assetSharesApi, type AssetShare } from './assetSharesApi';

const TYPE_LABEL: Record<string, string> = { image: '이미지', video: '영상', document: '문서', creative: '소재', template: '템플릿', brand: '브랜드', reference: '레퍼런스', other: '기타' };
function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
function day(value: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
}

/** 광고주 > 공유 자료: 서버 저장. 직원은 자산 보관함에서 공유·해제, 광고주 포털 계정은 자기 광고주 자료를 보고 내려받아요. */
export function AdvertiserSharedMaterialsPanel() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => advertiserList.filter(a => a.id !== 'default').sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue, setFilter } = useAdvertiserFilter();
  const fromTop = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [picked, setPicked] = useState('');
  const advertiserId = fromTop ? String(fromTop.id) : (picked || (advertisers[0] ? String(advertisers[0].id) : ''));

  const [shares, setShares] = useState<AssetShare[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [isAdvertiser, setIsAdvertiser] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [libraryReady, setLibraryReady] = useState(false);

  const load = useCallback(async (id: string) => {
    setShares([]); setError('');
    if (!id) return;
    setLoading(true);
    try {
      const r = await assetSharesApi.list(id);
      setShares(r.items || []); setCanManage(!!r.canManage); setIsAdvertiser(!!r.isAdvertiser);
    } catch (e) {
      setError(errorText(e, '공유 자료를 불러오지 못했어요.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(advertiserId); }, [advertiserId, load]);

  // 공유할 자료 목록은 서버 자산 보관함에서(직원만).
  useEffect(() => {
    if (!canManage) return;
    let alive = true;
    const refresh = () => { if (alive) { setAssets(loadAssets()); setLibraryReady(assetSyncState() === 'server'); } };
    void ensureAssetSync().then(refresh);
    window.addEventListener('howtom:assets-changed', refresh);
    return () => { alive = false; window.removeEventListener('howtom:assets-changed', refresh); };
  }, [canManage]);

  const sharedIds = new Set(shares.map(s => s.assetId));
  const q = query.trim().toLowerCase();
  const candidates = assets
    .filter(a => !a.advertiserId || String(a.advertiserId) === advertiserId)
    .filter(a => !q || a.name.toLowerCase().includes(q) || (a.tags || []).some(t => t.toLowerCase().includes(q)))
    .slice(0, 80);

  const share = async (asset: Asset) => {
    setBusy(asset.assetId); setError('');
    try {
      const row = await assetSharesApi.share(advertiserId, asset.assetId);
      setShares(prev => prev.some(s => s.shareId === row.shareId) ? prev : [row, ...prev]);
    } catch (e) { setError(errorText(e, '공유하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const unshare = async (row: AssetShare) => {
    setBusy(row.shareId); setError('');
    try { await assetSharesApi.unshare(row.shareId); setShares(prev => prev.filter(s => s.shareId !== row.shareId)); }
    catch (e) { setError(errorText(e, '공유를 해제하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const download = async (row: AssetShare) => {
    setBusy(row.shareId); setError('');
    try { await assetSharesApi.download(row); }
    catch (e) { setError(errorText(e, '파일을 받지 못했어요.')); }
    finally { setBusy(''); }
  };

  const list = <div className="ctrl-list">
    {shares.map(s => <div className="ctrl-list-row" key={s.shareId}>
      <div>
        <b>{s.name}</b>
        <small>{[TYPE_LABEL[s.assetType] || s.assetType, s.documentType, s.hasFile ? humanFileSize(s.fileSize ?? undefined) : '', day(s.createdAt), !isAdvertiser && s.sharedByName ? `공유 ${s.sharedByName}` : ''].filter(Boolean).join(' · ')}</small>
        {s.description && <small>{s.description}</small>}
      </div>
      {s.missing && <ControlStatus tone="warning">보관함에서 지워짐</ControlStatus>}
      <div className="ctrl-row-actions">
        {s.hasFile && !s.missing && <button type="button" className="btn secondary" data-no-action-modal disabled={busy === s.shareId} onClick={() => void download(s)}><Download size={14} /> 받기</button>}
        {canManage && <button type="button" className="icon-btn danger" aria-label="공유 해제" disabled={busy === s.shareId} onClick={() => void unshare(s)}><X size={15} /></button>}
      </div>
    </div>)}
    {loading && <ControlEmpty>불러오는 중...</ControlEmpty>}
    {!loading && !error && !shares.length && <ControlEmpty>{isAdvertiser ? '아직 공유받은 자료가 없어요.' : '공유 중인 자료가 없습니다.'}</ControlEmpty>}
  </div>;

  return <div className="ctrl-page">
    <PageHeader title="공유 자료" description={isAdvertiser ? '담당 매니저가 공유한 보고서·소재·문서를 보고 내려받을 수 있어요.' : '자산 보관함의 자료를 복제하지 않고 광고주에게 공유합니다.'} />
    <div className="ctrl-toolbar">
      {advertisers.length <= 1
        ? <b>{advertisers[0]?.name || '광고주 없음'}</b>
        : <select className="ctrl-select" value={advertiserId} aria-label="광고주" onChange={e => { setPicked(e.target.value); const a = advertisers.find(x => String(x.id) === e.target.value); if (a) setFilter(a.name); }}>
          {advertisers.map(a => <option value={String(a.id)} key={a.id}>{a.name}</option>)}
        </select>}
      {!isAdvertiser && <span className="ctrl-muted">서버에 저장돼서 이 광고주의 포털 계정에도 같은 목록이 보여요.</span>}
    </div>
    {error && <div className="ctrl-form-error">{error}</div>}
    {canManage
      ? <div className="ctrl-grid-2">
        <ControlPanel title="현재 공유 자료" description="공유·해제는 활동 기록에 남아요.">{list}</ControlPanel>
        <ControlPanel title="자산에서 공유 추가" description="자산 보관함에 서버로 저장된 자료만 공유할 수 있어요.">
          <div className="ctrl-inline-form"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="자료 이름·태그 찾기" aria-label="자료 찾기" /></div>
          <div className="ctrl-list ctrl-scroll-list">
            {candidates.map(a => <div className="ctrl-list-row" key={a.assetId}>
              <div><b>{a.name}</b><small>{TYPE_LABEL[a.assetType] || a.assetType} · {a.advertiserName || '공통'}</small></div>
              <button type="button" className="btn secondary" data-no-action-modal disabled={!libraryReady || sharedIds.has(a.assetId) || busy === a.assetId} onClick={() => void share(a)}>{sharedIds.has(a.assetId) ? '공유 중' : '공유'}</button>
            </div>)}
            {!candidates.length && <ControlEmpty>{libraryReady ? '공유할 수 있는 자료가 없습니다.' : '자산 보관함을 서버에서 불러오는 중이에요.'}</ControlEmpty>}
          </div>
        </ControlPanel>
      </div>
      : <ControlPanel title={isAdvertiser ? '공유받은 자료' : '현재 공유 자료'}>{list}</ControlPanel>}
  </div>;
}
