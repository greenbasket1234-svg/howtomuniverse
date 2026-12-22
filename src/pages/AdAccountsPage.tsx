import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, KeyRound, Plus, RefreshCw, Search, X, Sparkles } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { CHANNELS, Channel, type StoreLink } from '../data/advertisers';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { apiFetch } from '../hooks/useApi';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { MediaLogo, resolveMediaKey } from '../components/MediaLogo';
import { linkView } from '../utils/linkStatus';

const CHANNEL_META: Record<Channel, { label: string; color: string; abbr: string; implemented: boolean }> = {
  Meta:   { label: 'Meta Marketing API',  color: '#2563eb', abbr: 'M', implemented: true },
  네이버: { label: '네이버 검색광고',     color: '#16a34a', abbr: 'N', implemented: true },
  구글:   { label: '구글 광고 (Google Ads)', color: '#ef4444', abbr: 'G', implemented: true },
  당근:   { label: '당근 광고',            color: '#f97316', abbr: '당', implemented: false },
  틱톡:   { label: 'TikTok Ads',           color: '#111827', abbr: 'T', implemented: false },
  카카오: { label: '카카오모먼트',          color: '#eab308', abbr: 'K', implemented: true },
};

const CH_KEY_MAP: Record<Channel, string> = {
  Meta: 'meta', 네이버: 'naver', 구글: 'google',
  당근: 'daangn', 틱톡: 'tiktok', 카카오: 'kakao',
};

export function AdAccountsPage() {
  const [advertisers, , reload] = useAdvertisers();
  const { filterValue, setFilter } = useAdvertiserFilter();
  const [query,          setQuery]          = useState('');
  const [selectedId,     setSelectedId]     = useState(() => advertisers[0]?.id ?? '');
  // existing: Meta 계정을 '추가'할 때 이미 연결된 계정들(이 목록 뒤에 새 계정을 붙여 저장합니다)
  const [connectTarget,  setConnectTarget]  = useState<{ channel: Channel; adId: string; existing?: string[] } | null>(null);
  const [metaAccounts,   setMetaAccounts]   = useState<{id:string;name:string;account_id:string}[]>([]);
  const [metaSelected,   setMetaSelected]   = useState('');
  const [metaLoading,    setMetaLoading]    = useState(false);
  const [metaError,      setMetaError]      = useState('');
  const [naverForm,      setNaverForm]      = useState({ customerId: '', apiKey: '', secretKey: '' });
  const [naverSaving,    setNaverSaving]    = useState(false);
  const [gfaModalOpen,   setGfaModalOpen]   = useState<string|null>(null); // advertiserId
  const [gfaForm,        setGfaForm]        = useState({ customerId: '', accessToken: '', refreshToken: '' });
  const [gfaSaving,      setGfaSaving]      = useState(false);
  const [toast,          setToast]          = useState('');
  const [errorToast,     setErrorToast]     = useState('');
  // 연결 창 안에 남겨 두는 실패 이유. 창을 닫지 않고 바로 고쳐 다시 시도할 수 있게 합니다.
  const [connectError,   setConnectError]   = useState('');
  const [storeError,     setStoreError]     = useState<{ adId: string; channel: string; message: string } | null>(null);
  const [syncing,        setSyncing]        = useState('');
  // 카카오모먼트: 하우투엠 카카오계정으로 한 번 로그인(회사 공용) → 광고주별로 광고계정 선택
  const [kakaoStatus,    setKakaoStatus]    = useState<{configured:boolean;missing:string[];connected:boolean;connectedAt:string|null;lastError:string|null;redirectUri:string}|null>(null);
  const [kakaoLoggingIn, setKakaoLoggingIn] = useState(false);
  const [autoSyncStatus, setAutoSyncStatus] = useState<{enabled:boolean;hoursKst:number[];lastRunAt:string|null;lastResult:{total:number;success:number;failed:number}|null}|null>(null);

  // 카페24 연동 상태
  const [cafe24Form,     setCafe24Form]     = useState({ mallId: '', clientId: '', clientSecret: '' });
  const [cafe24Saving,   setCafe24Saving]   = useState(false);
  const [cafe24Testing,  setCafe24Testing]  = useState(false);
  // 네이버 스마트스토어 연동 상태
  const [storeForm,      setStoreForm]      = useState({ clientId: '', clientSecret: '' });
  const [storeSaving,    setStoreSaving]    = useState(false);
  const [storeTesting,   setStoreTesting]   = useState(false);
  useEffect(() => {
    const load = () => apiFetch<typeof autoSyncStatus>('/integrations/auto-sync-status').then(setAutoSyncStatus).catch(() => {});
    load();
    // 자동 동기화는 하루에 2번(9시, 18시) 실행되는데, 예전에는 페이지를 열 때 딱 한 번만
    // 조회해서 그 뒤로는 뒤에서 실제로 실행되고 갱신돼도 화면에는 절대 반영되지 않는 문제가
    // 있었습니다("실행은 되는데 기록만 안 남아있어"). 1분마다 다시 불러오고, 다른 탭에 있다가
    // 이 페이지로 돌아왔을 때도 즉시 최신값을 반영합니다.
    const interval = setInterval(load, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  const filtered = useMemo(
    () => advertisers.filter(a => a.name.includes(query.trim()) && matchesAdvertiserFilter(a.name, filterValue)),
    [advertisers, query, filterValue],
  );

  useEffect(() => {
    if (!filterValue.trim()) return;
    const match = advertisers.find(a => matchesAdvertiserFilter(a.name, filterValue));
    if (match) setSelectedId(match.id);
  }, [filterValue, advertisers]);

  // 광고주 목록 > 연동 채널 > '연동하기'로 들어오면(?advertiser=...&channel=...) 그 광고주를
  // 선택하고, 연결 가능한 매체면 연결 창을 바로 엽니다. 한 번 반영한 뒤에는 주소에서 지웁니다.
  const [searchParams, setSearchParams] = useSearchParams();
  const appliedLinkRef = useRef(false);
  useEffect(() => {
    if (appliedLinkRef.current) return;
    const adId = searchParams.get('advertiser');
    if (!adId) return;
    const target = advertisers.find(a => a.id === adId);
    if (!target) return; // 광고주 목록을 아직 불러오는 중
    appliedLinkRef.current = true;
    // 상단 광고주 선택도 그 광고주로 맞춰야 왼쪽 목록과 오른쪽 상세가 같은 광고주를 가리킵니다.
    if (filterValue && !matchesAdvertiserFilter(target.name, filterValue)) setFilter(target.name);
    setSelectedId(target.id);
    const channel = searchParams.get('channel') as Channel | null;
    const link = channel ? target.links.find(l => l.channel === channel) : undefined;
    if (channel && CHANNEL_META[channel]?.implemented && link?.status !== '연결됨') openConnect(channel, target.id);
    setSearchParams({}, { replace: true });
  }, [advertisers, searchParams, setSearchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  // 카카오 비즈니스 로그인을 마치면 서버가 ?kakao=connected 또는 ?kakao_error=...로 이 화면에 돌려보냅니다.
  useEffect(() => {
    const ok = searchParams.get('kakao');
    const err = searchParams.get('kakao_error');
    if (!ok && !err) return;
    if (ok === 'connected') { setToast('하우투엠 카카오계정이 연결됐어요. 광고주별로 카카오 광고계정을 선택해 주세요.'); setTimeout(() => setToast(''), 4000); }
    else if (err) { setToast(`카카오 연결 실패: ${err}`); setTimeout(() => setToast(''), 6000); }
    const next = new URLSearchParams(searchParams); next.delete('kakao'); next.delete('kakao_error');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const loadKakaoStatus = () => apiFetch<NonNullable<typeof kakaoStatus>>('/integrations/kakao-moment/status').then(setKakaoStatus).catch(() => setKakaoStatus(null));
  const startKakaoLogin = async () => {
    setKakaoLoggingIn(true);
    try {
      const { url } = await apiFetch<{ url: string }>('/integrations/kakao-moment/authorize-url', { method: 'POST', body: '{}' });
      window.location.href = url;
    } catch (error) {
      showToast(error instanceof Error ? error.message : '카카오 로그인 주소를 만들지 못했습니다.');
      setKakaoLoggingIn(false);
    }
  };

  const selected = advertisers.find(a => a.id === selectedId) ?? advertisers[0];

  const showToast = (msg: string) => { setErrorToast(''); setToast(msg); setTimeout(() => setToast(''), 2600); };
  // 실패 안내는 읽기 전에 사라지지 않게, 닫거나 다음 결과가 나올 때까지 둡니다.
  const showError = (msg: string) => { setToast(''); setErrorToast(msg); };
  const errorText = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

  // 응답 코드가 없는 오류는 매체가 거절한 것이 아니라, 수집이 5분을 넘는 등으로 화면 연결만 끊긴 경우입니다(서버는 보통 계속 수집합니다).
  const lostResponse = (label: string) => { setErrorToast(''); setToast(`${label} 데이터가 많아 결과를 기다리다 화면 연결이 끊겼어요. 데이터 수집 현황에서 결과를 확인해 주세요.`); };
  const stillRunning = (error: unknown) => typeof (error as { status?: unknown } | null)?.status !== 'number';

  /**
   * 저장이 끝나면(서버가 매체 접속까지 확인) 바로 연결된 것으로 보여 주고, 첫 수집은 이어서 진행합니다.
   * 저장이 거절되면 그대로 던져서 '연동되지 않음'으로 보여 줍니다.
   */
  const saveAndSync = async (adId: string, account: Record<string, unknown>, syncPath: string, syncBody: Record<string, unknown>, label: string, doneMessage: string) => {
    await apiFetch(`/advertisers/${encodeURIComponent(adId)}`, { method: 'PATCH', body: JSON.stringify({ accounts: [account] }) });
    await reload();
    setConnectTarget(null);
    setErrorToast('');
    setToast(`${label} 계정이 연결됐어요. 최근 데이터를 가져오는 중이에요. 데이터가 많으면 몇 분 걸려요.`);
    void (async () => {
      try {
        await apiFetch(syncPath, { method: 'POST', body: JSON.stringify({ advertiserId: adId, ...syncBody }) });
        showToast(doneMessage);
      } catch (error) {
        if (stillRunning(error)) lostResponse(label);
        else showError(`${label} 계정은 연결됐지만 데이터를 아직 가져오지 못했어요. ${errorText(error, '잠시 뒤 동기화를 눌러 주세요.')}`);
      }
      await reload();
    })();
  };

  const openConnect = (channel: Channel, adId: string, existing?: string[]) => {
    setConnectTarget({ channel, adId, existing: existing?.length ? existing : undefined }); setMetaAccounts([]); setMetaSelected(''); setMetaError(''); setConnectError('');
    setNaverForm({ customerId: '', apiKey: '', secretKey: '' });
    if (channel === '카카오') { setKakaoStatus(null); loadKakaoStatus(); }
  };

  // Meta와 구글은 둘 다 서버에 보관된 대행사 자격증명으로 하위 광고계정 목록을 불러와 선택합니다.
  const loadMetaAccounts = async () => {
    const isGoogle = connectTarget?.channel === '구글';
    const isKakao = connectTarget?.channel === '카카오';
    const label = isGoogle ? '구글 광고' : isKakao ? '카카오모먼트' : 'Meta';
    setMetaLoading(true); setMetaError('');
    try {
      const result = await apiFetch<{ accounts: { id: string; name: string; account_id: string }[] }>(isGoogle ? '/integrations/google/accounts' : isKakao ? '/integrations/kakao-moment/accounts' : '/integrations/meta/accounts');
      setMetaAccounts(result.accounts || []);
      if (!(result.accounts || []).length) setMetaError(isKakao ? '하우투엠 카카오계정이 멤버로 있는 카카오모먼트 광고계정이 없습니다. 광고계정에 멤버로 초대받은 뒤 다시 불러와 주세요.' : `${label} 관리자 계정 아래에 연결된 광고계정이 없습니다.`);
    } catch (error) { setMetaError(error instanceof Error ? error.message : `${label} 계정 목록을 불러오지 못했습니다.`); }
    setMetaLoading(false);
  };

  /** 계정을 선택해 실제로 저장하고, 곧바로 최근 데이터를 동기화합니다. */
  const [metaConnecting, setMetaConnecting] = useState(false);
  const connect = async () => {
    if (!connectTarget) { showToast('연결 대상 정보가 없습니다. 창을 닫고 다시 열어주세요.'); return; }
    if (!metaSelected) { showToast('광고계정을 먼저 선택해주세요.'); return; }
    const { channel, adId, existing } = connectTarget;
    const channelKey = CH_KEY_MAP[channel];
    const picked = metaAccounts.find(a => a.account_id === metaSelected);
    // Meta 계정 추가: 이미 연결된 계정 뒤에 붙여 목록 전체를 저장합니다(첫 계정은 그대로 대표 계정).
    const adding = channelKey === 'meta' && !!existing?.length;
    setMetaConnecting(true); setConnectError('');
    try {
      await saveAndSync(adId, adding
        ? { channel: channelKey, status: 'connected', account_ids: [...existing!, metaSelected] }
        : { channel: channelKey, status: 'connected', account_id: metaSelected }, '/integrations/sync', { channel: channelKey }, channel, adding
        ? `${picked?.name ?? metaSelected} 계정을 추가했어요. 최근 90일 성과를 계정 ${existing!.length + 1}개 합계로 다시 받았어요.`
        : `${picked?.name ?? metaSelected} 계정이 연결되고 최근 데이터가 동기화되었습니다.`);
    } catch (error) {
      setConnectError(errorText(error, '계정이 연동되지 않았어요. 잠시 뒤 다시 시도해 주세요.'));
    } finally {
      setMetaConnecting(false);
    }
  };

  /** 네이버는 광고주마다 CUSTOMER_ID/API Key/Secret Key가 전부 다르므로, 직접 입력받아 저장합니다. */
  /** 네이버 GFA(DA): 대행사 발급 OAuth 2.0 토큰으로 연결합니다 */
  const connectGfa = async () => {
    if (!gfaModalOpen) return;
    const { customerId, accessToken, refreshToken } = gfaForm;
    if (!customerId.trim() || !accessToken.trim()) { showToast('광고주 ID와 Access Token을 입력해주세요.'); return; }
    setGfaSaving(true);
    try {
      await apiFetch(`/advertisers/${encodeURIComponent(gfaModalOpen)}`, {
        method: 'PATCH',
        body: JSON.stringify({ accounts: [{ channel: 'naver_gfa', status: 'connected', account_id: customerId.trim(), api_key: accessToken.trim(), secret_key: refreshToken.trim() }] }),
      });
      await reload();
      showToast('네이버 GFA 정보를 저장했어요. GFA 데이터 수집은 아직 준비 중이라 연동 상태는 미연동으로 보여요.');
      setGfaModalOpen(null);
      setGfaForm({ customerId: '', accessToken: '', refreshToken: '' });
    } catch (e) { showError(errorText(e, 'GFA 정보를 저장하지 못했어요.')); }
    finally { setGfaSaving(false); }
  };

  const connectNaver = async () => {
    if (!connectTarget) return;
    const { adId } = connectTarget;
    const { customerId, apiKey, secretKey } = naverForm;
    if (!customerId.trim() || !apiKey.trim() || !secretKey.trim()) { setConnectError('CUSTOMER_ID, API Key, Secret Key를 모두 입력해 주세요.'); return; }
    setNaverSaving(true); setConnectError('');
    try {
      await saveAndSync(adId, { channel: 'naver', status: 'connected', account_id: customerId.trim(), api_key: apiKey.trim(), secret_key: secretKey.trim() }, '/integrations/sync', { channel: 'naver' }, '네이버', '네이버 계정이 연결되고 최근 데이터가 동기화되었습니다.');
    } catch (error) {
      setConnectError(errorText(error, '네이버 계정이 연동되지 않았어요. 잠시 뒤 다시 시도해 주세요.'));
    } finally {
      setNaverSaving(false);
    }
  };

  /** 카페24: mall_id + client_id + client_secret → OAuth client_credentials */
  const connectCafe24 = async (adId: string) => {
    const { mallId, clientId, clientSecret } = cafe24Form;
    if (!mallId.trim() || !clientId.trim() || !clientSecret.trim()) { showToast('쇼핑몰 ID, Client ID, Client Secret을 모두 입력해주세요.'); return; }
    setCafe24Saving(true); setStoreError(null);
    try {
      await saveAndSync(adId, { channel: 'cafe24', status: 'connected', account_id: mallId.trim(), api_key: clientId.trim(), secret_key: clientSecret.trim() }, '/integrations/sync-cafe24', {}, '카페24', '카페24 계정이 연결되고 주문 데이터가 동기화되었습니다.');
    } catch (e) { setStoreError({ adId, channel: 'cafe24', message: errorText(e, '카페24 계정이 연동되지 않았어요. 잠시 뒤 다시 시도해 주세요.') }); }
    finally { setCafe24Saving(false); }
  };

  const testCafe24 = async () => {
    const { mallId, clientId, clientSecret } = cafe24Form;
    if (!mallId.trim() || !clientId.trim() || !clientSecret.trim()) { showToast('쇼핑몰 ID, Client ID, Client Secret을 모두 입력해주세요.'); return; }
    setCafe24Testing(true);
    try {
      const r = await apiFetch<{ok:boolean;mallName:string}>('/integrations/cafe24/test', { method:'POST', body: JSON.stringify({ mallId: mallId.trim(), clientId: clientId.trim(), clientSecret: clientSecret.trim() }) });
      showToast(`✅ 카페24 연결 성공! (${r.mallName})`);
    } catch (e) { showError(errorText(e, '연결 테스트에 실패했어요.')); }
    finally { setCafe24Testing(false); }
  };

  /** 네이버 스마트스토어: application_id + application_secret */
  const connectNaverStore = async (adId: string) => {
    const { clientId, clientSecret } = storeForm;
    if (!clientId.trim() || !clientSecret.trim()) { showToast('Application ID와 Secret Key를 모두 입력해주세요.'); return; }
    setStoreSaving(true); setStoreError(null);
    try {
      await saveAndSync(adId, { channel: 'naver_store', status: 'connected', account_id: clientId.trim(), api_key: clientId.trim(), secret_key: clientSecret.trim() }, '/integrations/sync-naver-store', {}, '네이버 스마트스토어', '네이버 스마트스토어가 연결되고 주문 데이터가 동기화되었습니다.');
    } catch (e) { setStoreError({ adId, channel: 'naver_store', message: errorText(e, '네이버 스마트스토어 계정이 연동되지 않았어요. 잠시 뒤 다시 시도해 주세요.') }); }
    finally { setStoreSaving(false); }
  };

  const testNaverStore = async () => {
    const { clientId, clientSecret } = storeForm;
    if (!clientId.trim() || !clientSecret.trim()) { showToast('Application ID와 Secret Key를 모두 입력해주세요.'); return; }
    setStoreTesting(true);
    try {
      const r = await apiFetch<{ok:boolean;sellerName:string}>('/integrations/naver-store/test', { method:'POST', body: JSON.stringify({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }) });
      showToast(`✅ 스마트스토어 연결 성공! (${r.sellerName})`);
    } catch (e) { showError(errorText(e, '연결 테스트에 실패했어요.')); }
    finally { setStoreTesting(false); }
  };

  const [syncDaysByChannel,setSyncDaysByChannel]=useState<Record<string,number>>({});
  const sync = async (channel: Channel) => {
    if (!selected) return;
    setSyncing(channel);
    try {
      const result = await apiFetch<{ ok: boolean; count?: number; background?: boolean; message?: string }>('/integrations/sync', {
        method: 'POST', body: JSON.stringify({ advertiserId: selected.id, channel: CH_KEY_MAP[channel], days: syncDaysByChannel[channel] ?? 90 }),
      });
      if (result.background) showToast(result.message ?? '수집을 백그라운드에서 시작했습니다. 데이터 수집 현황에서 확인하세요.');
      else showToast(`${channel} 동기화 완료 · ${result.count}일치 데이터`);
      await reload();
    } catch (error) {
      await reload();
      if (stillRunning(error)) lostResponse(channel);
      else showError(`${channel} 동기화에 실패했어요. ${errorText(error, '')}`);
    }
    setSyncing('');
  };

  const [probingConversionReport, setProbingConversionReport] = useState(false);
  const probeNaverConversionReport = async () => {
    if (!selected) return;
    setProbingConversionReport(true);
    try {
      const result = await apiFetch<{ ok: boolean; message: string; sampleRowCount: number }>('/integrations/naver-conversion-report-probe', {
        method: 'POST', body: JSON.stringify({ advertiserId: selected.id }),
      });
      showToast(`${result.message} (${result.sampleRowCount}행)`);
    } catch (error) {
      showError(errorText(error, '리포트 확인에 실패했습니다.'));
    }
    setProbingConversionReport(false);
  };

  /** 광고계정이 여러 개인 Meta에서 한 계정만 뺍니다. 남은 계정으로 최근 90일 합계를 다시 받습니다. */
  const removeMetaAccount = async (ids: string[], removeId: string) => {
    if (!selected) return;
    const rest = ids.filter(id => id !== removeId);
    if (!rest.length) { await disconnect('Meta'); return; }
    if (!confirm(`광고계정 ${removeId}를 이 광고주에서 뺄까요? 남은 계정으로 최근 90일 성과를 다시 받아요.`)) return;
    setSyncing('Meta');
    try {
      await apiFetch(`/advertisers/${encodeURIComponent(selected.id)}`, { method: 'PATCH', body: JSON.stringify({ accounts: [{ channel: 'meta', status: 'connected', account_ids: rest }] }) });
      await apiFetch('/integrations/sync', { method: 'POST', body: JSON.stringify({ advertiserId: selected.id, channel: 'meta', days: 90 }) });
      await reload();
      showToast(`광고계정 ${removeId}를 뺐어요. 90일보다 오래된 날짜는 '동기화'에서 더 긴 기간을 골라 다시 받아 주세요.`);
    } catch (error) { showError(errorText(error, '계정을 빼지 못했습니다.')); }
    setSyncing('');
  };

  const disconnect = async (channel: Channel) => {
    if (!selected) return;
    if (!confirm('연결을 해제할까요?')) return;
    const channelKey = CH_KEY_MAP[channel];
    try {
      await apiFetch(`/advertisers/${encodeURIComponent(selected.id)}`, { method: 'PATCH', body: JSON.stringify({ accounts: [{ channel: channelKey, _remove: true }] }) });
      await reload();
      showToast(`${channel} 연결이 해제되었습니다.`);
    } catch (error) { showError(errorText(error, '연결 해제에 실패했습니다.')); }
  };

  return (
    <>
      <PageHeader
        title="광고계정 연동"
        description="매체별 광고계정과 브랜드를 연결하고 API 동기화 상태를 관리합니다."
        action={<Link className="btn primary" to="/advertisers"><Plus size={15} /> 광고주 등록</Link>}
      />

      {autoSyncStatus && (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', marginBottom: 16, background: autoSyncStatus.enabled ? '#f0fdf4' : '#fef2f2', borderColor: autoSyncStatus.enabled ? '#bbf7d0' : '#fecaca' }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: autoSyncStatus.enabled ? '#16a34a' : '#dc2626', flexShrink: 0 }} />
          <div style={{ fontSize: 13.5 }}>
            {autoSyncStatus.enabled ? (
              <>
                <b>자동 동기화 켜짐</b> · 매일 한국시간 {autoSyncStatus.hoursKst.join(', ')}시에 연결된 모든 매체를 자동으로 동기화합니다.
                {autoSyncStatus.lastRunAt ? (
                  <> · 마지막 실행: {new Date(autoSyncStatus.lastRunAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    {autoSyncStatus.lastResult && ` (성공 ${autoSyncStatus.lastResult.success}개 / 실패 ${autoSyncStatus.lastResult.failed}개)`}
                  </>
                ) : ' · 아직 실행 이력이 없습니다(다음 예약 시각에 실행됩니다).'}
              </>
            ) : <><b>자동 동기화 꺼짐</b> · DATABASE_URL이 설정되지 않아 자동 동기화를 사용할 수 없습니다.</>}
          </div>
        </div>
      )}

      <div className="account-layout">
        {/* 광고주 목록 */}
        <aside className="card account-advertiser-list">
          <div className="account-search">
            <Search size={15} />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="광고주 검색" />
          </div>
          {filtered.map(a => (
            <button
              key={a.id}
              className={selected?.id === a.id ? 'active' : ''}
              onClick={() => setSelectedId(a.id)}
            >
              <span style={{ background: a.color }}>{a.initial}</span>
              <div>
                <b>{a.name}</b>
                <small>{a.links.filter(l => l.status === '연결됨').length}개 채널 연동</small>
              </div>
            </button>
          ))}
        </aside>

        {/* 채널별 연동 카드 */}
        <main className="account-main">
          {toast && <div className="save-toast"><CheckCircle2 size={16} />{toast}</div>}
          {errorToast && (
            <div className="save-toast error" role="alert">
              <AlertTriangle size={16} /><span>{errorToast}</span>
              <button type="button" className="icon-btn" aria-label="닫기" onClick={() => setErrorToast('')}><X size={14} /></button>
            </div>
          )}

          {selected && CHANNELS.map(channel => {
            const link = selected.links.find(l => l.channel === channel)!;
            const meta = CHANNEL_META[channel];
            const view = linkView(link);
            const gfaCard = channel === '네이버' ? (
              <section key="naver-gfa" className="card account-channel-card" style={{marginTop:0}}>
                <div className="account-channel-head">
                  <div className="account-channel-title">
                    <span style={{position:'relative',display:'inline-flex'}}><MediaLogo name="naver" size={36} style={{ borderRadius: 10 }} /><b style={{position:'absolute',right:-6,bottom:-4,fontSize:9,fontWeight:800,background:'#0f172a',color:'#fff',borderRadius:5,padding:'1px 4px'}}>GFA</b></span>
                    <div>
                      <h3>네이버 GFA(DA) 연동</h3>
                      <p>네이버 성과형 디스플레이 광고 · 배너·네이티브·동영상</p>
                    </div>
                  </div>
                  <span className="status-pill warning">미연동</span>
                </div>
                <div className="account-empty-connect">
                  <p style={{fontSize:12,color:'#64748b',marginBottom:8}}>
                    네이버 GFA API는 공식 파트너 대행사 계정을 통해서만 OAuth 2.0 발급이 가능합니다.
                    대행사 측에 API 연동 협조 요청 후 진행해 주세요.
                  </p>
                  <button className="btn primary" onClick={()=>{setGfaModalOpen(selected.id);setGfaForm({customerId:'',accessToken:'',refreshToken:''});}}><KeyRound size={15}/> 연결 설정</button>
                </div>
              </section>
            ) : null;
            return (
              <>
              <section
                key={channel}
                className={`card account-channel-card ${view.tone === 'success' ? 'connected' : ''}`}
              >
                <div className="account-channel-head">
                  <div className="account-channel-title">
                    {resolveMediaKey(channel) ? <MediaLogo name={channel} size={36} style={{ borderRadius: 10 }} /> : <span className="account-channel-icon" style={{ background: meta.color }}>{meta.abbr}</span>}
                    <div>
                      <h3>{meta.label} 연동</h3>
                      <p>{view.error
                        ? '계정은 등록돼 있지만 데이터를 가져오지 못하고 있어요.'
                        : link.status === '연결됨'
                        ? `연결 성공 — ${link.accountName ?? '광고계정'}`
                        : '연결된 광고계정이 없습니다.'}
                      </p>
                    </div>
                  </div>
                  <span className={`status-pill ${view.tone}`}>
                    {view.label}
                  </span>
                </div>

                {view.error && (
                  <div className="account-link-error" role="alert">
                    <AlertTriangle size={15} />
                    <span>{view.error}</span>
                    {channel === '네이버' && <button type="button" className="btn secondary sm" onClick={() => openConnect(channel, selected.id)}>키 다시 입력</button>}
                  </div>
                )}
                {link.status === '연결됨' ? (
                  <div className="account-sync-box" style={CH_KEY_MAP[channel] === 'meta' ? { flexWrap: 'wrap' } : undefined}>
                    <div>
                      <b>동기화 상태</b>
                      <p>
                        <span className={`status-pill ${view.error ? 'neutral' : 'success'}`}>{selected.name}</span>
                        {' '}{link.accountId} · {view.error ? '마지막 시도' : '마지막 동기화'} {link.lastSync ?? '-'}
                      </p>
                    </div>
                    <div className="account-sync-actions">
                      <select value={syncDaysByChannel[channel]??90} onChange={e=>setSyncDaysByChannel(prev=>({...prev,[channel]:Number(e.target.value)}))} title="수집 기간" style={{marginRight:6}}>
                        <option value={1}>오늘</option>
                        <option value={0}>어제</option>
                        <option value={3}>최근 3일</option>
                        <option value={7}>최근 7일</option>
                        <option value={14}>최근 14일</option>
                        <option value={30}>최근 30일</option>
                        <option value={60}>최근 60일</option>
                        <option value={90}>최근 90일</option>
                        <option value={180}>최근 6개월</option>
                        <option value={396}>최근 13개월</option>
                        <option value={730}>최근 24개월</option>
                      </select>
                      <button className="btn secondary" onClick={() => sync(channel)} disabled={syncing === channel}>
                        <RefreshCw size={14} className={syncing === channel ? 'is-spinning' : ''} />
                        {syncing === channel ? '동기화 중' : '동기화'}
                      </button>
                      {CH_KEY_MAP[channel] === 'naver' && (
                        <button className="btn secondary" onClick={probeNaverConversionReport} disabled={probingConversionReport} title="전환 유형별 상세 리포트가 실제로 어떤 데이터를 주는지 Railway 로그로 확인합니다(저장 안 함, 진단용).">
                          {probingConversionReport ? '확인 중...' : '전환 유형 리포트 확인'}
                        </button>
                      )}
                      <button className="btn danger" onClick={() => disconnect(channel)}>
                        연결 해제
                      </button>
                    </div>
                    {CH_KEY_MAP[channel] === 'meta' && (() => {
                      // Meta는 광고주 한 곳에 광고계정을 여러 개 붙일 수 있습니다(예: 서울우리아이치과). 성과는 모두 더해 보여 줍니다.
                      const ids = link.accountIds?.length ? link.accountIds : (link.accountId ? [link.accountId] : []);
                      return (
                        <div style={{ flexBasis: '100%', width: '100%', borderTop: '1px solid var(--border)', paddingTop: 10, display: 'grid', gap: 8 }}>
                          <div style={{ fontSize: 13, color: '#475569' }}>
                            연결된 광고계정 {ids.length}개{ids.length > 1 ? ' · 성과는 모든 계정을 더해서 보여 드려요' : ''}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {ids.map((id, i) => (
                              <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', border: '1px solid var(--border)', borderRadius: 999, padding: '4px 6px 4px 10px', fontSize: 13 }}>
                                {id}{i === 0 && ids.length > 1 ? ' (대표)' : ''}
                                {ids.length > 1 && (
                                  <button type="button" className="icon-btn" title="이 계정 빼기" aria-label={`광고계정 ${id} 빼기`} onClick={() => removeMetaAccount(ids, id)} disabled={syncing === channel} style={{ width: 22, height: 22 }}>
                                    <X size={13} />
                                  </button>
                                )}
                              </span>
                            ))}
                            <button type="button" className="btn secondary" style={{ padding: '4px 10px', fontSize: 13 }} onClick={() => openConnect(channel, selected.id, ids)} disabled={syncing === channel}>
                              + 광고계정 추가
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                    {CH_KEY_MAP[channel] === 'naver' && (syncDaysByChannel[channel] ?? 90) > 90 && (
                      <p style={{margin:'8px 0 0',fontSize:12,color:'#64748b'}}>
                        장기 수집은 계정·캠페인 성과를 선택 기간 전체로 저장합니다. 소재·키워드는 API 호출 폭증을 막기 위해 최근 90일만 백필하며, 일자별 재조회가 필요한 대형 계정은 최근 30일만 백필합니다. 기존에 저장된 과거 세부 데이터는 삭제하지 않습니다.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="account-empty-connect">
                    {meta.implemented ? (
                      <>
                        <p>{channel === '네이버' ? '광고주의 API 키를 입력해 연결하면' : `${channel === '구글' ? '구글 광고' : 'Meta'} 계정을 선택해 연결하면`} 즉시 최근 데이터가 동기화됩니다.</p>
                        <button className="btn primary" onClick={() => openConnect(channel, selected.id)}>
                          <KeyRound size={15} /> 연결 설정
                        </button>
                      </>
                    ) : (
                      <p className="muted">이 매체 커넥터는 아직 준비 중입니다. (Meta부터 순서대로 연결됩니다)</p>
                    )}
                  </div>
                )}
              </section>
              {gfaCard}
              </>
            );
          })}{/* /CHANNELS.map */}

          {selected && (() => {
            const STORE_META: Record<string, { label: string; color: string; abbr: string; desc: string }> = {
              cafe24:      { label: '카페24',              color: '#ef4444', abbr: 'C24', desc: 'mall_id + Client ID + Secret → 일별 주문·매출 동기화' },
              naver_store: { label: '네이버 스마트스토어', color: '#16a34a', abbr: 'NS',  desc: 'Application ID + Secret → 일별 주문·매출 동기화' },
            };
            const storeLinks: StoreLink[] = selected.storeLinks ?? [];

            const syncStore = async (channel: string) => {
              if (!selected) return;
              setSyncing(channel);
              try {
                const endpoint = channel === 'cafe24' ? '/integrations/sync-cafe24' : '/integrations/sync-naver-store';
                await apiFetch(endpoint, { method: 'POST', body: JSON.stringify({ advertiserId: selected.id, days: 90 }) });
                showToast('동기화가 완료됐습니다.');
                await reload();
              } catch (e) { showError(errorText(e, '동기화 실패')); }
              finally { setSyncing(''); }
            };

            const disconnectStore = async (channel: string) => {
              if (!confirm(`${STORE_META[channel]?.label} 연결을 해제할까요?`)) return;
              try {
                await apiFetch(`/advertisers/${encodeURIComponent(selected.id)}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ accounts: [{ channel, status: 'disconnected', account_id: '', api_key: '', secret_key: '' }] }),
                });
                showToast('연결을 해제했습니다.');
                await reload();
              } catch (e) { showError(errorText(e, '해제 실패')); }
            };

            return Object.entries(STORE_META).map(([ch, meta]) => {
              const link = storeLinks.find(l => l.channel === ch);
              const isConnected = link?.status === '연결됨';
              const isCafe24 = ch === 'cafe24';
              const view = linkView(link);

              return (
                <section key={ch} className={`card account-channel-card ${view.tone === 'success' ? 'connected' : ''}`}>
                  <div className="account-channel-head">
                    <div className="account-channel-title">
                      <span className="account-channel-icon" style={{ background: meta.color, fontSize: 11, fontWeight: 800 }}>{meta.abbr}</span>
                      <div>
                        <h3>{meta.label} 연동</h3>
                        <p>{view.error ? `데이터를 가져오지 못하고 있어요 — ${link?.accountId ?? ''}` : isConnected ? `연결됨 — ${link?.accountId ?? ''}` : meta.desc}</p>
                      </div>
                    </div>
                    <span className={`status-pill ${view.tone}`}>{view.label}</span>
                  </div>

                  {isConnected ? (
                    <div className="account-sync-box">
                      <div>
                        <b>동기화 상태</b>
                        <p>마지막 동기화 {link?.lastSync ?? '-'}{link?.rowCount ? ` · ${link.rowCount}건` : ''}</p>
                        {link?.lastError && <p style={{ color: '#dc2626', fontSize: 12, marginTop: 4 }}>오류: {link.lastError}</p>}
                      </div>
                      <div className="account-sync-actions">
                        <button className="btn secondary" onClick={() => syncStore(ch)} disabled={syncing === ch}>
                          <RefreshCw size={14} className={syncing === ch ? 'is-spinning' : ''} />
                          {syncing === ch ? '동기화 중' : '재동기화 (90일)'}
                        </button>
                        <button className="btn danger" onClick={() => disconnectStore(ch)}>연결 해제</button>
                      </div>
                    </div>
                  ) : (
                    <div className="account-empty-connect" style={{ display: 'block' }}>
                      {storeError?.adId === selected.id && storeError.channel === ch && <div className="account-link-error" role="alert" style={{ marginBottom: 10 }}><AlertTriangle size={15} /><span>{storeError.message}</span></div>}
                      {isCafe24 ? (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <label className="field-label" style={{ margin: 0 }}>쇼핑몰 ID (mall_id)
                              <input value={cafe24Form.mallId} onChange={e => setCafe24Form({ ...cafe24Form, mallId: e.target.value })} placeholder="예: mymall" />
                            </label>
                            <label className="field-label" style={{ margin: 0 }}>Client ID
                              <input value={cafe24Form.clientId} onChange={e => setCafe24Form({ ...cafe24Form, clientId: e.target.value })} placeholder="Cafe24 API 클라이언트 ID" />
                            </label>
                          </div>
                          <label className="field-label" style={{ marginBottom: 8 }}>Client Secret
                            <input type="password" value={cafe24Form.clientSecret} onChange={e => setCafe24Form({ ...cafe24Form, clientSecret: e.target.value })} placeholder="Client Secret" />
                          </label>
                          <div className="api-help" style={{ marginBottom: 10 }}>카페24 개발자센터(developers.cafe24.com)에서 앱 등록 후 발급받은 키를 입력하세요. 권한 범위: mall.read_order</div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button className="btn secondary" onClick={testCafe24} disabled={cafe24Testing}>{cafe24Testing ? '테스트 중...' : '연결 테스트'}</button>
                            <button className="btn primary" onClick={() => connectCafe24(selected.id)} disabled={cafe24Saving}>{cafe24Saving ? '연결 중...' : '연결 및 동기화'}</button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <label className="field-label" style={{ margin: 0 }}>Application ID
                              <input value={storeForm.clientId} onChange={e => setStoreForm({ ...storeForm, clientId: e.target.value })} placeholder="네이버 커머스 Application ID" />
                            </label>
                            <label className="field-label" style={{ margin: 0 }}>Application Secret
                              <input type="password" value={storeForm.clientSecret} onChange={e => setStoreForm({ ...storeForm, clientSecret: e.target.value })} placeholder="Application Secret" />
                            </label>
                          </div>
                          <div className="api-help" style={{ marginBottom: 10 }}>네이버 API 센터(apicenter.commerce.naver.com)에서 애플리케이션 등록 후 발급받은 키를 입력하세요.</div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button className="btn secondary" onClick={testNaverStore} disabled={storeTesting}>{storeTesting ? '테스트 중...' : '연결 테스트'}</button>
                            <button className="btn primary" onClick={() => connectNaverStore(selected.id)} disabled={storeSaving}>{storeSaving ? '연결 중...' : '연결 및 동기화'}</button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </section>
              );
            });
          })()}
        </main>
      </div>


      {/* GFA 연결 모달 */}
      {gfaModalOpen && (
        <div className="modal-backdrop" onClick={()=>setGfaModalOpen(null)}>
          <div className="modal-card" onClick={e=>e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h3>네이버 GFA(DA) 연결</h3>
                <p>공식 대행사를 통해 발급받은 OAuth 2.0 토큰을 입력합니다.</p>
              </div>
              <button className="icon-btn" onClick={()=>setGfaModalOpen(null)}><X size={18}/></button>
            </div>
            <label className="field-label">광고주 ID (Customer ID)<input value={gfaForm.customerId} onChange={e=>setGfaForm({...gfaForm,customerId:e.target.value})} placeholder="예: 123456"/></label>
            <label className="field-label" style={{marginTop:10}}>Access Token<input value={gfaForm.accessToken} onChange={e=>setGfaForm({...gfaForm,accessToken:e.target.value})} placeholder="대행사에서 발급받은 Access Token"/></label>
            <label className="field-label" style={{marginTop:10}}>Refresh Token (선택)<input type="password" value={gfaForm.refreshToken} onChange={e=>setGfaForm({...gfaForm,refreshToken:e.target.value})} placeholder="만료 시 자동 갱신용 (없으면 비워두세요)"/></label>
            <div className="api-help">입력값은 이 광고주 계정에만 암호화 저장되며 화면에 다시 표시되지 않습니다.</div>
            <div className="modal-actions">
              <button className="btn secondary" onClick={()=>setGfaModalOpen(null)}>취소</button>
              <button className="btn primary" onClick={connectGfa} disabled={gfaSaving}>{gfaSaving?'연결 중...':'연결 저장'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 연동 모달 */}
      {connectTarget && (
        <div className="modal-backdrop" onClick={() => setConnectTarget(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h3>{CHANNEL_META[connectTarget.channel].label} {connectTarget.existing?.length ? '광고계정 추가' : '연결'}</h3>
                <p>{connectTarget.channel === '네이버' ? '광고주에게 전달받은 CUSTOMER_ID / API Key / Secret Key를 입력합니다.' : '연결된 광고계정 목록을 불러와 선택합니다.'}</p>
              </div>
              <button className="icon-btn" onClick={() => setConnectTarget(null)}><X size={18} /></button>
            </div>
            {connectTarget.channel === '네이버' ? (
              <>
                <label className="field-label">CUSTOMER_ID<input value={naverForm.customerId} onChange={e => setNaverForm({ ...naverForm, customerId: e.target.value })} placeholder="예: 123456" /></label>
                <label className="field-label" style={{ marginTop: 10 }}>액세스라이선스 (API Key)<input value={naverForm.apiKey} onChange={e => setNaverForm({ ...naverForm, apiKey: e.target.value })} placeholder="0100000000..." /></label>
                <label className="field-label" style={{ marginTop: 10 }}>비밀키 (Secret Key)<input type="password" value={naverForm.secretKey} onChange={e => setNaverForm({ ...naverForm, secretKey: e.target.value })} placeholder="비밀키 입력" /></label>
                <div className="api-help">이 값들은 이 광고주 계정에만 저장되고, 화면에는 다시 표시되지 않습니다. 연결하면 즉시 최근 90일 데이터를 자동으로 가져옵니다.</div>
                {connectError && <div className="account-link-error" role="alert"><AlertTriangle size={15} /><span>{connectError}</span></div>}
                <div className="modal-actions">
                  <button className="btn secondary" onClick={() => setConnectTarget(null)}>취소</button>
                  <button className="btn primary" onClick={connectNaver} disabled={naverSaving}>{naverSaving ? '연결 확인 중...' : '연결 및 데이터 동기화'}</button>
                </div>
              </>
            ) : (
              <>
                {connectTarget.channel === '카카오' && (
                  <div className="api-help" style={{ marginTop: 0, marginBottom: 12 }}>
                    {!kakaoStatus ? '카카오 연결 상태를 확인하는 중...'
                      : !kakaoStatus.configured ? <>카카오 앱 설정이 아직 없습니다. 서버 환경변수 {kakaoStatus.missing.join(', ')}를 넣은 뒤 다시 열어 주세요.</>
                      : !kakaoStatus.connected ? (
                        <>
                          <div style={{ marginBottom: 8 }}>먼저 광고계정 멤버로 등록된 하우투엠 카카오계정으로 한 번 로그인해 주세요. 회사 전체가 이 로그인을 같이 씁니다.</div>
                          <button type="button" className="btn primary" onClick={startKakaoLogin} disabled={kakaoLoggingIn}>{kakaoLoggingIn ? '카카오로 이동 중...' : '카카오 비즈니스 로그인'}</button>
                        </>
                      ) : (
                        <>
                          하우투엠 카카오계정 연결됨{kakaoStatus.connectedAt ? ` (${new Date(kakaoStatus.connectedAt).toLocaleDateString('ko-KR')})` : ''}.
                          {kakaoStatus.lastError && <div style={{ color: '#b91c1c', marginTop: 4 }}>최근 오류: {kakaoStatus.lastError}</div>}
                          {' '}<button type="button" className="btn secondary" style={{ marginLeft: 6, padding: '2px 8px', fontSize: 12 }} onClick={startKakaoLogin} disabled={kakaoLoggingIn}>다시 로그인</button>
                        </>
                      )}
                  </div>
                )}
                <button type="button" className="btn secondary" onClick={loadMetaAccounts} disabled={metaLoading || (connectTarget.channel === '카카오' && !kakaoStatus?.connected)}>
                  <Sparkles size={14} /> {metaLoading ? '불러오는 중...' : '연결된 계정 불러오기'}
                </button>
                {metaError && <div className="final-form-meta-error">{metaError}</div>}
                {!!metaAccounts.length && (
                  <label className="field-label" style={{ marginTop: 12 }}>
                    광고계정 선택
                    <select value={metaSelected} onChange={e => setMetaSelected(e.target.value)}>
                      <option value="">선택 안 함</option>
                      {metaAccounts
                        .filter(a => !connectTarget.existing?.some(id => id.replace(/^act_/, '') === String(a.account_id).replace(/^act_/, '')))
                        .map(a => <option key={a.account_id} value={a.account_id}>{a.name} ({a.id})</option>)}
                    </select>
                  </label>
                )}
                <div className="api-help">
                  {connectTarget.channel === '카카오'
                    ? '카카오 앱 키는 서버 환경변수(KAKAO_REST_API_KEY)로, 로그인 토큰은 암호화해 서버에만 보관합니다. 성과를 가져오고, 캠페인 관리 화면에서 캠페인 켜기·끄기와 예약을 할 수 있습니다. 연결하면 즉시 최근 90일 데이터를 가져오고, 이후 매일 자동으로 수집합니다.'
                    : connectTarget.channel === '구글'
                    ? '구글 OAuth 자격증명과 MCC(관리자 계정) ID는 서버 환경변수(GOOGLE_ADS_*)로만 보관됩니다. MCC에 연결된 광고계정만 목록에 나오며, 연결하면 즉시 최근 90일 데이터를 자동으로 가져옵니다.'
                    : 'System User Access Token은 서버 환경변수(META_ACCESS_TOKEN)로만 보관됩니다. 계정을 연결하면 즉시 최근 90일 데이터를 자동으로 가져옵니다.'}
                </div>
                {connectError && <div className="account-link-error" role="alert"><AlertTriangle size={15} /><span>{connectError}</span></div>}
                <div className="modal-actions">
                  <button className="btn secondary" onClick={() => setConnectTarget(null)} disabled={metaConnecting}>취소</button>
                  <button className="btn primary" onClick={connect} disabled={!metaSelected || metaConnecting}>{metaConnecting ? '연결 확인 중...' : '연결 및 데이터 동기화'}</button>
                </div>
                {!metaSelected && <div className="footnote" style={{marginTop:6}}>⚠ 광고계정을 선택해야 버튼이 활성화됩니다. {!metaAccounts.length && '먼저 "연결된 계정 불러오기"를 눌러주세요.'}</div>}
              </>
            )}
          </div>
        </div>
      )}

    </>
  );
}
