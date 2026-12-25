import { Suspense, lazy, useState, type FormEvent, type ReactNode } from 'react';
import { ControlStatus } from '../../control/ControlUi';
import { apiFetch } from '../../hooks/useApi';
import { showToast } from '../../utils/saveToast';

/** 하우투카 상담 DB(회사 직원)와 상담 업체 화면이 같이 쓰는 타입·표시 도구 */

export type ConsultStatus = 'waiting' | 'no_answer' | 'prospect' | 'low_credit' | 'refused' | 'credit_denied' | 'not_needed' | 'wrong_number';
/** 고객이 다른 업체에서 받은 견적을 점검한 결과. 금액은 원 단위, missing은 항목 키입니다. */
export type QuoteCheck = { car: string; monthly: number | null; months: number | null; prepay: number | null; deposit: number | null; missing: string[] };
export type LeadBase = {
  id: string; name: string; phone: string; customerType: string; term: string; km: string; timing: string;
  car: string; engine: string | null; trim: string | null; options: string[]; priceManwon: number | null;
  need: string | null; check: QuoteCheck | null; createdAt: string; erased: boolean;
  consultStatus: ConsultStatus; consultMemo: string | null; consultedAt: string | null;
  contactChannel: string | null; contactTime: string | null; monthlyBudget: string | null; prepayPlan: string | null;
  /** 고객이 신청할 때 화면에서 본 월 추정 조건과 금액(만원) */
  estimateSeen: { months: number; prepayPct: number; depositPct: number; km: number; monthlyManwon: number } | null;
  /** AI가 함께 추천한 차 전부(두 대 이상일 때만). 고객이 고른 차는 chosen, 못 골랐으면 모두 false. 2026-12-25 전 신청에는 없습니다. */
  aiPicks: AiPick[] | null;
  /** 리스 / 장기렌트 / 아직 모름. 2026-12-25 전 신청에는 없습니다. */
  contractType?: string | null;
  /** 함께 추천받은 차의 출처: AI 채팅(ai) 또는 첫 화면 조건 찾기(site) */
  picksFrom?: 'ai' | 'site';
  /** 추천 링크로 들어온 신청의 소개한 분. 업체 화면에는 본인과 고객이 모두 동의했을 때만 옵니다. */
  referrer: Referrer | null;
};
export type Referrer = { name: string; gender: string | null; ageGroup: string | null; agreed: boolean };
export type AiPick = { car: string; engine: string; trim: string; priceManwon: number; monthlyManwon: number | null; chosen: boolean };

/** 상담 상태 이름과 색(구글 시트에서 쓰던 색에 맞춤). 값은 서버 lib/rentcarLeads.mjs의 CONSULT_STATUS와 같습니다. */
export const CONSULT_STATUS: Record<ConsultStatus, { label: string; bg: string; fg: string }> = {
  waiting: { label: '대기중', bg: '#1f4fa3', fg: '#eaf2ff' },
  no_answer: { label: '부재중', bg: '#b4c8e4', fg: '#22344f' },
  prospect: { label: '가망고객', bg: '#d3edbf', fg: '#1f5a23' },
  low_credit: { label: '저신용', bg: '#ffcba8', fg: '#7a3208' },
  refused: { label: '상담거부', bg: '#733c0c', fg: '#ffe6d0' },
  credit_denied: { label: '심사거절', bg: '#b01717', fg: '#ffe9e7' },
  not_needed: { label: '필요없음', bg: '#3b3d42', fg: '#f3f3f5' },
  wrong_number: { label: '없는번호', bg: '#646d79', fg: '#ffffff' },
};
const STATUS_KEYS = Object.keys(CONSULT_STATUS) as ConsultStatus[];

export const json = (method: string, body?: unknown) => ({ method, ...(body ? { body: JSON.stringify(body) } : {}) });
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : '요청을 처리하지 못했어요.');
export const phoneText = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
export const timeText = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const carText = (l: LeadBase) => [l.car, l.engine, l.trim].filter(Boolean).join(' ');
export const priceText = (l: LeadBase) => (l.priceManwon ? `${l.priceManwon.toLocaleString('ko-KR')}만 원` : '');
export const checkText = (c: QuoteCheck) => [
  c.car, c.monthly && `월 ${c.monthly.toLocaleString('ko-KR')}원`, c.months && `${c.months}개월`, c.prepay && `선납금 ${c.prepay.toLocaleString('ko-KR')}원`, c.deposit && `보증금 ${c.deposit.toLocaleString('ko-KR')}원`,
].filter(Boolean).join(', ');

const pickText = (p: AiPick) => [p.car, p.engine, p.trim].join(' ');
export const pickPrice = (p: AiPick) => [`${p.priceManwon.toLocaleString('ko-KR')}만 원`, p.monthlyManwon && `예상 월 ${p.monthlyManwon.toLocaleString('ko-KR')}만 원`].filter(Boolean).join(', ');
/** 추천받은 차를 한 줄에 한 대씩 */
export const picksText = (picks: AiPick[]) => picks.map(p => `${p.chosen ? '[고른 차] ' : ''}${pickText(p)}, ${pickPrice(p)}`).join('\n');
/** 추천받은 차가 여러 대인데 아직 고르지 않은 신청 */
export const undecided = (l: LeadBase) => Boolean(l.aiPicks) && !l.aiPicks!.some(p => p.chosen);

/** 예: 40대 남성. 밝히지 않은 성별은 뺍니다. */
export const aboutPerson = (gender: string | null, ageGroup: string | null) => [ageGroup, gender !== '밝히지 않음' && gender].filter(Boolean).join(' ');
export const referrerText = (r: Referrer) => {
  const about = r.agreed ? aboutPerson(r.gender, r.ageGroup) : '이름 안내 동의 전';
  return `${r.name}님${about ? ` (${about})` : ''}`;
};

/** 고객이 정하지 않은 칸('상담에서 정할게요' 등)은 빼고 조건을 한 줄로 씁니다. */
const UNSET = new Set(['상담에서 정할게요', '상담 후 결정', '아직 모름']);
export const conditionParts = (l: LeadBase) => [l.contractType, l.customerType, l.term, l.km && `연 ${l.km}`, l.timing].filter((v): v is string => Boolean(v) && !UNSET.has(String(v)) && v !== '연 상담에서 정할게요');

/** 이름·연락처·차종·메모 검색 */
export function matchesQuery(l: LeadBase, query: string, extra = ''): boolean {
  const q = query.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
  return !q || `${l.name} ${carText(l)} ${(l.aiPicks || []).map(pickText).join(' ')} ${l.consultMemo || ''} ${l.referrer?.name || ''} ${extra}`.toLowerCase().includes(q) || (digits.length > 2 && l.phone.includes(digits));
}

/** 카톡·문자로 보내기 좋은 상담 내용 */
export function leadSummary(l: LeadBase): string {
  const car = l.aiPicks ? [`추천받은 차 ${l.aiPicks.length}대${undecided(l) ? ' (아직 못 정함)' : ''}:\n${picksText(l.aiPicks)}`]
    : [`차량: ${carText(l)}`, l.options.length ? `옵션: ${l.options.join(', ')}` : '', priceText(l) ? `차량 가격: ${priceText(l)}` : ''];
  return [`이름: ${l.name}`, `연락처: ${phoneText(l.phone)}`, l.referrer ? `소개한 분: ${referrerText(l.referrer)}` : '', ...car, conditionParts(l).length ? `조건: ${conditionParts(l).join(', ')}` : '',
    l.need ? `고객이 적은 조건: ${l.need}` : '', l.check && checkText(l.check) ? `지금 받은 견적: ${checkText(l.check)}` : ''].filter(Boolean).join('\n');
}

export function CustomerCell({ lead }: { lead: LeadBase }) {
  return lead.erased ? <span className="hc-sub">보관 기간이 지나 삭제됨</span> : <><b>{lead.name}</b><a className="hc-tel" href={`tel:${lead.phone}`}>{phoneText(lead.phone)}</a>{lead.referrer && <span className="hc-sub">소개: {referrerText(lead.referrer)}</span>}</>;
}

export function CarCell({ lead }: { lead: LeadBase }) {
  const picks = lead.aiPicks;
  return <>{picks ? <><span className="hc-sub">{lead.picksFrom === 'site' ? '첫 화면에서 추천받은 차' : 'AI가 추천한 차'} {picks.length}대{undecided(lead) && ', 아직 못 정함'}</span>
    <ul className="hc-picks">{picks.map(p => <li key={pickText(p)} className={p.chosen ? 'is-chosen' : undefined}>{p.chosen && <em>고른 차</em>}<b>{pickText(p)}</b><span className="hc-sub">{pickPrice(p)}</span></li>)}</ul></>
    : <><b>{carText(lead)}</b>{priceText(lead) && <span className="hc-sub">{priceText(lead)}</span>}
      <span className="hc-sub">{lead.options.join(', ') || (lead.engine ? '추가 옵션 없음' : '차종만 선택')}</span></>}
    {lead.need && <span className="hc-sub">고객이 적은 조건: {lead.need}</span>}
    {lead.check && <span className="hc-sub">지금 받은 견적: {checkText(lead.check) || '금액을 찾지 못함'}</span>}</>;
}

export function ConditionCell({ lead }: { lead: LeadBase }) {
  const parts = conditionParts(lead);
  return parts.length ? <>{parts.slice(0, 2).join(', ')}{parts.length > 2 && <span className="hc-sub">{parts.slice(2).join(', ')}</span>}</> : <span className="hc-sub">조건은 상담에서 정하기로 함</span>;
}

/** 상담 상태를 색으로 보여 주고 바로 바꾸는 고르기 상자 */
export function ConsultSelect({ lead, onChange }: { lead: LeadBase; onChange: (status: ConsultStatus) => void }) {
  const { bg, fg } = CONSULT_STATUS[lead.consultStatus];
  return <select className="hc-chip" style={{ backgroundColor: bg, color: fg }} aria-label={`${lead.name || lead.id} 상담 상태`} value={lead.consultStatus} disabled={lead.erased} onChange={e => onChange(e.target.value as ConsultStatus)}>
    {STATUS_KEYS.map(k => <option key={k} value={k}>{CONSULT_STATUS[k].label}</option>)}
  </select>;
}

/** 상태별 건수. 누르면 그 상태만 보고, 다시 누르면 전체를 봅니다. */
export function ConsultSummary({ leads, value, onChange }: { leads: LeadBase[]; value: ConsultStatus | ''; onChange: (status: ConsultStatus | '') => void }) {
  return <div className="hc-summary" role="group" aria-label="상담 상태별 보기">
    {STATUS_KEYS.map(k => {
      const { label, bg, fg } = CONSULT_STATUS[k];
      return <button key={k} type="button" aria-pressed={value === k} className={value && value !== k ? 'is-dim' : ''} style={{ background: bg, color: fg }} onClick={() => onChange(value === k ? '' : k)}>
        <b>{leads.filter(l => l.consultStatus === k).length}</b>{label}
      </button>;
    })}
  </div>;
}

const ConsultMemoDialog = lazy(() => import('./ConsultMemoDialog'));
/** 첫 통화 전에 보는 상담 준비 메모를 엽니다. */
export function MemoButton({ lead }: { lead: LeadBase }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="btn secondary" onClick={() => setOpen(true)}>상담 준비</button>
    {open && <Suspense fallback={null}><ConsultMemoDialog lead={lead} onClose={() => setOpen(false)} /></Suspense>}</>;
}

export type Account = { id: string; loginId: string; name: string; status: string; lastLoginAt: string | null };
const EMPTY_ACCOUNT = { loginId: '', name: '', password: '' };

/** 저장하고 결과를 알립니다. 성공하면 true */
export async function saveWithToast(path: string, init: RequestInit, done: string): Promise<boolean> {
  try { await apiFetch(path, init); showToast(done); return true; } catch (e) { showToast(errMsg(e), 'error'); return false; }
}

/** 아이디 만들기 칸. children에는 앞에 붙일 칸(업체 고르기)을, onCreate는 성공하면 true를 돌려줍니다. */
export function AccountForm({ nameLabel, submitLabel, children, onCreate }: { nameLabel: string; submitLabel: string; children?: ReactNode; onCreate: (value: typeof EMPTY_ACCOUNT) => Promise<boolean> }) {
  const [form, setForm] = useState(EMPTY_ACCOUNT);
  const set = (key: keyof typeof EMPTY_ACCOUNT) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await onCreate(form)) setForm(EMPTY_ACCOUNT); };
  return (
    <form className="hc-form" onSubmit={e => void submit(e)}>
      {children}
      <label>아이디<input className="hc-field" required autoComplete="off" autoCapitalize="none" placeholder="영문 소문자·숫자 4자 이상" value={form.loginId} onChange={set('loginId')} /></label>
      <label>{nameLabel}<input className="hc-field" required maxLength={100} value={form.name} onChange={set('name')} /></label>
      <label>처음 비밀번호<input className="hc-field" required type="text" autoComplete="off" minLength={8} placeholder="8자 이상" value={form.password} onChange={set('password')} /></label>
      <button type="submit" className="btn primary">{submitLabel}</button>
    </form>
  );
}

/** 아이디 한 개의 비밀번호 바꾸기·사용 중지·삭제. base는 계정 API 주소입니다. */
function AccountActions({ account: a, base, onDone }: { account: Account; base: string; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState<string | null>(null);
  const active = a.status === 'active';
  const run = async (init: RequestInit, done: string) => { const ok = await saveWithToast(`${base}/${a.id}`, init, done); if (ok) await onDone(); return ok; };
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await run(json('PATCH', { password }), '비밀번호를 바꿨어요.')) setPassword(null); };
  if (password !== null) return (
    <form className="hc-filters" style={{ margin: 0 }} onSubmit={e => void submit(e)}>
      <input className="hc-field" aria-label={`${a.loginId} 새 비밀번호`} type="text" autoComplete="off" autoFocus required minLength={8} placeholder="새 비밀번호 8자 이상" value={password} onChange={e => setPassword(e.target.value)} />
      <button type="submit" className="btn primary">저장</button><button type="button" className="btn secondary" onClick={() => setPassword(null)}>취소</button>
    </form>
  );
  return (
    <div className="hc-filters" style={{ margin: 0 }}>
      <button type="button" className="btn secondary" onClick={() => setPassword('')}>비밀번호 바꾸기</button>
      <button type="button" className="btn secondary" onClick={() => void run(json('PATCH', { status: active ? 'disabled' : 'active' }), active ? '사용을 중지했어요.' : '다시 쓸 수 있어요.')}>{active ? '사용 중지' : '다시 사용'}</button>
      <button type="button" className="btn secondary" onClick={() => { if (window.confirm(`${a.loginId} 계정을 삭제할까요? 상담 기록은 남아요.`)) void run(json('DELETE'), '계정을 삭제했어요.'); }}>삭제</button>
    </div>
  );
}

/** 아이디 목록. group을 주면 맨 앞에 그 칸(업체·구분)을 보여 줍니다. */
export function AccountTable<T extends Account>({ accounts, base, nameLabel, group, onDone }: { accounts: T[]; base: string; nameLabel: string; group?: { label: string; render: (account: T) => ReactNode }; onDone: () => Promise<void> }) {
  return (
    <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
      <table className="hc-table">
        <thead><tr>{group && <th>{group.label}</th>}<th>아이디</th><th>{nameLabel}</th><th>상태</th><th>마지막 로그인</th><th>관리</th></tr></thead>
        <tbody>
          {accounts.map(a => (
            <tr key={a.id}>
              {group && <td data-label={group.label}>{group.render(a)}</td>}
              <td data-label="아이디">{a.loginId}</td>
              <td data-label={nameLabel}>{a.name}</td>
              <td data-label="상태"><ControlStatus tone={a.status === 'active' ? 'success' : 'neutral'}>{a.status === 'active' ? '사용 중' : '사용 중지'}</ControlStatus></td>
              <td data-label="마지막 로그인">{a.lastLoginAt ? timeText(a.lastLoginAt) : '아직 없음'}</td>
              <td><AccountActions account={a} base={base} onDone={onDone} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
