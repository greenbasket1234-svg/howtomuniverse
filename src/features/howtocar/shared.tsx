/** 하우투카 상담 DB(회사 직원)와 상담 업체 화면이 같이 쓰는 타입·표시 도구 */

export type ConsultStatus = 'waiting' | 'no_answer' | 'prospect' | 'low_credit' | 'refused' | 'credit_denied' | 'not_needed' | 'wrong_number';
/** 고객이 다른 업체에서 받은 견적을 점검한 결과. 금액은 원 단위, missing은 항목 키입니다. */
export type QuoteCheck = { car: string; monthly: number | null; months: number | null; prepay: number | null; deposit: number | null; missing: string[] };
export type LeadBase = {
  id: string; name: string; phone: string; customerType: string; term: string; km: string; timing: string;
  car: string; engine: string | null; trim: string | null; options: string[]; priceManwon: number | null;
  need: string | null; check: QuoteCheck | null; createdAt: string; erased: boolean;
  consultStatus: ConsultStatus; consultMemo: string | null; consultedAt: string | null;
};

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
const checkText = (c: QuoteCheck) => [
  c.car, c.monthly && `월 ${c.monthly.toLocaleString('ko-KR')}원`, c.months && `${c.months}개월`, c.prepay && `선납금 ${c.prepay.toLocaleString('ko-KR')}원`, c.deposit && `보증금 ${c.deposit.toLocaleString('ko-KR')}원`,
].filter(Boolean).join(', ');

/** 이름·연락처·차종·메모 검색 */
export function matchesQuery(l: LeadBase, query: string, extra = ''): boolean {
  const q = query.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
  return !q || `${l.name} ${carText(l)} ${l.consultMemo || ''} ${extra}`.toLowerCase().includes(q) || (digits.length > 2 && l.phone.includes(digits));
}

/** 카톡·문자로 보내기 좋은 상담 내용 */
export function leadSummary(l: LeadBase): string {
  return [`이름: ${l.name}`, `연락처: ${phoneText(l.phone)}`, `차량: ${carText(l)}`, l.options.length ? `옵션: ${l.options.join(', ')}` : '', priceText(l) ? `차량 가격: ${priceText(l)}` : '', `조건: ${l.customerType}, ${l.term}, 연 ${l.km}, ${l.timing}`,
    l.need ? `고객이 적은 조건: ${l.need}` : '', l.check && checkText(l.check) ? `지금 받은 견적: ${checkText(l.check)}` : ''].filter(Boolean).join('\n');
}

export function CustomerCell({ lead }: { lead: LeadBase }) {
  return lead.erased ? <span className="hc-sub">보관 기간이 지나 삭제됨</span> : <><b>{lead.name}</b><a className="hc-tel" href={`tel:${lead.phone}`}>{phoneText(lead.phone)}</a></>;
}

export function CarCell({ lead }: { lead: LeadBase }) {
  return <><b>{carText(lead)}</b>{priceText(lead) && <span className="hc-sub">{priceText(lead)}</span>}
    <span className="hc-sub">{lead.options.join(', ') || (lead.engine ? '추가 옵션 없음' : '차종만 선택')}</span>
    {lead.need && <span className="hc-sub">고객이 적은 조건: {lead.need}</span>}
    {lead.check && <span className="hc-sub">지금 받은 견적: {checkText(lead.check) || '금액을 찾지 못함'}</span>}</>;
}

export function ConditionCell({ lead }: { lead: LeadBase }) {
  return <>{lead.customerType}, {lead.term}<span className="hc-sub">연 {lead.km}, {lead.timing}</span></>;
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
