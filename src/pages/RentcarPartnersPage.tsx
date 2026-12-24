import { useEffect, useState, type FormEvent } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel, ControlStatus } from '../control/ControlUi';
import { errMsg, json, timeText } from '../features/howtocar/shared';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';

/** 하우투카 > 상담 업체 (회사 직원 전용): 상담 업체를 등록하고 업체마다 로그인 아이디를 발급합니다. */
type Partner = { id: string; name: string; active: boolean };
type Account = { id: string; loginId: string; name: string; status: string; partnerId: string; lastLoginAt: string | null };
const EMPTY = { partnerId: '', loginId: '', name: '', password: '' };

export function RentcarPartnersPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState('');
  const [partnerName, setPartnerName] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [resetId, setResetId] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));

  const refresh = async () => {
    try {
      const [p, a] = await Promise.all([apiFetch<{ partners: Partner[] }>('/rentcar/partners'), apiFetch<{ accounts: Account[] }>('/rentcar/accounts')]);
      setPartners(p.partners); setAccounts(a.accounts); setError('');
    } catch (e) { setError(errMsg(e)); setPartners([]); }
  };
  useEffect(() => { void refresh(); }, []);

  /** 저장하고 목록을 다시 읽습니다. 성공하면 true */
  const run = async (path: string, init: RequestInit, done: string) => {
    try { await apiFetch(path, init); showToast(done); await refresh(); return true; } catch (e) { showToast(errMsg(e), 'error'); return false; }
  };
  const addPartner = async (e: FormEvent) => { e.preventDefault(); if (await run('/rentcar/partners', json('POST', { name: partnerName }), '업체를 등록했어요.')) setPartnerName(''); };
  const addAccount = async (e: FormEvent) => { e.preventDefault(); if (await run('/rentcar/accounts', json('POST', form), '아이디를 발급했어요. 비밀번호와 함께 업체에 전해 주세요.')) setForm(EMPTY); };
  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(`/rentcar/accounts/${resetId}`, json('PATCH', { password: resetPassword }), '비밀번호를 바꿨어요.')) { setResetId(''); setResetPassword(''); }
  };
  const remove = (a: Account) => { if (window.confirm(`${a.loginId} 계정을 삭제할까요? 상담 기록은 남아요.`)) void run(`/rentcar/accounts/${a.id}`, json('DELETE'), '계정을 삭제했어요.'); };

  return (
    <div className="ctrl-page">
      <PageHeader title="상담 업체" description="업체를 등록하고 로그인 아이디를 발급해요. 업체는 유니버스 로그인 화면에서 로그인하고, 자기에게 배정된 상담만 봐요." />
      {error && <ControlEmpty>{error}</ControlEmpty>}
      <ControlPanel title="업체" description="켜 둔 업체 이름이 하우투카의 정보 제공 동의 문구에 그대로 나와요. 사업자 이름을 정확히 적어 주세요. 끄면 새 신청에는 배정할 수 없고, 이미 배정한 상담과 계정은 그대로예요.">
        <div className="hc-filters">
          {(partners || []).map(p => (
            <label key={p.id} className="hc-field" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" style={{ flex: 'none' }} checked={p.active} onChange={() => void run(`/rentcar/partners/${p.id}`, json('PATCH', { active: !p.active }), p.active ? '업체를 껐어요.' : '업체를 켰어요.')} />{p.name}
            </label>
          ))}
        </div>
        <form className="hc-filters" onSubmit={e => void addPartner(e)}>
          <input className="hc-field" aria-label="새 업체 이름" placeholder="새 업체 이름" value={partnerName} maxLength={60} onChange={e => setPartnerName(e.target.value)} />
          <button type="submit" className="btn secondary" disabled={!partnerName.trim()}>업체 등록</button>
        </form>
      </ControlPanel>

      <ControlPanel title="아이디 발급" description="업체 한 곳에 아이디를 여러 개 줄 수 있어요. 담당자마다 따로 발급하면 누가 상담했는지 남아요.">
        <form className="hc-form" onSubmit={e => void addAccount(e)}>
          <label>업체<select className="hc-field" required value={form.partnerId} onChange={set('partnerId')}><option value="">골라 주세요</option>{(partners || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>아이디<input className="hc-field" required autoComplete="off" autoCapitalize="none" placeholder="영문 소문자·숫자 4자 이상" value={form.loginId} onChange={set('loginId')} /></label>
          <label>담당자 이름<input className="hc-field" required maxLength={100} value={form.name} onChange={set('name')} /></label>
          <label>처음 비밀번호<input className="hc-field" required type="text" autoComplete="off" minLength={8} placeholder="8자 이상" value={form.password} onChange={set('password')} /></label>
          <button type="submit" className="btn primary">아이디 발급</button>
        </form>
      </ControlPanel>

      <ControlPanel title="발급한 아이디">
        {partners === null ? <ControlEmpty>불러오는 중...</ControlEmpty> : !accounts.length ? <ControlEmpty>아직 발급한 아이디가 없어요.</ControlEmpty> : (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>업체</th><th>아이디</th><th>담당자</th><th>상태</th><th>마지막 로그인</th><th>관리</th></tr></thead>
              <tbody>
                {accounts.map(a => (
                  <tr key={a.id}>
                    <td data-label="업체"><b>{partners.find(p => p.id === a.partnerId)?.name || '-'}</b></td>
                    <td data-label="아이디">{a.loginId}</td>
                    <td data-label="담당자">{a.name}</td>
                    <td data-label="상태"><ControlStatus tone={a.status === 'active' ? 'success' : 'neutral'}>{a.status === 'active' ? '사용 중' : '사용 중지'}</ControlStatus></td>
                    <td data-label="마지막 로그인">{a.lastLoginAt ? timeText(a.lastLoginAt) : '아직 없음'}</td>
                    <td>
                      {resetId === a.id ? (
                        <form className="hc-filters" style={{ margin: 0 }} onSubmit={e => void savePassword(e)}>
                          <input className="hc-field" aria-label={`${a.loginId} 새 비밀번호`} type="text" autoComplete="off" autoFocus required minLength={8} placeholder="새 비밀번호 8자 이상" value={resetPassword} onChange={e => setResetPassword(e.target.value)} />
                          <button type="submit" className="btn primary">저장</button><button type="button" className="btn secondary" onClick={() => { setResetId(''); setResetPassword(''); }}>취소</button>
                        </form>
                      ) : (
                        <div className="hc-filters" style={{ margin: 0 }}>
                          <button type="button" className="btn secondary" onClick={() => { setResetId(a.id); setResetPassword(''); }}>비밀번호 바꾸기</button>
                          <button type="button" className="btn secondary" onClick={() => void run(`/rentcar/accounts/${a.id}`, json('PATCH', { status: a.status === 'active' ? 'disabled' : 'active' }), a.status === 'active' ? '사용을 중지했어요.' : '다시 쓸 수 있어요.')}>{a.status === 'active' ? '사용 중지' : '다시 사용'}</button>
                          <button type="button" className="btn secondary" onClick={() => remove(a)}>삭제</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ControlPanel>
    </div>
  );
}
