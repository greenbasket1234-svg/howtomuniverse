import { useEffect, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { errMsg, json, phoneText, timeText } from '../features/howtocar/shared';
import { showToast } from '../utils/saveToast';

/**
 * HOWTO PLAY > 문의 확인 (회사 직원 전용)
 * play.howtom.co.kr의 문의 폼 세 가지를 봅니다. 사이트 관리자 화면(/admin)과 같은 DB라서 어느 쪽에서 바꿔도 같이 바뀝니다.
 */
type Inquiry = {
  id: string; createdAt: string; name: string; phone: string; email: string | null; contactPref: string | null;
  details: Array<{ label: string; value: string }>; message: string | null; source: string; campaign: string | null; status: string; memo: string | null;
};
type Kind = { key: string; label: string; statuses: Array<{ value: string; label: string }>; newCount: number; items: Inquiry[] };

const ADMIN_URL = 'https://play.howtom.co.kr/admin';

export function HowtoPlayInquiriesPage() {
  const [kinds, setKinds] = useState<Kind[] | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState('lesson');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');

  const refresh = async () => {
    try {
      const r = await apiFetch<{ kinds: Kind[] }>('/howtoplay/inquiries');
      setKinds(r.kinds); setError('');
    } catch (e) { setError(errMsg(e)); setKinds([]); }
  };
  useEffect(() => { void refresh(); }, []);

  const kind = kinds?.find(k => k.key === active);
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const visible = (kind?.items || []).filter(i => (!status || i.status === status) && (!q
    || (digits && i.phone.replace(/\D/g, '').includes(digits))
    || [i.name, i.email, i.message, i.memo, ...i.details.map(d => d.value)].some(v => v?.toLowerCase().includes(q))));

  const update = async (item: Inquiry, patch: { status?: string; memo?: string }) => {
    try {
      const next = await apiFetch<Inquiry>(`/howtoplay/inquiries/${active}/${item.id}`, json('PATCH', patch));
      setKinds(list => (list || []).map(k => (k.key !== active ? k : {
        ...k, items: k.items.map(i => (i.id === item.id ? next : i)),
        newCount: k.newCount + Number(next.status === 'new') - Number(item.status === 'new'),
      })));
      showToast('저장했어요.');
    } catch (e) { showToast(errMsg(e), 'error'); void refresh(); }
  };

  return (
    <div className="ctrl-page">
      <PageHeader title="문의 확인" description="HOWTO PLAY 사이트의 문의 폼으로 들어온 레슨 문의, 코치 등록 신청, 홍보·제휴 문의예요."
        action={<div className="hc-actions">
          <a className="btn secondary" href={ADMIN_URL} target="_blank" rel="noreferrer">사이트 관리자</a>
          <button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button></div>} />
      <ControlPanel title={kind?.label || '문의'} description="종류마다 최근 300건까지 보여줘요. 코치 연결과 체험 기록은 사이트 관리자에서 남겨 주세요.">
        {kinds !== null && kinds.length > 0 && <div className="hc-actions" role="group" aria-label="문의 종류" style={{ marginBottom: 12 }}>
          {kinds.map(k => <button key={k.key} type="button" className={`btn ${k.key === active ? 'primary' : 'secondary'}`} aria-pressed={k.key === active}
            onClick={() => { setActive(k.key); setStatus(''); }}>{k.label}{k.newCount > 0 && ` · 신규 ${k.newCount}`}</button>)}
        </div>}
        {kind && <div className="hc-filters">
          <input type="search" className="hc-field" aria-label="이름, 연락처, 내용, 메모 검색" placeholder="이름·연락처·내용·메모 검색" value={query} onChange={e => setQuery(e.target.value)} />
          <select className="hc-field" aria-label="처리 상태로 거르기" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">모든 상태</option>{kind.statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <span role="status">{visible.length}건</span>
        </div>}
        {error && <ControlEmpty>{error}</ControlEmpty>}
        {kinds === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {kind && !visible.length && <ControlEmpty>{kind.items.length ? '조건에 맞는 문의가 없어요.' : '아직 들어온 문의가 없어요.'}</ControlEmpty>}
        {kind && visible.length > 0 && (
          <div className="hc-wrap" data-no-universal-filter data-no-mobile-cards>
            <table className="hc-table">
              <thead><tr><th>번호·날짜</th><th>이름·연락처</th><th>내용</th><th>유입</th><th>처리 상태</th><th>메모</th></tr></thead>
              <tbody>
                {visible.map(i => (
                  <tr key={`${active}-${i.id}`}>
                    <td data-label="번호·날짜" className="hc-nowrap">{i.id}<span className="hc-sub">{timeText(i.createdAt)}</span></td>
                    <td data-label="이름·연락처" className="hc-nowrap">{i.name}<a className="hc-tel" href={`tel:${i.phone}`}>{phoneText(i.phone)}</a>
                      {i.email && <span className="hc-sub">{i.email}</span>}{i.contactPref && <span className="hc-sub">{i.contactPref}</span>}</td>
                    <td data-label="내용" className="hc-memo" style={{ minWidth: 260 }}>
                      {i.details.map(d => <div key={d.label}><b>{d.label}</b> {d.value}</div>)}
                      {i.message && <span className="hc-sub">{i.message}</span>}</td>
                    <td data-label="유입" style={{ overflowWrap: 'anywhere' }}>{i.source}{i.campaign && <span className="hc-sub">{i.campaign}</span>}</td>
                    <td data-label="처리 상태"><select className="hc-field" aria-label={`${i.name} 처리 상태`} value={i.status} onChange={e => void update(i, { status: e.target.value })}>
                      {kind.statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select></td>
                    <td data-label="메모"><textarea key={i.memo || ''} className="hc-field" aria-label={`${i.name} 메모`} defaultValue={i.memo || ''} maxLength={2000} placeholder="메모"
                      onBlur={e => { if (e.target.value.trim() !== (i.memo || '')) void update(i, { memo: e.target.value }); }} /></td>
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
