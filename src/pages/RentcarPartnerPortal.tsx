import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { AccountForm, AccountTable, CarCell, ConditionCell, ConsultSelect, ConsultSummary, CustomerCell, MemoButton, errMsg, json, leadSummary, matchesQuery, saveWithToast, timeText, type Account, type ConsultStatus, type LeadBase } from '../features/howtocar/shared';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';

/**
 * 하우투카 상담 업체 계정이 로그인하면 유니버스 메뉴 없이 이 화면만 봅니다.
 * 서버가 업체 관리자에게는 자기 업체에 배정된 상담을, 영업사원에게는 나눠받은 상담만 돌려줍니다.
 */
type Lead = LeadBase & { assignedAt: string | null; salesUserId: string | null };
type LeadPatch = { consultStatus?: ConsultStatus; consultMemo?: string; salesUserId?: string | null };
type PortalData = { partnerName: string; manager: boolean; sales: Account[]; leads: Lead[] };

/** 업체 관리자가 영업사원 아이디를 만들고 관리하는 곳 */
function SalesPanel({ sales, onDone }: { sales: Account[]; onDone: () => Promise<void> }) {
  return (
    <ControlPanel title="영업사원" description="영업사원은 이 화면과 같은 주소에서 자기 아이디로 로그인하고, 나눠받은 상담만 봐요. 그만둔 영업사원은 바로 사용 중지해 주세요.">
      <AccountForm nameLabel="영업사원 이름" submitLabel="아이디 만들기" onCreate={async value => {
        const ok = await saveWithToast('/rentcar-partner/sales', json('POST', value), '아이디를 만들었어요. 비밀번호와 함께 전해 주세요.');
        if (ok) await onDone();
        return ok;
      }} />
      <div style={{ height: 14 }} />
      {sales.length ? <AccountTable accounts={sales} base="/rentcar-partner/sales" nameLabel="이름" onDone={onDone} /> : <ControlEmpty>아직 만든 영업사원 아이디가 없어요.</ControlEmpty>}
    </ControlPanel>
  );
}

function PasswordForm({ onClose }: { onClose: () => void }) {
  const { replaceToken } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    try {
      const r = await apiFetch<{ token?: string }>('/auth/change-password', json('POST', { currentPassword: current, newPassword: next }));
      if (r.token) replaceToken(r.token);
      showToast('비밀번호를 바꿨어요.'); onClose();
    } catch (err) { setError(errMsg(err)); }
  };
  return (
    <ControlPanel title="비밀번호 바꾸기" description="바꾸면 다른 기기의 로그인은 끊겨요.">
      {error && <p className="hc-error" role="alert">{error}</p>}
      <form className="hc-form" onSubmit={e => void submit(e)}>
        <label>지금 비밀번호<input className="hc-field" type="password" required autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></label>
        <label>새 비밀번호<input className="hc-field" type="password" required minLength={8} autoComplete="new-password" placeholder="8자 이상" value={next} onChange={e => setNext(e.target.value)} /></label>
        <button type="submit" className="btn primary">바꾸기</button><button type="button" className="btn secondary" onClick={onClose}>취소</button>
      </form>
    </ControlPanel>
  );
}

export function RentcarPartnerPortal() {
  const { user, logout } = useAuth();
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [info, setInfo] = useState<Omit<PortalData, 'leads'>>({ partnerName: '', manager: false, sales: [] });
  const { partnerName, manager, sales } = info;
  const [error, setError] = useState('');
  const [consult, setConsult] = useState<ConsultStatus | ''>('');
  const [query, setQuery] = useState('');
  const [salesFilter, setSalesFilter] = useState('');
  const [panel, setPanel] = useState<'sales' | 'password' | null>(null);

  const refresh = async () => {
    try {
      const { leads: list, ...rest } = await apiFetch<PortalData>('/rentcar-partner/leads');
      setLeads(list); setInfo(rest); setError('');
    } catch (e) { setError(errMsg(e)); setLeads(list => list ?? []); }
  };
  useEffect(() => { void refresh(); }, []);

  const filtered = (leads || []).filter(l => matchesQuery(l, query) && (!salesFilter || (salesFilter === 'none' ? !l.salesUserId : l.salesUserId === salesFilter)));
  const visible = consult ? filtered.filter(l => l.consultStatus === consult) : filtered;
  // 메모를 적고 바로 상태를 누르면 저장 두 건이 겹칩니다. 순서대로 보내 늦게 온 옛 응답이 화면을 덮지 않게 합니다.
  const saving = useRef<Promise<void>>(Promise.resolve());
  const update = (lead: Lead, patch: LeadPatch) => {
    saving.current = saving.current.then(() => save(lead, patch));
    return saving.current;
  };
  const save = async (lead: Lead, patch: LeadPatch) => {
    try {
      const next = await apiFetch<Lead>(`/rentcar-partner/leads/${lead.id}`, json('PATCH', patch));
      setLeads(list => (list || []).map(l => (l.id === lead.id ? next : l)));
      showToast('저장했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); }
  };
  const copy = async (l: Lead) => {
    try { await navigator.clipboard.writeText(leadSummary(l)); showToast('상담 내용을 복사했어요.'); } catch { showToast('복사하지 못했어요.', 'error'); }
  };

  return (
    <div className="hc-portal">
      <header className="hc-portal-bar">
        <strong>하우투카 상담 DB{partnerName && ` · ${partnerName}`}</strong>
        <span className="hc-sub">{user?.name}{leads && (manager ? ' (업체 관리자)' : ' (영업사원)')}</span>
        {manager && <button type="button" className="btn secondary" aria-expanded={panel === 'sales'} onClick={() => setPanel(v => (v === 'sales' ? null : 'sales'))}>영업사원 관리</button>}
        <button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button>
        <button type="button" className="btn secondary" aria-expanded={panel === 'password'} onClick={() => setPanel(v => (v === 'password' ? null : 'password'))}>비밀번호 바꾸기</button>
        <button type="button" className="btn secondary" onClick={logout}>로그아웃</button>
      </header>
      <main className="hc-portal-body">
        {panel === 'password' && <PasswordForm onClose={() => setPanel(null)} />}
        {panel === 'sales' && manager && <SalesPanel sales={sales} onDone={refresh} />}
        <ConsultSummary leads={filtered} value={consult} onChange={setConsult} />
        <ControlPanel title="배정받은 상담" description="고객 정보는 장기렌트 견적 상담에만 써 주세요. 이름과 연락처는 신청한 지 1년이 지나면 자동으로 지워져요. 12월 24일에 1년으로 바꾸기 전 신청은 3개월이에요.">
          <div className="hc-filters">
            <input type="search" className="hc-field" aria-label="이름, 연락처, 차종, 메모 검색" placeholder="이름·연락처·차종·메모 검색" value={query} onChange={e => setQuery(e.target.value)} />
            {manager && <select className="hc-field" aria-label="영업사원으로 거르기" value={salesFilter} onChange={e => setSalesFilter(e.target.value)}>
              <option value="">모든 영업사원</option><option value="none">나눠주기 전</option>{sales.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>}
            <span role="status">{visible.length}건</span>
          </div>
          {error && <p className="hc-error" role="alert">{error}</p>}
          {leads === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
          {leads !== null && !error && !visible.length && <ControlEmpty>{leads.length ? '조건에 맞는 상담이 없어요.' : manager ? '아직 배정받은 상담이 없어요.' : '아직 나눠받은 상담이 없어요.'}</ControlEmpty>}
          {visible.length > 0 && (
            <div className="hc-wrap">
              <table className="hc-table">
                <thead><tr><th>번호</th><th>배정일</th>{manager && <th>영업사원</th>}<th>차종</th><th>고객</th><th>조건</th><th>상담 메모</th><th>상태</th><th>관리</th></tr></thead>
                <tbody>
                  {visible.map(l => (
                    <tr key={l.id}>
                      <td data-label="번호">{l.id}</td>
                      <td data-label="배정일" className="hc-nowrap">{timeText(l.assignedAt || l.createdAt)}</td>
                      {manager && <td data-label="영업사원"><select className="hc-field" aria-label={`${l.name || l.id} 영업사원`} value={l.salesUserId || ''} disabled={l.erased} onChange={e => void update(l, { salesUserId: e.target.value || null })}>
                        <option value="">나눠주기 전</option>
                        {sales.filter(s => s.status === 'active' || s.id === l.salesUserId).map(s => <option key={s.id} value={s.id} disabled={s.status !== 'active'}>{s.name}{s.status !== 'active' && ' (사용 중지)'}</option>)}
                      </select></td>}
                      <td data-label="차종" style={{ minWidth: 200 }}><CarCell lead={l} /></td>
                      <td data-label="고객" className="hc-nowrap"><CustomerCell lead={l} /></td>
                      <td data-label="조건" style={{ minWidth: 140 }}><ConditionCell lead={l} /></td>
                      <td data-label="상담 메모"><textarea key={l.consultMemo || ''} className="hc-field" aria-label={`${l.name} 상담 메모`} defaultValue={l.consultMemo || ''} maxLength={2000} disabled={l.erased} placeholder="상담 내용을 적어 주세요"
                        onBlur={e => { if (e.target.value !== (l.consultMemo || '')) void update(l, { consultMemo: e.target.value }); }} /></td>
                      <td data-label="상태"><ConsultSelect lead={l} onChange={consultStatus => void update(l, { consultStatus })} /></td>
                      <td>{!l.erased && <div className="hc-actions"><MemoButton lead={l} /><button type="button" className="btn secondary" onClick={() => void copy(l)}>복사</button></div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ControlPanel>
      </main>
    </div>
  );
}
