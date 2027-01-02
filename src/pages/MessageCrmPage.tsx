import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Plus, RefreshCw, Send, Trash2, Upload, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, type BadgeTone } from '../components/Badge';
import { PaidPlanLockedPage } from '../features/paidPlan/PaidPlanNotice';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useOwnAdvertiser } from '../hooks/useOwnAdvertiser';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { toastSaved, toastSaveError } from '../utils/saveToast';
import { metaLeadsApi, type MetaLeadForm } from '../utils/metaLeadsApi';
import {
  messageCrmApi, isCrmPlanError, adWindowOk, isAdKind, isSmsKind, smsBytes, CRM_KIND_SHORT,
  type CrmCampaign, type CrmCustomerList, type CrmKind, type CrmMetaPreview, type CrmOverview, type CrmProviderCheck, type CrmRecipient, type CrmTemplate,
} from '../utils/messageCrmApi';

/**
 * 플러스 서비스 > 카카오 메시지 CRM
 * 광고주가 자기 고객에게 알림톡(정보성)과 브랜드 메시지(광고)를 보내요. 실제 발송은 카카오 딜러사(센드온)를 거치고,
 * 발송사 키가 없으면 '발송 미연동'으로 보이고 아무것도 나가지 않아요. 발송은 하우투엠 담당자가 승인해야 나가요.
 * 상단 광고주 필터를 따르고, 광고주 계정은 자기 광고주만 봐요(서버도 막아요).
 */
export type MessageCrmTab = 'customers' | 'templates' | 'send' | 'history' | 'settings';

const PLAN_NOTICE = {
  title: '카카오 메시지 CRM은 유니버스 PRO에서 쓸 수 있어요',
  body: '고객 명단과 수신 동의를 관리하고, 알림톡·브랜드 메시지를 예약해서 보내요. 구독 상품을 확인하거나 담당 매니저에게 문의해 주세요.',
};
const STORAGE_KEY = 'hx-message-crm-advertiser';
const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const num = (n: number) => n.toLocaleString('ko-KR');
const won = (n: number | null) => (n === null ? '단가 미설정' : `${num(n)}원`);
const errText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
const muted = { fontSize: 13, color: '#64748b' } as const;

const CAMPAIGN_TONE: Record<string, BadgeTone> = {
  requested: 'warning', approved: 'accent', sending: 'accent', done: 'success', failed: 'danger', cancelled: 'neutral', rejected: 'neutral', draft: 'neutral',
};
const RECIPIENT_TONE: Record<string, BadgeTone> = { success: 'success', failed: 'danger', unknown: 'warning', skipped: 'neutral', accepted: 'accent', pending: 'neutral', sending: 'accent' };

function Card({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card ops-card" style={{ marginBottom: 16 }}>
      {(title || right) && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{title && <strong>{title}</strong>}{right}</div>}
      {children}
    </section>
  );
}

/* ── 고객 명단 ─────────────────────────────────────────────── */

function CustomersTab({ advertiserId, overview, reload }: { advertiserId: string; overview: CrmOverview; reload: () => void }) {
  const [filter, setFilter] = useState({ q: '', tag: '', consent: '', offset: 0 });
  const [list, setList] = useState<CrmCustomerList | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ phone: '', name: '', tags: '', marketingConsent: false, consentSource: '' });
  const [panel, setPanel] = useState<'' | 'file' | 'meta'>('');
  const load = useCallback(async () => {
    try { setList(await messageCrmApi.customers(advertiserId, filter)); setError(''); }
    catch (err) { setError(errText(err, '불러오지 못했어요.')); }
  }, [advertiserId, filter]);
  useEffect(() => { void load(); }, [load]);
  const after = () => { void load(); reload(); };

  const add = async () => {
    try { await messageCrmApi.addCustomer(advertiserId, form); toastSaved('고객을 넣었어요.'); setForm({ phone: '', name: '', tags: '', marketingConsent: false, consentSource: '' }); setAdding(false); after(); }
    catch (err) { toastSaveError(err); }
  };
  const consent = async (id: string, action: 'opt_in' | 'opt_out') => {
    const source = action === 'opt_in' ? prompt('광고 수신 동의를 어디서 받았나요? (예: 매장 신청서 2026-12-30)') : (prompt('수신거부 경로를 적어 주세요 (예: 전화 요청)', '고객 요청') ?? '');
    if (action === 'opt_in' && !source) return;
    try { await messageCrmApi.setConsent(advertiserId, id, action, source || ''); after(); } catch (err) { toastSaveError(err); }
  };
  const remove = async (id: string) => {
    if (!confirm('이 고객을 명단에서 지울까요? 지난 발송 기록에는 이름·번호 없이 결과만 남아요.')) return;
    try { await messageCrmApi.deleteCustomer(advertiserId, id); toastSaved('지웠어요.'); after(); } catch (err) { toastSaveError(err); }
  };

  return (
    <>
      <Card title={`고객 명단 ${list ? `${num(list.total)}명` : ''}`} right={overview.canEdit && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="btn secondary sm" onClick={() => { setAdding(v => !v); setPanel(''); }}><Plus size={14} /> 직접 넣기</button>
          <button className="btn secondary sm" onClick={() => { setPanel(p => (p === 'file' ? '' : 'file')); setAdding(false); }}><Upload size={14} /> 파일 올리기</button>
          <button className="btn secondary sm" onClick={() => { setPanel(p => (p === 'meta' ? '' : 'meta')); setAdding(false); }}>메타 잠재고객 가져오기</button>
        </div>
      )}>
        <div style={{ ...muted, marginTop: 4 }}>
          광고 메시지는 광고 수신에 동의한 고객에게만 가요. 동의는 받은 곳(출처)과 날짜를 함께 기록해요. 수신거부한 고객은 알림톡도 빼요.
        </div>
        {adding && (
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginTop: 12 }}>
            <label className="field-label">휴대폰 번호<input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="010-1234-5678" /></label>
            <label className="field-label">이름 (선택)<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
            <label className="field-label">태그 (쉼표로 구분)<input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="VIP, 12월 구매" /></label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}><input type="checkbox" checked={form.marketingConsent} onChange={e => setForm({ ...form, marketingConsent: e.target.checked })} />광고 수신에 동의함</label>
            {form.marketingConsent && <label className="field-label">동의 받은 곳<input value={form.consentSource} onChange={e => setForm({ ...form, consentSource: e.target.value })} placeholder="예: 매장 회원 가입서" /></label>}
            <div style={{ alignSelf: 'end' }}><button className="btn primary" onClick={() => void add()} disabled={!form.phone.trim()}>넣기</button></div>
          </div>
        )}
        {panel === 'file' && <FileImport advertiserId={advertiserId} onDone={() => { setPanel(''); after(); }} />}
        {panel === 'meta' && <MetaImport advertiserId={advertiserId} onDone={() => { setPanel(''); after(); }} />}
      </Card>

      <Card>
        <div className="ops-toolbar" style={{ flexWrap: 'wrap' }}>
          <input value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value, offset: 0 })} placeholder="이름 또는 번호 4자리 이상" style={{ maxWidth: 220 }} />
          <select value={filter.tag} onChange={e => setFilter({ ...filter, tag: e.target.value, offset: 0 })}>
            <option value="">모든 태그</option>
            {(list?.tags ?? []).map(t => <option key={t.tag} value={t.tag}>{t.tag} ({num(t.count)})</option>)}
          </select>
          <select value={filter.consent} onChange={e => setFilter({ ...filter, consent: e.target.value, offset: 0 })}>
            <option value="">동의 상태 전체</option>
            <option value="yes">광고 수신 동의</option>
            <option value="no">동의 없음</option>
            <option value="optout">수신거부</option>
          </select>
        </div>
        {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
        {list && list.items.length === 0 && <div style={{ ...muted, marginTop: 10 }}>고객이 없어요. 직접 넣거나 파일·메타 잠재고객에서 가져와 주세요.</div>}
        {list && list.items.length > 0 && (
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>이름</th><th>번호</th><th>태그</th><th>광고 수신</th><th>들어온 곳</th><th>넣은 날</th>{overview.canEdit && <th />}</tr></thead>
              <tbody>
                {list.items.map(c => (
                  <tr key={c.customerId}>
                    <td>{c.name || '-'}</td>
                    <td><code>{c.phone}</code></td>
                    <td>{c.tags.join(', ') || '-'}</td>
                    <td>
                      {c.optedOutAt ? <Badge tone="danger">수신거부</Badge> : c.marketingConsent ? <Badge tone="success">동의</Badge> : <Badge>동의 없음</Badge>}
                      {c.marketingConsent && <small style={{ display: 'block', color: '#64748b' }}>{c.consentSource} · {fmtTime(c.consentAt)}</small>}
                      {c.consentRecheckDue && <small style={{ display: 'block', color: '#b45309' }}>동의 2년 지남: 동의 사실 다시 알리기</small>}
                      {c.optedOutAt && <small style={{ display: 'block', color: '#64748b' }}>{c.optOutSource} · {fmtTime(c.optedOutAt)}</small>}
                    </td>
                    <td>{c.source === 'meta_lead' ? '메타 잠재고객' : c.source === 'file' ? '파일' : '직접'}</td>
                    <td>{fmtTime(c.createdAt)}</td>
                    {overview.canEdit && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {c.marketingConsent
                          ? <button className="btn secondary sm" onClick={() => void consent(c.customerId, 'opt_out')}>수신거부 처리</button>
                          : <button className="btn secondary sm" onClick={() => void consent(c.customerId, 'opt_in')}>동의 기록</button>}
                        {' '}<button className="btn secondary sm" title="명단에서 지우기" onClick={() => void remove(c.customerId)}><Trash2 size={14} /></button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list && list.total > list.pageSize && (
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', fontSize: 13 }}>
            <button className="btn secondary sm" disabled={filter.offset === 0} onClick={() => setFilter({ ...filter, offset: Math.max(0, filter.offset - list.pageSize) })}>이전</button>
            <span>{num(filter.offset + 1)}~{num(Math.min(list.total, filter.offset + list.pageSize))} / {num(list.total)}</span>
            <button className="btn secondary sm" disabled={filter.offset + list.pageSize >= list.total} onClick={() => setFilter({ ...filter, offset: filter.offset + list.pageSize })}>다음</button>
          </div>
        )}
      </Card>
    </>
  );
}

function FileImport({ advertiserId, onDone }: { advertiserId: string; onDone: () => void }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [cols, setCols] = useState({ phone: '', name: '', consent: '', tags: '' });
  const [consentSource, setConsentSource] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const read = async (file: File) => {
    setMessage('');
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: false });
      const sheet = book.Sheets[book.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
      const hs = data.length ? Object.keys(data[0]) : [];
      setRows(data); setHeaders(hs);
      const guess = (re: RegExp) => hs.find(h => re.test(h)) || '';
      setCols({ phone: guess(/전화|휴대|연락처|phone|mobile/i), name: guess(/이름|성함|name/i), consent: guess(/동의|consent|수신/i), tags: guess(/태그|tag|그룹/i) });
    } catch { setMessage('파일을 읽지 못했어요. CSV 또는 엑셀(.xlsx) 파일인지 확인해 주세요.'); }
  };
  const submit = async () => {
    setBusy(true); setMessage('');
    try {
      const r = await messageCrmApi.importCustomers(advertiserId, { rows, columns: cols, consentSource, tags });
      toastSaved(`새 고객 ${num(r.inserted)}명, 이미 있던 고객 ${num(r.updated)}명`);
      const notes = [
        r.invalidCount ? `번호가 맞지 않는 줄 ${num(r.invalidCount)}개는 뺐어요${r.invalidRows?.length ? ` (${r.invalidRows.slice(0, 10).join(', ')}번째 줄 등)` : ''}.` : '',
        r.duplicates ? `파일 안에서 겹친 번호 ${num(r.duplicates)}개는 한 번만 넣었어요.` : '',
        r.consentWithoutSource ? `동의 출처를 적지 않아 ${num(r.consentWithoutSource)}명의 동의는 기록하지 않았어요.` : '',
        r.keptOptOut ? `수신거부한 고객 ${num(r.keptOptOut)}명은 수신거부 상태를 그대로 뒀어요.` : '',
      ].filter(Boolean);
      if (notes.length) { setMessage(notes.join(' ')); return; }
      onDone();
    } catch (err) { setMessage(errText(err, '올리지 못했어요.')); }
    finally { setBusy(false); }
  };
  const pick = (key: keyof typeof cols, label: string, optional = true) => (
    <label className="field-label">{label}
      <select value={cols[key]} onChange={e => setCols({ ...cols, [key]: e.target.value })}>
        <option value="">{optional ? '없음' : '골라 주세요'}</option>
        {headers.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
    </label>
  );
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
      <div style={muted}>첫 줄이 열 이름인 CSV·엑셀 파일을 올려 주세요. 한 번에 5,000명까지 넣을 수 있어요.</div>
      <input type="file" accept=".csv,.xlsx,.xls" style={{ marginTop: 8 }} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); }} />
      {headers.length > 0 && (
        <>
          <div style={{ ...muted, marginTop: 8 }}>{num(rows.length)}줄을 읽었어요. 열을 맞춰 주세요.</div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, marginTop: 8 }}>
            {pick('phone', '휴대폰 번호 열', false)}{pick('name', '이름 열')}{pick('consent', '광고 수신 동의 열 (동의/예/Y)')}{pick('tags', '태그 열')}
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 8 }}>
            <label className="field-label">동의 받은 곳 (동의 열이 있을 때 필수)<input value={consentSource} onChange={e => setConsentSource(e.target.value)} placeholder="예: 쇼핑몰 회원가입 시 마케팅 수신 동의" /></label>
            <label className="field-label">이번에 넣는 고객 모두에게 붙일 태그<input value={tags} onChange={e => setTags(e.target.value)} placeholder="예: 2026 겨울 이벤트" /></label>
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} disabled={busy || !cols.phone} onClick={() => void submit()}>{busy ? '넣는 중…' : `${num(rows.length)}줄 넣기`}</button>
        </>
      )}
      {message && <div style={{ fontSize: 13, color: '#b45309', marginTop: 8 }}>{message} <button className="btn secondary sm" onClick={onDone}>확인</button></div>}
    </div>
  );
}

function MetaImport({ advertiserId, onDone }: { advertiserId: string; onDone: () => void }) {
  const [forms, setForms] = useState<MetaLeadForm[]>([]);
  const [formId, setFormId] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [preview, setPreview] = useState<CrmMetaPreview | null>(null);
  const [consentKey, setConsentKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    metaLeadsApi.forms(advertiserId).then(r => { setForms(r.forms); if (r.noAccount) setError('이 광고주에 연결된 메타 광고 계정이 없어요.'); })
      .catch(err => setError(errText(err, '리드 양식을 불러오지 못했어요.')));
  }, [advertiserId]);
  const check = async () => {
    setBusy(true); setError('');
    try { const r = await messageCrmApi.importMeta(advertiserId, { formId, ...range, consentKey, dryRun: true }); setPreview(r); }
    catch (err) { setError(errText(err, '확인하지 못했어요.')); }
    finally { setBusy(false); }
  };
  const run = async () => {
    setBusy(true); setError('');
    try {
      const r = await messageCrmApi.importMeta(advertiserId, { formId, ...range, consentKey, dryRun: false });
      toastSaved(`새 고객 ${num(r.inserted)}명, 이미 있던 고객 ${num(r.updated)}명, 광고 수신 동의 ${num(r.consented)}명`);
      onDone();
    } catch (err) { setError(errText(err, '가져오지 못했어요.')); }
    finally { setBusy(false); }
  };
  useEffect(() => { setPreview(null); }, [formId, range.from, range.to]);
  return (
    <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
      <div style={muted}>메타 잠재고객 양식에서 전화번호가 있는 응답을 고객으로 넣어요. 광고 수신 동의는 양식의 동의 항목에 체크한 사람만 기록해요.</div>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginTop: 8 }}>
        <label className="field-label">양식
          <select value={formId} onChange={e => setFormId(e.target.value)}>
            <option value="">골라 주세요</option>
            {forms.map(f => <option key={f.id} value={f.id}>{f.name}{f.pageName ? ` · ${f.pageName}` : ''}</option>)}
          </select>
        </label>
        <label className="field-label">시작일 (비우면 최근 30일)<input type="date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} /></label>
        <label className="field-label">종료일<input type="date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} /></label>
      </div>
      <button className="btn secondary" style={{ marginTop: 8 }} disabled={!formId || busy} onClick={() => void check()}>{busy && !preview ? '확인 중…' : '몇 명인지 확인'}</button>
      {preview && (
        <div style={{ marginTop: 10, fontSize: 13 }}>
          응답 {num(preview.leadCount)}건 중 전화번호가 있는 {num(preview.customerCount)}명을 넣어요{preview.noPhone ? ` (번호 없는 응답 ${num(preview.noPhone)}건 제외)` : ''}.
          {preview.consentKeys.length > 0 ? (
            <label className="field-label" style={{ marginTop: 8, maxWidth: 360 }}>광고 수신 동의로 볼 양식 동의 항목
              <select value={consentKey} onChange={e => setConsentKey(e.target.value)}>
                <option value="">동의 기록 안 함</option>
                {preview.consentKeys.map(k => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
          ) : <div style={{ color: '#b45309', marginTop: 6 }}>이 양식에는 동의 체크 항목이 없어서 광고 수신 동의는 기록하지 않아요(알림톡만 보낼 수 있어요).</div>}
          <button className="btn primary" style={{ marginTop: 8 }} disabled={busy} onClick={() => void run()}>{busy ? '넣는 중…' : `${num(preview.customerCount)}명 넣기`}</button>
        </div>
      )}
      {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
    </div>
  );
}

/* ── 템플릿 ───────────────────────────────────────────────── */

const EMPTY_TEMPLATE = { kind: 'alimtalk' as CrmKind, name: '', body: '', buttonName: '', buttonUrl: '', providerTemplateId: '', reviewStatus: 'draft' as CrmTemplate['reviewStatus'] };

function TemplatesTab({ advertiserId, overview }: { advertiserId: string; overview: CrmOverview }) {
  const [items, setItems] = useState<CrmTemplate[]>([]);
  const [editing, setEditing] = useState<{ id?: string; value: typeof EMPTY_TEMPLATE } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setItems((await messageCrmApi.templates(advertiserId)).items); } catch (err) { setError(errText(err, '불러오지 못했어요.')); }
  }, [advertiserId]);
  useEffect(() => { void load(); }, [load]);
  const save = async () => {
    if (!editing) return;
    try { await messageCrmApi.saveTemplate(advertiserId, editing.value, editing.id); toastSaved('템플릿을 저장했어요.'); setEditing(null); void load(); }
    catch (err) { toastSaveError(err); }
  };
  const archive = async (t: CrmTemplate) => {
    if (!confirm(`'${t.name}' 템플릿을 보관할까요? 보관하면 발송에 고를 수 없어요.`)) return;
    try { await messageCrmApi.archiveTemplate(advertiserId, t.templateId, true); void load(); } catch (err) { toastSaveError(err); }
  };
  const v = editing?.value;
  const set = (patch: Partial<typeof EMPTY_TEMPLATE>) => setEditing(e => (e ? { ...e, value: { ...e.value, ...patch } } : e));
  return (
    <>
      <Card title="메시지 템플릿" right={overview.canEdit && <button className="btn primary sm" onClick={() => setEditing({ value: { ...EMPTY_TEMPLATE } })}><Plus size={14} /> 새 템플릿</button>}>
        <div style={{ ...muted, marginTop: 4 }}>
          알림톡은 주문·예약 안내 같은 정보성 문구만 쓸 수 있고, 카카오 심사를 통과해야 보내요. 광고는 브랜드 메시지나 광고 문자로 보내고,
          본문은 (광고)로 시작해야 해요. 수신거부 문구는 보낼 때 연동 설정의 문구를 끝에 자동으로 붙여요. 치환 문구: {overview.variables.join(', ')}
        </div>
        {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
        {v && (
          <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <label className="field-label">종류
                <select value={v.kind} disabled={Boolean(editing?.id)} onChange={e => set({ kind: e.target.value as CrmKind, body: isAdKind(e.target.value as CrmKind) && !v.body ? '(광고) ' : v.body, ...(isSmsKind(e.target.value as CrmKind) ? { buttonName: '', buttonUrl: '' } : {}) })}>
                  <option value="alimtalk">알림톡 (정보성, 카카오 심사)</option>
                  <option value="brand">브랜드 메시지 (광고, 채널 친구 + 수신 동의 고객)</option>
                  <option value="sms">안내 문자 (정보성)</option>
                  <option value="sms_ad">광고 문자 (수신 동의 고객)</option>
                </select>
              </label>
              <label className="field-label">템플릿 이름<input value={v.name} onChange={e => set({ name: e.target.value })} placeholder="예: 주문 접수 안내" /></label>
            </div>
            <label className="field-label" style={{ marginTop: 8 }}>본문 ({isSmsKind(v.kind) ? `${num(smsBytes(v.body))}바이트, 90까지 단문 · 2,000까지 장문` : `${num(v.body.length)}/${v.kind === 'brand' ? '1,300' : '1,000'}자`})
              <textarea rows={6} value={v.body} onChange={e => set({ body: e.target.value })} placeholder={v.kind === 'sms_ad' ? '(광고) 가게 이름과 연락처, 할인 소식' : v.kind === 'sms' ? '예약하신 날짜가 내일이에요.' : v.kind === 'brand' ? '(광고) #{이름}님, 이번 주 한정 할인 소식이에요.' : '#{이름}님, 주문이 접수됐어요.'} />
            </label>
            {isSmsKind(v.kind) && <div style={{ ...muted, marginTop: 4 }}>문자에는 이름 치환, 이모지, 버튼을 쓸 수 없어요. 주소는 본문에 적어 주세요. 할인·이벤트처럼 광고가 섞이면 광고 문자로 보내야 해요.</div>}
            {isAdKind(v.kind) && overview.settings.optOutLine && <div style={{ ...muted, marginTop: 4 }}>보낼 때 끝에 붙는 문구: {overview.settings.optOutLine}</div>}
            {!isSmsKind(v.kind) && <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 8 }}>
              <label className="field-label">버튼 이름 (선택, 14자)<input value={v.buttonName} onChange={e => set({ buttonName: e.target.value })} placeholder="자세히 보기" /></label>
              <label className="field-label">버튼 주소<input value={v.buttonUrl} onChange={e => set({ buttonUrl: e.target.value })} placeholder="https://" /></label>
            </div>}
            {v.kind === 'alimtalk' && (
              <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 8 }}>
                <label className="field-label">심사 상태
                  <select value={v.reviewStatus} onChange={e => set({ reviewStatus: e.target.value as CrmTemplate['reviewStatus'] })}>
                    <option value="draft">작성 중</option>
                    <option value="requested">심사 요청(하우투엠에 전달)</option>
                    {overview.canApprove && <option value="approved">승인됨</option>}
                    {overview.canApprove && <option value="rejected">반려됨</option>}
                  </select>
                </label>
                {overview.canApprove && <label className="field-label">카카오 템플릿 ID (발송사 화면의 값)<input value={v.providerTemplateId} onChange={e => set({ providerTemplateId: e.target.value })} placeholder="발송사 화면에서 복사" /></label>}
              </div>
            )}
            {v.kind === 'alimtalk' && <div style={{ ...muted, marginTop: 4 }}>알림톡 심사는 발송사({overview.provider.label}) 화면에서 신청하고, 승인되면 하우투엠 담당자가 템플릿 ID를 넣어요. 승인된 본문을 바꾸면 다시 심사를 받아야 해요.</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary" onClick={() => void save()}>저장</button>
              <button className="btn secondary" onClick={() => setEditing(null)}>닫기</button>
            </div>
          </div>
        )}
      </Card>
      <Card>
        {items.length === 0 ? <div style={muted}>템플릿이 없어요.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>이름</th><th>종류</th><th>상태</th><th>본문</th><th>고친 날</th>{overview.canEdit && <th />}</tr></thead>
              <tbody>
                {items.map(t => (
                  <tr key={t.templateId}>
                    <td>{t.name}</td>
                    <td>{t.kindLabel}</td>
                    <td><Badge tone={t.sendable ? 'success' : t.reviewStatus === 'rejected' ? 'danger' : 'warning'}>{t.reviewLabel}</Badge></td>
                    <td style={{ maxWidth: 360, whiteSpace: 'pre-wrap', fontSize: 12 }}>{t.body.length > 120 ? `${t.body.slice(0, 120)}…` : t.body}</td>
                    <td>{fmtTime(t.updatedAt)}</td>
                    {overview.canEdit && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn secondary sm" onClick={() => setEditing({ id: t.templateId, value: { kind: t.kind, name: t.name, body: t.body, buttonName: t.buttonName, buttonUrl: t.buttonUrl, providerTemplateId: t.providerTemplateId, reviewStatus: t.reviewStatus } })}>고치기</button>
                        {' '}<button className="btn secondary sm" onClick={() => void archive(t)}>보관</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

/* ── 발송 만들기 ─────────────────────────────────────────── */

function SendTab({ advertiserId, overview, onRequested }: { advertiserId: string; overview: CrmOverview; onRequested: () => void }) {
  const [templates, setTemplates] = useState<CrmTemplate[]>([]);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [title, setTitle] = useState('');
  const [pickedTags, setPickedTags] = useState<string[]>([]);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void messageCrmApi.templates(advertiserId).then(r => setTemplates(r.items.filter(t => t.sendable))).catch(() => setTemplates([]));
    void messageCrmApi.customers(advertiserId, { offset: 0 }).then(r => setTags(r.tags)).catch(() => setTags([]));
  }, [advertiserId]);
  const template = templates.find(t => t.templateId === templateId);
  useEffect(() => {
    if (!template) { setCount(null); return; }
    void messageCrmApi.audienceCount(advertiserId, template.kind, pickedTags).then(r => setCount(r.count)).catch(() => setCount(null));
  }, [advertiserId, template, pickedTags]);
  const scheduledDate = when === 'later' && scheduledAt ? new Date(scheduledAt) : null;
  const timeProblem = template && isAdKind(template.kind) && scheduledDate && !adWindowOk(scheduledDate) ? '광고 메시지는 한국 시간 오전 8시부터 오후 8시 50분 사이에만 보낼 수 있어요.' : '';
  const senderProblem = template && isSmsKind(template.kind) && !overview.settings.smsSender ? '연동 설정에 문자 발신번호가 없어 문자를 요청할 수 없어요.' : '';
  const optOutProblem = template && isAdKind(template.kind) && !overview.settings.optOutValid ? '연동 설정에 무료 수신거부 문구가 없어 광고 메시지를 요청할 수 없어요.' : '';
  const fullBody = template ? `${template.body}${isAdKind(template.kind) && overview.settings.optOutLine && !template.body.includes(overview.settings.optOutLine) ? `\n\n${overview.settings.optOutLine}` : ''}` : '';
  const longText = smsBytes(fullBody) > 90;
  const price = !template ? null : isSmsKind(template.kind) ? (longText ? overview.settings.lmsPrice : overview.settings.smsPrice) : template.kind === 'brand' ? overview.settings.brandPrice : overview.settings.alimtalkPrice;
  const problem = senderProblem || timeProblem || optOutProblem;
  const submit = async () => {
    if (!template) return;
    setBusy(true);
    try {
      await messageCrmApi.requestCampaign(advertiserId, { templateId, title, tags: pickedTags, scheduledAt: scheduledDate ? scheduledDate.toISOString() : null });
      toastSaved(overview.canApprove ? '발송 요청을 만들었어요. 발송 기록에서 승인하면 나가요.' : '발송을 요청했어요. 하우투엠 담당자가 승인하면 나가요.');
      setTemplateId(''); setTitle(''); setPickedTags([]);
      onRequested();
    } catch (err) { toastSaveError(err); }
    finally { setBusy(false); }
  };
  if (!overview.canEdit) return <Card><div style={muted}>발송을 요청할 권한이 없어요.</div></Card>;
  return (
    <Card title="메시지 보내기">
      <div style={{ ...muted, marginTop: 4 }}>요청한 발송은 하우투엠 담당자가 승인해야 나가요. 승인할 때 받는 사람이 정해지고, 보내기 직전에 수신거부한 고객은 다시 빼요.</div>
      {templates.length === 0 && <div style={{ fontSize: 13, color: '#b45309', marginTop: 10 }}>보낼 수 있는 템플릿이 없어요. 템플릿 탭에서 만들어 주세요(알림톡은 심사 승인 후 보낼 수 있어요).</div>}
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 12 }}>
        <label className="field-label">템플릿
          <select value={templateId} onChange={e => setTemplateId(e.target.value)}>
            <option value="">골라 주세요</option>
            {templates.map(t => <option key={t.templateId} value={t.templateId}>[{CRM_KIND_SHORT[t.kind]}] {t.name}</option>)}
          </select>
        </label>
        <label className="field-label">발송 이름 (선택)<input value={title} onChange={e => setTitle(e.target.value)} placeholder={template?.name || '예: 12월 재구매 안내'} /></label>
      </div>
      {template && (
        <>
          <div style={{ marginTop: 10, background: '#f8fafc', borderRadius: 8, padding: 12, whiteSpace: 'pre-wrap', fontSize: 13 }}>
            {fullBody}
            {template.buttonName && <div style={{ marginTop: 8 }}><Badge tone="accent">{template.buttonName}</Badge></div>}
          </div>
          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: 13 }}>받는 고객</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              {tags.length === 0 && <span style={muted}>태그가 없어요. 조건에 맞는 고객 모두에게 보내요.</span>}
              {tags.map(t => (
                <label key={t.tag} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13 }}>
                  <input type="checkbox" checked={pickedTags.includes(t.tag)} onChange={e => setPickedTags(p => (e.target.checked ? [...p, t.tag] : p.filter(x => x !== t.tag)))} />{t.tag}
                </label>
              ))}
            </div>
            <div style={{ fontSize: 13, marginTop: 6 }}>
              {pickedTags.length ? '고른 태그 중 하나라도 있는 고객' : '모든 고객'} 중 {isAdKind(template.kind) ? '광고 수신에 동의하고 수신거부하지 않은' : '수신거부하지 않은'} 고객 <b>{count === null ? '…' : `${num(count)}명`}</b>
              {count !== null && <span style={{ color: '#64748b' }}> · 예상 비용 {price === null ? '단가 미설정' : `최대 ${num(Math.round(price * count))}원`}</span>}
            </div>
            {isSmsKind(template.kind) && <div style={{ ...muted, marginTop: 4 }}>{longText ? '90바이트를 넘어 장문(LMS)으로 나가요.' : '단문(SMS)으로 나가요.'}</div>}
            {template.kind === 'brand' && <div style={{ ...muted, marginTop: 4 }}>브랜드 메시지는 카카오 채널을 친구로 추가한 고객에게만 도착해요. 친구가 아니면 실패로 남고 문자로 대신 보내지 않아요.</div>}
          </div>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12, flexWrap: 'wrap', fontSize: 13 }}>
            <label><input type="radio" checked={when === 'now'} onChange={() => setWhen('now')} /> 승인되면 바로</label>
            <label><input type="radio" checked={when === 'later'} onChange={() => setWhen('later')} /> 예약</label>
            {when === 'later' && <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} />}
          </div>
          {isAdKind(template.kind) && when === 'now' && !overview.adWindowOpen && <div style={{ fontSize: 13, color: '#b45309', marginTop: 6 }}>지금은 광고 발송 시간(08:00~20:50)이 아니라, 승인도 그 시간 안에 해야 나가요. 예약을 권해요.</div>}
          {problem && <div style={{ fontSize: 13, color: '#dc2626', marginTop: 6 }}>{problem}</div>}
          <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !count || Boolean(problem) || (when === 'later' && !scheduledAt)} onClick={() => void submit()}>
            <Send size={15} /> {busy ? '요청 중…' : '발송 요청'}
          </button>
        </>
      )}
    </Card>
  );
}

/* ── 발송 기록·결과 ───────────────────────────────────────── */

function HistoryTab({ advertiserId, overview }: { advertiserId: string; overview: CrmOverview }) {
  const [items, setItems] = useState<CrmCampaign[]>([]);
  const [open, setOpen] = useState<{ campaign: CrmCampaign; recipients: CrmRecipient[]; statusCounts: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setItems((await messageCrmApi.campaigns(advertiserId)).items); setError(''); } catch (err) { setError(errText(err, '불러오지 못했어요.')); }
  }, [advertiserId]);
  useEffect(() => { void load(); }, [load]);
  const show = async (id: string) => {
    try { setOpen(await messageCrmApi.campaign(advertiserId, id)); } catch (err) { setError(errText(err, '불러오지 못했어요.')); }
  };
  const act = async (c: CrmCampaign, action: 'approve' | 'reject' | 'cancel' | 'refresh') => {
    let note: string | undefined;
    if (action === 'approve' && !confirm(`'${c.title}'을(를) ${c.scheduledAt ? `${fmtTime(c.scheduledAt)}에` : '지금'} 보낼까요? 승인하면 실제 고객에게 메시지가 나가고 비용이 생겨요.`)) return;
    if (action === 'reject') { const r = prompt('반려 이유 (광고주에게 보여요)'); if (r === null) return; note = r; }
    if (action === 'cancel' && !confirm(`'${c.title}' 발송을 취소할까요?`)) return;
    setBusy(c.campaignId + action);
    try {
      await messageCrmApi.campaignAction(advertiserId, c.campaignId, action, note);
      toastSaved(action === 'approve' ? '승인했어요. 예약 시각이 되면 보내요.' : action === 'reject' ? '반려했어요.' : action === 'cancel' ? '취소했어요.' : '결과를 새로 가져왔어요.');
      await load();
      if (open?.campaign.campaignId === c.campaignId) await show(c.campaignId);
    } catch (err) { setError(errText(err, '처리하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const totals = useMemo(() => items.reduce((t, c) => ({ sent: t.sent + c.successCount, failed: t.failed + c.failCount, cost: t.cost + (c.cost ?? 0) }), { sent: 0, failed: 0, cost: 0 }), [items]);
  return (
    <>
      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 16 }}>
        <section className="card ops-card"><small style={muted}>성공 (최근 200건 발송)</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(totals.sent)}</div></section>
        <section className="card ops-card"><small style={muted}>실패</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(totals.failed)}</div></section>
        <section className="card ops-card"><small style={muted}>비용 (성공 × 건당 단가)</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(totals.cost)}원</div></section>
      </div>
      <Card title="발송 기록" right={<button className="btn secondary sm" onClick={() => void load()}><RefreshCw size={14} /> 새로고침</button>}>
        <div style={{ ...muted, marginTop: 4 }}>
          메시지별 매출은 아직 연동 전이에요. 버튼 주소에 utm_source=kakao_crm, utm_campaign=발송 ID를 자동으로 붙여 두었으니, GA4 연결 뒤 이 값으로 매출을 볼 수 있어요.
        </div>
        {error && <div style={{ color: '#dc2626', fontSize: 13, marginTop: 8 }}>{error}</div>}
        {items.length === 0 ? <div style={{ ...muted, marginTop: 10 }}>발송 기록이 없어요.</div> : (
          <div style={{ overflowX: 'auto', marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>발송</th><th>종류</th><th>상태</th><th>보낼 시각</th><th style={{ textAlign: 'right' }}>받는 사람</th><th style={{ textAlign: 'right' }}>성공</th><th style={{ textAlign: 'right' }}>실패</th><th style={{ textAlign: 'right' }}>비용</th><th /></tr></thead>
              <tbody>
                {items.map(c => (
                  <tr key={c.campaignId}>
                    <td><button className="link-button" style={{ background: 'none', border: 0, padding: 0, color: '#4f45e4', cursor: 'pointer', textAlign: 'left' }} onClick={() => void show(c.campaignId)}>{c.title}</button>
                      <small style={{ display: 'block', color: '#64748b' }}>요청 {c.requestedByName || '-'}{c.approvedByName ? ` · ${c.status === 'rejected' ? '반려' : '승인'} ${c.approvedByName}` : ''}</small>
                      {c.decisionNote && <small style={{ display: 'block', color: '#b45309' }}>{c.decisionNote}</small>}
                      {c.lastError && <small style={{ display: 'block', color: '#dc2626' }}>{c.lastError}</small>}
                    </td>
                    <td>{CRM_KIND_SHORT[c.kind]}</td>
                    <td><Badge tone={CAMPAIGN_TONE[c.status] ?? 'neutral'}>{c.statusLabel}</Badge></td>
                    <td>{c.scheduledAt ? fmtTime(c.scheduledAt) : '승인 즉시'}</td>
                    <td style={{ textAlign: 'right' }}>{c.recipientCount ? num(c.recipientCount) : '-'}</td>
                    <td style={{ textAlign: 'right' }}>{num(c.successCount)}</td>
                    <td style={{ textAlign: 'right' }}>{num(c.failCount)}</td>
                    <td style={{ textAlign: 'right' }}>{c.recipientCount ? won(c.cost) : '-'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {overview.canApprove && c.status === 'requested' && <>
                        <button className="btn primary sm" disabled={!overview.provider.configured || Boolean(busy)} title={overview.provider.configured ? '' : '발송 미연동'} onClick={() => void act(c, 'approve')}><Check size={14} /> 승인</button>{' '}
                        <button className="btn secondary sm" disabled={Boolean(busy)} onClick={() => void act(c, 'reject')}><X size={14} /> 반려</button>{' '}
                      </>}
                      {overview.canEdit && (c.status === 'requested' || c.status === 'approved') && <button className="btn secondary sm" disabled={Boolean(busy)} onClick={() => void act(c, 'cancel')}>취소</button>}
                      {overview.provider.configured && (c.status === 'done' || c.status === 'sending') && <button className="btn secondary sm" disabled={Boolean(busy)} onClick={() => void act(c, 'refresh')}><RefreshCw size={14} /> 결과</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && (
        <Card title={`'${open.campaign.title}' 받는 사람`} right={<button className="btn secondary sm" onClick={() => setOpen(null)}>닫기</button>}>
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, background: '#f8fafc', borderRadius: 8, padding: 10, marginTop: 8 }}>{open.campaign.body}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 13, marginTop: 8 }}>
            {Object.entries(open.statusCounts).map(([k, n]) => <span key={k}><Badge tone={RECIPIENT_TONE[k] ?? 'neutral'}>{open.recipients.find(r => r.status === k)?.statusLabel ?? k}</Badge> {num(n)}</span>)}
          </div>
          {open.recipients.length === 0 ? <div style={{ ...muted, marginTop: 8 }}>승인되면 받는 사람이 정해져요.</div> : (
            <div style={{ overflowX: 'auto', marginTop: 8 }}>
              <table className="data-table">
                <thead><tr><th>이름</th><th>번호</th><th>상태</th><th>사유</th><th>보낸 시각</th></tr></thead>
                <tbody>{open.recipients.map(r => (
                  <tr key={r.recipientId}><td>{r.name || '-'}</td><td><code>{r.phone || '삭제됨'}</code></td><td><Badge tone={RECIPIENT_TONE[r.status] ?? 'neutral'}>{r.statusLabel}</Badge></td>
                    <td style={{ fontSize: 12 }}>{[r.statusCode, r.statusMessage].filter(Boolean).join(' ') || '-'}</td><td>{fmtTime(r.sentAt)}</td></tr>
                ))}</tbody>
              </table>
              {open.campaign.recipientCount > open.recipients.length && <div style={{ ...muted, marginTop: 6 }}>실패한 사람부터 500명까지 보여요.</div>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}

/* ── 연동 설정 ───────────────────────────────────────────── */

function SettingsTab({ advertiserId, overview, reload }: { advertiserId: string; overview: CrmOverview; reload: () => void }) {
  const s = overview.settings;
  const [v, setV] = useState({ pfId: s.pfId, channelName: s.channelName, optOutLine: s.optOutLine, alimtalkPrice: s.alimtalkPrice ?? '', brandPrice: s.brandPrice ?? '', smsSender: s.smsSender, smsPrice: s.smsPrice ?? '', lmsPrice: s.lmsPrice ?? '' });
  useEffect(() => { setV({ pfId: s.pfId, channelName: s.channelName, optOutLine: s.optOutLine, alimtalkPrice: s.alimtalkPrice ?? '', brandPrice: s.brandPrice ?? '', smsSender: s.smsSender, smsPrice: s.smsPrice ?? '', lmsPrice: s.lmsPrice ?? '' }); }, [s]);
  const save = async () => {
    try { await messageCrmApi.saveSettings(advertiserId, v); toastSaved('연동 설정을 저장했어요.'); reload(); } catch (err) { toastSaveError(err); }
  };
  const ro = !overview.canApprove;
  const [check, setCheck] = useState<CrmProviderCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const runCheck = async () => {
    setChecking(true);
    try { setCheck(await messageCrmApi.providerCheck(advertiserId)); } catch (err) { setCheck(null); toastSaveError(err); } finally { setChecking(false); }
  };
  const won = (n: number | null) => (n === null ? '확인 안 됨' : `${n}원`);
  return (
    <>
      <Card title="발송사 연동">
        <div style={{ fontSize: 13, marginTop: 8 }}>
          {overview.provider.label}: {overview.provider.configured ? <Badge tone="success">연결됨</Badge> : <Badge tone="warning">발송 미연동</Badge>}
          {!overview.provider.configured && <div style={{ ...muted, marginTop: 6 }}>서버 환경 변수 {overview.provider.missing.join(', ')}가 없어요. {overview.provider.label} 계정에서 API 키를 만들어 Railway에 넣으면 연결돼요. 그 전에는 고객·템플릿은 쓸 수 있지만 아무것도 보내지 않아요.</div>}
          {overview.provider.configured && overview.canApprove && <button className="btn secondary sm" style={{ marginLeft: 8 }} disabled={checking} onClick={() => void runCheck()}>{checking ? '확인 중' : '연결 확인'}</button>}
          {check && (
            <div style={{ marginTop: 10 }}>
              <div>우리 계정 단가: 알림톡 {won(check.costs.alimtalk)}, 브랜드 메시지(텍스트) {won(check.costs.brand)}, 단문 {won(check.costs.sms)}, 장문 {won(check.costs.lms)}</div>
              {check.channels.length === 0 && <div style={{ ...muted, marginTop: 6 }}>등록된 카카오 채널이 없어요. {overview.provider.label} 화면에서 채널을 먼저 등록해 주세요.</div>}
              {check.channels.map(c => (
                <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span>{c.name} {c.channelId}</span>
                  {c.usable
                    ? <button className="btn secondary sm" onClick={() => setV({ ...v, pfId: c.id, channelName: c.channelId || c.name })}>이 채널 쓰기</button>
                    : <Badge tone="warning">보낼 수 없는 상태</Badge>}
                </div>
              ))}
              {check.senders.length === 0 && <div style={{ ...muted, marginTop: 6 }}>등록된 문자 발신번호가 없어요. {overview.provider.label} 화면에서 번호를 먼저 등록해 주세요.</div>}
              {check.senders.map(n => (
                <div key={n.number} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span>발신번호 {n.number} {n.name} {n.status && <small style={{ color: '#64748b' }}>({n.status})</small>}</span>
                  <button className="btn secondary sm" onClick={() => setV({ ...v, smsSender: n.number })}>이 번호 쓰기</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
      <Card title={`${overview.advertiserName} 카카오 채널 설정`}>
        {ro && <div style={{ ...muted, marginTop: 4 }}>이 설정은 하우투엠 담당자가 넣어요.</div>}
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 10 }}>
          <label className="field-label">발신 프로필 ID (pfId, 발송사에 채널을 연결하면 나와요)<input value={v.pfId} disabled={ro} onChange={e => setV({ ...v, pfId: e.target.value })} placeholder="발송사 화면에서 복사" /></label>
          <label className="field-label">카카오 채널 이름<input value={v.channelName} disabled={ro} onChange={e => setV({ ...v, channelName: e.target.value })} placeholder="@채널이름" /></label>
          <label className="field-label" style={{ gridColumn: '1 / -1' }}>광고 메시지 무료 수신거부 문구 (광고 끝에 붙어요)
            <input value={v.optOutLine} disabled={ro} onChange={e => setV({ ...v, optOutLine: e.target.value })} placeholder="무료수신거부 080-123-4567" />
          </label>
          <label className="field-label">알림톡 건당 단가(원, 광고주 청구 기준)<input value={String(v.alimtalkPrice)} disabled={ro} onChange={e => setV({ ...v, alimtalkPrice: e.target.value })} placeholder="예: 9" /></label>
          <label className="field-label">브랜드 메시지 건당 단가(원)<input value={String(v.brandPrice)} disabled={ro} onChange={e => setV({ ...v, brandPrice: e.target.value })} placeholder="예: 20" /></label>
          <label className="field-label">문자 발신번호 (센드온에 등록된 번호)<input value={v.smsSender} disabled={ro} onChange={e => setV({ ...v, smsSender: e.target.value })} placeholder="예: 0212345678" /></label>
          <label className="field-label">단문(SMS) 건당 단가(원)<input value={String(v.smsPrice)} disabled={ro} onChange={e => setV({ ...v, smsPrice: e.target.value })} placeholder="예: 10" /></label>
          <label className="field-label">장문(LMS) 건당 단가(원)<input value={String(v.lmsPrice)} disabled={ro} onChange={e => setV({ ...v, lmsPrice: e.target.value })} placeholder="예: 30" /></label>
        </div>
        {!s.optOutValid && <div style={{ fontSize: 13, color: '#b45309', marginTop: 8 }}>수신거부 문구가 없으면 광고 메시지를 보낼 수 없어요. 080 무료 수신거부 번호를 넣어 주세요.</div>}
        {!ro && <button className="btn primary" style={{ marginTop: 10 }} onClick={() => void save()}>저장</button>}
      </Card>
    </>
  );
}

/* ── 화면 ──────────────────────────────────────────────── */

export function MessageCrmPage({ tab = 'customers' }: { tab?: MessageCrmTab }) {
  const [advertisersRaw] = useAdvertisers();
  const { filterValue } = useAdvertiserFilter();
  const advertisers = useMemo(() => [...advertisersRaw].filter(a => matchesAdvertiserFilter(a.name, filterValue)).sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertisersRaw, filterValue]);
  const own = useOwnAdvertiser(advertisersRaw);
  const [advertiserId, setAdvertiserId] = useState(() => { try { return sessionStorage.getItem(STORAGE_KEY) || ''; } catch { return ''; } });
  // 광고주 계정·상단 필터로 한 곳만 남으면 그 광고주로 고정해요. 범위 밖 광고주는 풀어요.
  useEffect(() => {
    if (own) { if (advertiserId !== String(own.id)) setAdvertiserId(String(own.id)); return; }
    if (advertisers.length === 1 && advertiserId !== String(advertisers[0].id)) { setAdvertiserId(String(advertisers[0].id)); return; }
    if (advertiserId && advertisersRaw.length && !advertisers.some(a => String(a.id) === advertiserId)) setAdvertiserId('');
  }, [own, advertisers, advertisersRaw.length, advertiserId]);
  useEffect(() => { try { sessionStorage.setItem(STORAGE_KEY, advertiserId); } catch { /* 무시 */ } }, [advertiserId]);
  const [overview, setOverview] = useState<CrmOverview | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce(n => n + 1), []);
  useEffect(() => {
    if (!advertiserId) { setOverview(null); return; }
    let alive = true;
    messageCrmApi.overview(advertiserId)
      .then(r => { if (alive) { setOverview(r); setLocked(false); setError(''); } })
      .catch(err => { if (!alive) return; if (isCrmPlanError(err)) { setLocked(true); return; } setError(errText(err, '불러오지 못했어요.')); setOverview(null); });
    return () => { alive = false; };
  }, [advertiserId, nonce]);
  const [historyKey, setHistoryKey] = useState(0);
  const fixed = Boolean(own) || advertisers.length === 1;

  return (
    <div>
      <PageHeader title="카카오 메시지 CRM" description="고객 명단과 광고 수신 동의를 관리하고, 카카오 알림톡과 브랜드 메시지(광고)를 예약해서 보내요. 발송은 하우투엠 담당자가 승인해야 나가요." />
      {!fixed && (
        <section className="card ops-card" style={{ marginBottom: 16 }}>
          <div className="ops-toolbar">
            <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
              <option value="">광고주를 골라 주세요</option>
              {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        </section>
      )}
      {locked && <PaidPlanLockedPage title={PLAN_NOTICE.title} body={PLAN_NOTICE.body} />}
      {!advertiserId && !locked && <section className="card ops-card" style={muted}>광고주를 고르면 고객 명단과 발송 기록이 보여요.</section>}
      {error && <section className="card ops-card" style={{ color: '#dc2626', fontSize: 13, marginBottom: 16 }}>{error}</section>}
      {overview && !locked && (
        <>
          {!overview.provider.configured && (
            <section className="card ops-card" style={{ marginBottom: 16, borderColor: '#f59e0b' }}>
              <strong>발송 미연동</strong>
              <div style={{ ...muted, marginTop: 4 }}>아직 발송사({overview.provider.label}) 키가 서버에 없어서 메시지를 보낼 수 없어요. 고객 명단·템플릿·발송 요청은 미리 준비할 수 있어요.</div>
            </section>
          )}
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 16 }}>
            <section className="card ops-card"><small style={muted}>전체 고객</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(overview.counts.total)}</div></section>
            <section className="card ops-card"><small style={muted}>광고 수신 동의</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(overview.counts.consented)}</div></section>
            <section className="card ops-card"><small style={muted}>수신거부</small><div style={{ fontSize: 22, fontWeight: 800 }}>{num(overview.counts.opted_out)}</div></section>
          </div>
          {tab === 'customers' && <CustomersTab advertiserId={advertiserId} overview={overview} reload={reload} />}
          {tab === 'templates' && <TemplatesTab advertiserId={advertiserId} overview={overview} />}
          {tab === 'send' && <SendTab advertiserId={advertiserId} overview={overview} onRequested={() => setHistoryKey(k => k + 1)} />}
          {(tab === 'history' || (tab === 'send' && historyKey > 0)) && <HistoryTab key={historyKey} advertiserId={advertiserId} overview={overview} />}
          {tab === 'settings' && <SettingsTab advertiserId={advertiserId} overview={overview} reload={reload} />}
        </>
      )}
    </div>
  );
}
