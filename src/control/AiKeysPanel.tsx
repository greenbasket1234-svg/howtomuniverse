import { useCallback, useEffect, useState } from 'react';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { aiKeysApi, type AdvertiserAiKeyRow, type AiKeyProvider, type AiKeysList, type AiUsageRow } from '../utils/aiKeysApi';
import { showToast } from '../utils/saveToast';

const PROVIDER_LABEL: Record<AiKeyProvider, string> = { openai: 'ChatGPT (OpenAI)', anthropic: 'Claude (Anthropic)' };
const PROVIDER_SHORT: Record<string, string> = { openai: 'ChatGPT', anthropic: 'Claude' };

function when(v?: string | null) {
  if (!v) return '-';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function tokens(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

/** 설정 > AI 사용량: 광고주별 AI 키 연결 상태 + 연결·확인·해제. */
export function AiKeysPanel({ onChanged }: { onChanged?: (list: AiKeysList) => void }) {
  const [data, setData] = useState<AiKeysList | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<AdvertiserAiKeyRow | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    aiKeysApi.list()
      .then(d => { setData(d); setError(''); onChanged?.(d); })
      .catch(e => setError(e instanceof Error ? e.message : 'AI 키 목록을 불러오지 못했습니다.'));
  }, [onChanged]);
  useEffect(() => { load(); }, [load]);

  const check = async (row: AdvertiserAiKeyRow) => {
    setBusy(row.advertiserId);
    try {
      const r = await aiKeysApi.check(row.advertiserId);
      if (r.ok) showToast(`${row.advertiserName} 키가 정상이에요.`); else showToast(r.lastError || '키 확인에 실패했어요.', 'error');
      load();
    } catch (e) { showToast(e instanceof Error ? e.message : '키 확인에 실패했어요.', 'error'); }
    finally { setBusy(''); }
  };
  const disconnect = async (row: AdvertiserAiKeyRow) => {
    if (!window.confirm(`${row.advertiserName}의 AI 키 연결을 해제할까요? 해제하면 이 광고주의 AI 기능은 회사 키로 돌아갑니다.`)) return;
    setBusy(row.advertiserId);
    try { await aiKeysApi.disconnect(row.advertiserId); showToast('연결을 해제했어요.'); load(); }
    catch (e) { showToast(e instanceof Error ? e.message : '연결 해제에 실패했어요.', 'error'); }
    finally { setBusy(''); }
  };

  const items = data?.items ?? [];
  return <ControlPanel
    title="광고주 AI 키 연결"
    description="광고주의 ChatGPT·Claude API 키를 연결하면 그 광고주의 AI 분석·보고서 인사이트·광고 문구·콘텐츠 생성이 광고주 키로 돌아가고, 비용도 광고주 계정에 청구됩니다. 키는 확인 호출이 통과해야 저장되고 암호화해서 보관합니다."
  >
    {error && <div className="ctrl-form-error">{error}</div>}
    {data && !data.encryptionReady && <div className="ctrl-form-error">서버에 암호화 키(SECRET_ENCRYPTION_KEY)가 없어 아직 키를 저장할 수 없어요. Railway Variables에 64자리 값을 넣고 다시 배포해 주세요.</div>}
    {data && <p className="ctrl-muted" style={{ margin: '0 0 10px' }}>
      키가 없는 광고주는 지금처럼 회사 키({data.company.configured ? PROVIDER_SHORT[data.company.provider] : '미설정'})로 돌아갑니다. 광고주 키로 부른 AI가 실패하면 회사 키로 대신 부르지 않고 오류를 보여줍니다.
    </p>}
    <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>광고주</th><th>연결 상태</th><th>키</th><th>마지막 확인</th><th /></tr></thead><tbody>
      {items.map(row => <tr key={row.advertiserId}>
        <td><b>{row.advertiserName}</b></td>
        <td>{row.connected
          ? (row.lastError ? <ControlStatus tone="danger">확인 필요</ControlStatus> : <ControlStatus tone="success">{PROVIDER_SHORT[row.provider || ''] || '연결됨'}</ControlStatus>)
          : <ControlStatus tone="neutral">회사 키 사용</ControlStatus>}</td>
        <td>{row.connected ? <>{row.keyHint}<div className="ctrl-cell-sub">모델 {row.model || `${row.defaultModel} (기본)`}</div></> : '-'}</td>
        <td>{row.connected ? <>{when(row.lastCheckedAt)}{row.lastError && <div className="ctrl-cell-sub" style={{ color: '#dc2626' }}>{row.lastError}</div>}</> : '-'}</td>
        <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
          {row.connected && <button className="btn secondary" disabled={busy === row.advertiserId} onClick={() => check(row)}>확인</button>}{' '}
          <button className="btn secondary" disabled={!data?.encryptionReady || busy === row.advertiserId} onClick={() => setEditing(row)}>{row.connected ? '키 바꾸기' : '키 연결'}</button>{' '}
          {row.connected && <button className="btn secondary" disabled={busy === row.advertiserId} onClick={() => disconnect(row)}>해제</button>}
        </td>
      </tr>)}
    </tbody></table></div>
    {data && !items.length && <ControlEmpty>AI 키를 관리할 수 있는 광고주가 없어요.</ControlEmpty>}
    {editing && data && <AiKeyModal row={editing} defaults={data.defaultModels} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
  </ControlPanel>;
}

function AiKeyModal({ row, defaults, onClose, onSaved }: { row: AdvertiserAiKeyRow; defaults: Record<AiKeyProvider, string>; onClose: () => void; onSaved: () => void }) {
  const [provider, setProvider] = useState<AiKeyProvider>(row.provider || 'openai');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(row.model || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    try {
      await aiKeysApi.connect(row.advertiserId, { provider, apiKey: apiKey.trim(), model: model.trim() });
      showToast(`${row.advertiserName}에 ${PROVIDER_SHORT[provider]} 키를 연결했어요.`);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : '키를 연결하지 못했어요.'); }
    finally { setSaving(false); }
  };
  return <div className="ctrl-modal-backdrop" onClick={onClose}><div className="card ctrl-modal" onClick={e => e.stopPropagation()}>
    <h3>{row.advertiserName} AI 키 {row.connected ? '바꾸기' : '연결'}</h3>
    <p className="ctrl-muted" style={{ margin: '4px 0 12px' }}>광고주 계정에서 만든 API 키를 붙여 넣어 주세요. 저장 전에 아주 짧은 확인 호출을 한 번 보내요(광고주 계정에 아주 적은 비용이 나가요).</p>
    <div className="ctrl-form-grid">
      <label>AI 종류<select value={provider} onChange={e => setProvider(e.target.value as AiKeyProvider)}>
        <option value="openai">{PROVIDER_LABEL.openai}</option>
        <option value="anthropic">{PROVIDER_LABEL.anthropic}</option>
      </select></label>
      <label>모델 (비우면 기본)<input value={model} onChange={e => setModel(e.target.value)} placeholder={defaults[provider]} autoComplete="off" /></label>
      <label className="span-2">API 키<input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={provider === 'anthropic' ? 'sk-ant-...' : 'sk-...'} autoComplete="off" spellCheck={false} /></label>
    </div>
    {row.connected && <p className="ctrl-muted" style={{ margin: '8px 0 0' }}>지금 연결된 키: {row.keyHint}. 새 키가 확인되면 바뀝니다.</p>}
    {error && <div className="ctrl-form-error" style={{ marginTop: 10 }}>{error}</div>}
    <div className="ctrl-modal-actions" style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
      <button className="btn secondary" onClick={onClose}>취소</button>
      <button className="btn primary" disabled={saving || !apiKey.trim()} onClick={save}>{saving ? '확인 중...' : '확인하고 저장'}</button>
    </div>
  </div></div>;
}

/** 설정 > AI 사용량: 광고주별 AI 호출 수·토큰(광고주 키/회사 키 구분). */
export function AiUsageByAdvertiserPanel() {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<AiUsageRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    aiKeysApi.usageByAdvertiser(days).then(r => { setRows(r.items); setError(''); }).catch(e => { setRows([]); setError(e instanceof Error ? e.message : '사용량을 불러오지 못했습니다.'); });
  }, [days]);
  return <ControlPanel
    title="광고주별 AI 사용량"
    description="AI를 부를 때마다 남는 기록입니다. 토큰 수는 AI 회사가 알려준 값이고, 광고주 키로 부른 호출은 광고주 계정에 청구됩니다."
    actions={<select value={days} onChange={e => setDays(Number(e.target.value))}><option value={7}>최근 7일</option><option value={30}>최근 30일</option><option value={90}>최근 90일</option></select>}
  >
    {error && <div className="ctrl-form-error">{error}</div>}
    {rows === null ? <span className="ctrl-muted">불러오는 중...</span> : rows.length ? <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>광고주</th><th>호출</th><th>광고주 키 / 회사 키</th><th>토큰 (입력 / 출력)</th><th>많이 쓴 기능</th></tr></thead><tbody>
      {rows.map(r => <tr key={r.advertiserId || 'none'}>
        <td><b>{r.advertiserName}</b>{r.providers.length > 0 && <div className="ctrl-cell-sub">{r.providers.map(p => PROVIDER_SHORT[p] || p).join(' · ')}</div>}</td>
        <td>{r.calls.toLocaleString()}회{r.failures > 0 && <div className="ctrl-cell-sub" style={{ color: '#dc2626' }}>실패 {r.failures}회</div>}</td>
        <td>{r.advertiserKeyCalls.toLocaleString()} / {r.companyKeyCalls.toLocaleString()}</td>
        <td>{tokens(r.inputTokens)} / {tokens(r.outputTokens)}</td>
        <td>{r.features.slice(0, 3).map(f => `${f.label} ${f.calls}`).join(', ')}</td>
      </tr>)}
    </tbody></table></div> : <ControlEmpty>이 기간에 기록된 AI 호출이 없어요. 기록은 이번 업데이트 이후 호출부터 쌓여요.</ControlEmpty>}
  </ControlPanel>;
}
