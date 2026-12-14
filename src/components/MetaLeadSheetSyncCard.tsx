import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, FileSpreadsheet, Play, Trash2 } from 'lucide-react';
import { metaLeadsApi, sheetColumnOptions, type MetaLeadForm, type MetaLeadSheetSync, type MetaLeadSheetSyncsResponse } from '../utils/metaLeadsApi';

/**
 * 메타 잠재고객 > 구글 시트로 쌓기
 * 양식마다 광고주 구글 시트(탭)와 보낼 항목을 정해 두면, 새 리드만 시트 맨 아래에 붙입니다(매시 10·40분, '지금 보내기').
 * 설정은 광고주 관리 권한이 있는 팀원만 바꿀 수 있고, 다른 사람은 상태만 봅니다. 한 시트는 한 광고주만 씁니다(서버에서 확인).
 */

const kstDate = (offsetDays = 0) => new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400 * 1000).toISOString().slice(0, 10);
const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const sheetLink = (id: string) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
const DEFAULT_COLUMNS = (form: MetaLeadForm) => ['created', ...form.questions.map(q => `q:${q.key}`)];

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
    setMessage(null); setEditing(true);
  };
  useEffect(() => { setEditing(false); }, [form?.id]);

  const toggleColumn = (key: string) => setColumns(cols => (cols.includes(key) ? cols.filter(k => k !== key) : options.map(o => o.key).filter(k => k === key || cols.includes(k))));

  const resultText = (r: { sent: number; error: string | null }) => (r.error ? { ok: false, text: r.error } : { ok: true, text: r.sent ? `새 리드 ${r.sent.toLocaleString()}건을 시트에 붙였어요.` : '새로 보낼 리드가 없어요.' });

  const save = async () => {
    if (!form) return;
    setBusy('save'); setMessage(null);
    try {
      const res = await metaLeadsApi.saveSheetSync(advertiserId, { formId: form.id, sheetUrl, sheetName, columns, startDate });
      setEditing(false); setMessage(resultText(res.result)); await load();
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
            <input value={sheetUrl} onChange={e => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" style={{ width: '100%' }} />
          </label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }}>탭 이름 (없으면 만들어요)
              <input value={sheetName} onChange={e => setSheetName(e.target.value)} style={{ display: 'block' }} />
            </label>
            <label style={{ fontSize: 13 }}>이 날짜부터 접수된 리드
              <input type="date" value={startDate} max={kstDate(0)} onChange={e => setStartDate(e.target.value)} style={{ display: 'block' }} />
            </label>
          </div>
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
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" onClick={() => void save()} disabled={busy === 'save' || !sheetUrl.trim() || !columns.length}>
              {busy === 'save' ? '시트 확인하고 보내는 중…' : '저장하고 지금 보내기'}
            </button>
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
                  <td>{s.columns.length}개</td>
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
