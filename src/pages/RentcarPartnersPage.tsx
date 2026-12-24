import { useEffect, useState, type FormEvent } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { AccountForm, AccountTable, errMsg, json, saveWithToast, type Account } from '../features/howtocar/shared';
import { apiFetch } from '../hooks/useApi';

/** 하우투카 > 상담 업체 (회사 직원 전용): 상담 업체를 등록하고 업체마다 관리자 아이디를 발급합니다. 영업사원 아이디는 업체가 직접 만듭니다. */
type Partner = { id: string; name: string; active: boolean };
type PartnerAccount = Account & { partnerId: string; sales: boolean };

export function RentcarPartnersPage() {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [accounts, setAccounts] = useState<PartnerAccount[]>([]);
  const [error, setError] = useState('');
  const [partnerName, setPartnerName] = useState('');
  const [partnerId, setPartnerId] = useState('');

  const refresh = async () => {
    try {
      const [p, a] = await Promise.all([apiFetch<{ partners: Partner[] }>('/rentcar/partners'), apiFetch<{ accounts: PartnerAccount[] }>('/rentcar/accounts')]);
      setPartners(p.partners); setAccounts(a.accounts); setError('');
    } catch (e) { setError(errMsg(e)); setPartners([]); }
  };
  useEffect(() => { void refresh(); }, []);

  /** 저장하고 목록을 다시 읽습니다. 성공하면 true */
  const run = async (path: string, init: RequestInit, done: string) => { const ok = await saveWithToast(path, init, done); if (ok) await refresh(); return ok; };
  const addPartner = async (e: FormEvent) => { e.preventDefault(); if (await run('/rentcar/partners', json('POST', { name: partnerName }), '업체를 등록했어요.')) setPartnerName(''); };

  return (
    <div className="ctrl-page">
      <PageHeader title="상담 업체" description="업체를 등록하고 업체 관리자 아이디를 발급해요. 업체 관리자는 배정받은 상담을 보고, 영업사원 아이디를 직접 만들어 상담을 나눠줘요." />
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

      <ControlPanel title="업체 관리자 아이디 발급" description="업체 관리자는 유니버스 로그인 화면에서 로그인해요. 그 업체에 배정된 상담을 모두 볼 수 있으니 업체 책임자에게만 주세요.">
        <AccountForm nameLabel="담당자 이름" submitLabel="아이디 발급" onCreate={value => run('/rentcar/accounts', json('POST', { ...value, partnerId }), '아이디를 발급했어요. 비밀번호와 함께 업체에 전해 주세요.')}>
          <label>업체<select className="hc-field" required value={partnerId} onChange={e => setPartnerId(e.target.value)}><option value="">골라 주세요</option>{(partners || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </AccountForm>
      </ControlPanel>

      <ControlPanel title="발급한 아이디" description="업체가 만든 영업사원 아이디도 여기에 보여요.">
        {partners === null ? <ControlEmpty>불러오는 중...</ControlEmpty> : !accounts.length ? <ControlEmpty>아직 발급한 아이디가 없어요.</ControlEmpty> : (
          <AccountTable accounts={accounts} base="/rentcar/accounts" nameLabel="이름" onDone={refresh}
            group={{ label: '업체', render: a => <><b>{partners.find(p => p.id === a.partnerId)?.name || '-'}</b><span className="hc-sub">{a.sales ? '영업사원' : '업체 관리자'}</span></> }} />
        )}
      </ControlPanel>
    </div>
  );
}
