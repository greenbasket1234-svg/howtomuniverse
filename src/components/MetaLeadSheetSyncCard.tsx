import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, FileSpreadsheet, Play, Trash2 } from 'lucide-react';
import { metaLeadsApi, sheetColumnOptions, type MetaLeadForm, type MetaLeadMatchFormats, type MetaLeadSheetHeaderResponse, type MetaLeadSheetSync, type MetaLeadSheetSyncsResponse } from '../utils/metaLeadsApi';
import { DriveSheetPicker } from './DriveSheetPicker';

/**
 * 메타 잠재고객 > 구글 시트로 쌓기
 * 양식마다 광고주 구글 시트(탭)와 보낼 항목을 정해 두면, 새 리드만 시트 맨 아래에 붙입니다(매시 10·40분, '지금 보내기').
 * 설정은 광고주 관리 권한이 있는 팀원만 바꿀 수 있고, 다른 사람은 상태만 봅니다. 한 시트는 한 광고주만 씁니다(서버에서 확인).
 */

const kstDate = (offsetDays = 0) => new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400 * 1000).toISOString().slice(0, 10);
const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const sheetLink = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
const DEFAULT_COLUMNS = (form: MetaLeadForm) => ['created', ...form.questions.map(q => `q:${q.key}`)];
const colLetter = (i: number) => { let n = i + 1; let out = ''; while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); } return out; };
const isPhoneKey = (key: string, form: MetaLeadForm) => key.startsWith('q:') && (form.questions.find(q => q.key === key.slice(2))?.type === 'PHONE' || /phone/.test(key));
const CREATED_LABEL: Record<MetaLeadMatchFormats['created'], string> = { h: '2026-12-10 0:01:46', hh: '2026-12-10 00:01:46', date: '2026-12-10' };
const PLATFORM_LABEL: Record<MetaLeadMatchFormats['platform'], string> = { code: 'fb · ig · an', ko: '페이스북 · 인스타그램' };
const PHONE_LABEL: Record<MetaLeadMatchFormats['phone'], string> = { local: '01012345678', 'local-dash': '010-1234-5678', digits: '821012345678', plus: '+821012345678' };

type Props = { advertiserId: string; form: MetaLeadForm | undefined; forms: MetaLeadForm[] };

export function MetaLeadSheetSyncCard({ advertiserId, form, forms }: Props) {
  const [data, setData] = useState<MetaLeadSheetSyncsResponse | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(false);
  const [sheetUrl, setSheetUrl] = useState('');
  const [sheetName, setSheetName] = useState('메타 잠재고객');
  const [columns, setColumns] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(kstDate(0));
  // 이미 쓰는 시트에 맞춰 넣기(match) / 새 탭에 항목 골라 쌓기(columns)
  const [mode, setMode] = useState<'match' | 'columns'>('match');
  const [headerInfo, setHeaderInfo] = useState<MetaLeadSheetHeaderResponse | null>(null);
  const [mapping, setMapping] = useState<(string | null)[]>([]);
  const [formats, setFormats] = useState<MetaLeadMatchFormats>({ created: 'hh', platform: 'ko', phone: 'local' });

  const load = useCallback(async () => {
    if (!advertiserId) { setData(null); return; }
    try { setData(await metaLeadsApi.sheetSyncs(advertiserId)); }
    catch (err) { setData(null); setMessage({ ok: false, text: err instanceof Error ? err.message : '시트 설정을 불러오지 못했어요.' }); }
  }, [advertiserId]);
  useEffect(() => { setMessage(null); setEditing(false); void load(); }, [load]);

  const current = useMemo(() => data?.syncs.find(s => s.formId === form?.id), [data, form]);
  const options = useMemo(() => (form ? sheetColumnOptions(form.questions) : []), [form]);

  const startEdit = () => {
    if (!form) return;
    setSheetUrl(current ? sheetLink(current.spreadsheetId) : '');
    setSheetName(current?.sheetName || '메타 잠재고객');
    setColumns(current?.columns.length ? current.columns : DEFAULT_COLUMNS(form));
    setStartDate(current?.startDate || kstDate(0));
    setMode(current?.mode ?? 'match');
    setHeaderInfo(null); setMapping([]);
    if (current?.mode === 'match') { setSheetName(current.sheetName); setFormats(current.matchFormats); }
    else if (!current) setSheetName('');
    setMessage(null); setEditing(true);
  };
  useEffect(() => { setEditing(false); }, [form?.id]);

  const toggleColumn = (key: string) => setColumns(cols => (cols.includes(key) ? cols.filter(k => k !== key) : options.map(o => o.key).filter(k => k === key || cols.includes(k))));

  const resultText = (r: { sent: number; error: string | null }) => (r.error ? { ok: false, text: r.error } : { ok: true, text: r.sent ? `새 리드 ${r.sent.toLocaleString()}건을 시트에 붙였어요.` : '새로 보낼 리드가 없어요.' });

  const readHeader = async () => {
    if (!form) return;
    setBusy('header'); setMessage(null); setHeaderInfo(null);
    try {
      const res = await metaLeadsApi.readSheetHeader(advertiserId, { formId: form.id, sheetUrl, sheetName });
      setHeaderInfo(res);
      if (res.sheetName) setSheetName(res.sheetName);
      if (res.mapping) setMapping(res.mapping);
      if (res.formats) setFormats(res.formats);
      if (!res.tabFound) setMessage({ ok: false, text: `'${sheetName}' 탭을 찾지 못했어요. 아래에서 탭을 골라 주세요.` });
      else if (res.error) setMessage({ ok: false, text: res.error });
    } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : '시트를 읽지 못했어요.' }); }
    finally { setBusy(''); }
  };
  const setMappingAt = (i: number, key: string) => setMapping(m => m.map((k, j) => (j === i ? (key || null) : (key && k === key ? null : k))));
  const mapped = new Set(mapping.filter(Boolean) as string[]);
  const matchReady = mode === 'match' && Boolean(headerInfo?.header?.length) && mapping.some(Boolean);

  const save = async (sendNow = true) => {
    if (!form) return;
    setBusy('save'); setMessage(null);
    try {
      const res = await metaLeadsApi.saveSheetSync(advertiserId, mode === 'match'
        ? { formId: form.id, sheetUrl, sheetName, columns: [], startDate, mode, mapping, formats, sendNow }
        : { formId: form.id, sheetUrl, sheetName, columns, startDate, mode, sendNow });
      setEditing(false); setMessage(res.result.skipped ? { ok: true, text: '저장했어요. 다음 차례(매시 10분·40분)부터 시트에 넣어요.' } : resultText(res.result)); await load();
    } catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : '저장하지 못했어요.' }); }
    finally { setBusy(''); }
  };
  const run = async (s: MetaLeadSheetSync) => {
    setBusy(`run-${s.id}`); setMessage(null);
    try { const res = await metaLeadsApi.runSheetSync(advertiserId, s.id); setMessage(resultText(res.result)); await load(); }
    catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : '보내지 못했어요.' }); }
    finally { setBusy(''); }
  };
  const toggle = async (s: MetaLeadSheetSync) => {
    setBusy(`toggle-${s.id}`); setMessage(null);
    try { await metaLeadsApi.setSheetSyncEnabled(advertiserId, s.id, !s.enabled); await load(); }
    catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : '바꾸지 못했어요.' }); }
    finally { setBusy(''); }
  };
  const remove = async (s: MetaLeadSheetSync) => {
    if (!window.confirm(`'${s.formName}' 시트 보내기를 지울까요? 시트에 이미 쌓인 줄은 그대로 남아요.`)) return;
    setBusy(`del-${s.id}`); setMessage(null);
    try { await metaLeadsApi.deleteSheetSync(advertiserId, s.id); await load(); }
    catch (err) { setMessage({ ok: false, text: err instanceof Error ? err.message : '지우지 못했어요.' }); }
    finally { setBusy(''); }
  };

  if (!advertiserId || !data) return message ? <div className="db-settings-message bad" style={{ marginBottom: 16 }}>{message.text}</div> : null;
  const formName = (s: MetaLeadSheetSync) => forms.find(f => f.id === s.formId)?.name || s.formName;

  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
        <strong><FileSpreadsheet size={15} style={{ verticalAlign: -2 }} /> 구글 시트로 쌓기</strong>
        <span style={{ fontSize: 12, color: '#94a3b8' }}>새 리드만 광고주 시트 맨 아래에 붙여요. 매시 10분·40분에 자동으로 보내요.</span>
        {data.canManage && form && !editing && (
          <button className="btn secondary" style={{ marginLeft: 'auto' }} onClick={startEdit} disabled={!data.configured}>
            {current ? '이 양식 시트 설정 바꾸기' : '이 양식을 시트로 보내기'}
          </button>
        )}
      </div>

      {data.canManage && !data.configured && (
        <div className="db-settings-message" style={{ marginTop: 8 }}>
          서버에 구글 시트용 서비스 계정이 아직 없어요. Railway 환경변수 GOOGLE_SERVICE_ACCOUNT_JSON에 서비스 계정 키(JSON)를 넣으면 쓸 수 있어요.
        </div>
      )}

      {editing && form && (
        <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 13, color: '#475569' }}>
            1) 광고주 시트를 아래 이메일에 <b>편집자</b>로 공유해 주세요.
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
              <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: 4 }}>{data.serviceAccountEmail}</code>
              <button className="btn secondary" title="이메일 복사" onClick={() => void navigator.clipboard?.writeText(data.serviceAccountEmail)}><Copy size={13} /></button>
            </div>
          </div>
          <label style={{ fontSize: 13 }}>2) 시트 주소
            <input value={sheetUrl} onChange={e => { setSheetUrl(e.target.value); setHeaderInfo(null); }} placeholder="https://docs.google.com/spreadsheets/d/…" style={{ width: '100%' }} />
          </label>
          <DriveSheetPicker onPick={url => { setSheetUrl(url); setHeaderInfo(null); }} />
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" checked={mode === 'match'} onChange={() => { setMode('match'); setHeaderInfo(null); }} /> 이미 쓰는 시트에 맞춰 넣기
            </label>
            <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <input type="radio" checked={mode === 'columns'} onChange={() => { setMode('columns'); if (!sheetName) setSheetName('메타 잠재고객'); }} /> 새 탭에 항목 골라 쌓기
            </label>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ fontSize: 13 }}>{mode === 'match' ? '탭 이름 (비우면 첫 탭)' : '탭 이름 (없으면 만들어요)'}
              {mode === 'match' && headerInfo?.tabs?.length
                ? <select value={sheetName} onChange={e => { setSheetName(e.target.value); setHeaderInfo(h => (h ? { ...h, header: undefined, tabFound: false } : h)); }} style={{ display: 'block' }}>
                    {!headerInfo.tabs.includes(sheetName) && <option value="">탭을 골라 주세요</option>}
                    {headerInfo.tabs.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                : <input value={sheetName} onChange={e => { setSheetName(e.target.value); setHeaderInfo(null); }} style={{ display: 'block' }} />}
            </label>
            <label style={{ fontSize: 13 }}>이 날짜부터 접수된 리드
              <input type="date" value={startDate} max={kstDate(0)} onChange={e => setStartDate(e.target.value)} style={{ display: 'block' }} />
            </label>
            {mode === 'match' && (
              <button className="btn secondary" onClick={() => void readHeader()} disabled={busy === 'header' || !sheetUrl.trim()}>
                {busy === 'header' ? '읽는 중…' : '시트 제목 줄 읽기'}
              </button>
            )}
          </div>

          {mode === 'match' && headerInfo?.header && headerInfo.header.length > 0 && (
            <div style={{ fontSize: 13 }}>3) 시트 열마다 넣을 항목 (이름이 비슷한 것끼리 먼저 짝지어 뒀어요. 바꿀 수 있어요)
              <div className="table-scroll" style={{ marginTop: 6 }}>
                <table className="ops-table">
                  <thead><tr><th style={{ width: 44 }}>열</th><th>시트 제목</th><th>넣을 리드 항목</th></tr></thead>
                  <tbody>
                    {headerInfo.header.map((h, i) => (
                      <tr key={i}>
                        <td>{colLetter(i)}</td>
                        <td>{h || <span style={{ color: '#94a3b8' }}>(제목 없음)</span>}</td>
                        <td>
                          <select value={mapping[i] ?? ''} onChange={e => setMappingAt(i, e.target.value)}>
                            <option value="">비워 두기 (사람이 쓰는 열)</option>
                            {options.map(o => <option key={o.key} value={o.key}>{o.label}{mapped.has(o.key) && mapping[i] !== o.key ? ' (다른 열에 있음)' : ''}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
                {mapped.has('created') && (
                  <label>날짜 모양
                    <select value={formats.created} onChange={e => setFormats(f => ({ ...f, created: e.target.value as MetaLeadMatchFormats['created'] }))} style={{ display: 'block' }}>
                      {(Object.keys(CREATED_LABEL) as MetaLeadMatchFormats['created'][]).map(k => <option key={k} value={k}>{CREATED_LABEL[k]}</option>)}
                    </select>
                  </label>
                )}
                {mapped.has('platform') && (
                  <label>플랫폼 모양
                    <select value={formats.platform} onChange={e => setFormats(f => ({ ...f, platform: e.target.value as MetaLeadMatchFormats['platform'] }))} style={{ display: 'block' }}>
                      {(Object.keys(PLATFORM_LABEL) as MetaLeadMatchFormats['platform'][]).map(k => <option key={k} value={k}>{PLATFORM_LABEL[k]}</option>)}
                    </select>
                  </label>
                )}
                {form && [...mapped].some(k => isPhoneKey(k, form)) && (
                  <label>전화번호 모양
                    <select value={formats.phone} onChange={e => setFormats(f => ({ ...f, phone: e.target.value as MetaLeadMatchFormats['phone'] }))} style={{ display: 'block' }}>
                      {(Object.keys(PHONE_LABEL) as MetaLeadMatchFormats['phone'][]).map(k => <option key={k} value={k}>{PHONE_LABEL[k]}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 6 }}>
                값 모양은 시트의 마지막 줄을 보고 맞췄어요. 비워 둔 열은 건드리지 않아요. 지금 {headerInfo.nextRow}행부터 넣고, 같은 접수 시각 줄이 이미 있으면 건너뛰어요.
              </div>
            </div>
          )}

          {mode === 'columns' && (
            <>
              <div style={{ fontSize: 13 }}>3) 시트에 보여 줄 항목 (고른 순서가 아니라 아래 순서대로 열이 생겨요)
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', marginTop: 6 }}>
                  {options.map(o => (
                    <label key={o.key} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                      <input type="checkbox" checked={columns.includes(o.key)} onChange={() => toggleColumn(o.key)} /> {o.label}
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                시트가 비어 있으면 첫 줄에 항목 이름을 써요. 이미 쌓인 탭에서 항목을 바꾸려면 새 탭 이름을 적어 주세요. 시트나 탭을 바꾸면 새 시트에는 시작일부터 다시 쌓아요. 한 시트는 한 광고주만 쓸 수 있어요.
              </div>
            </>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => void save(true)} disabled={busy === 'save' || !sheetUrl.trim() || (mode === 'match' ? !matchReady : !columns.length)}>
              {busy === 'save' ? '시트 확인하고 보내는 중…' : '저장하고 지금 보내기'}
            </button>
            <button className="btn secondary" onClick={() => void save(false)} disabled={busy === 'save' || !sheetUrl.trim() || (mode === 'match' ? !matchReady : !columns.length)}>저장만</button>
            <button className="btn secondary" onClick={() => setEditing(false)} disabled={busy === 'save'}>취소</button>
          </div>
        </div>
      )}

      {message && <div className={`db-settings-message${message.ok ? '' : ' bad'}`} style={{ marginTop: 8 }}>{message.text}</div>}

      {data.syncs.length > 0 && (
        <div className="table-scroll" style={{ marginTop: 12 }}>
          <table className="ops-table">
            <thead><tr><th>양식</th><th>시트 · 탭</th><th>항목</th><th>상태</th><th>마지막으로 보낸 시각</th><th>누적</th>{data.canManage && <th />}</tr></thead>
            <tbody>
              {data.syncs.map(s => (
                <tr key={s.id}>
                  <td>{formName(s)}</td>
                  <td><a href={sheetLink(s.spreadsheetId)} target="_blank" rel="noreferrer noopener">{s.spreadsheetTitle || '시트 열기'}</a> · {s.sheetName}</td>
                  <td>{s.mode === 'match' ? `시트 열에 맞춤 · ${s.columns.length}개` : `${s.columns.length}개`}</td>
                  <td>
                    {!s.enabled ? <span style={{ color: '#94a3b8' }}>꺼짐</span>
                      : s.lastError ? <span style={{ color: '#dc2626' }} title={s.lastError}>오류: {s.lastError}</span>
                      : <span style={{ color: '#16a34a' }}>켜짐</span>}
                  </td>
                  <td>{fmtTime(s.lastRunAt)}{s.lastRunAt ? ` · ${s.lastSent.toLocaleString()}건` : ''}</td>
                  <td>{s.totalSent.toLocaleString()}건</td>
                  {data.canManage && (
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn secondary" onClick={() => void run(s)} disabled={Boolean(busy) || !data.configured} title="지금 보내기"><Play size={13} /> 지금 보내기</button>{' '}
                      <button className="btn secondary" onClick={() => void toggle(s)} disabled={Boolean(busy)}>{s.enabled ? '끄기' : '켜기'}</button>{' '}
                      <button className="btn secondary" onClick={() => void remove(s)} disabled={Boolean(busy)} title="지우기"><Trash2 size={13} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!data.syncs.length && !editing && <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 8 }}>아직 시트로 보내는 양식이 없어요.</div>}
    </section>
  );
}
