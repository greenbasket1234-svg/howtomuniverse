import { Fragment, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlKpi, ControlPanel, ControlStatus } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import { showToast } from '../utils/saveToast';

/**
 * 설정 > 홈페이지 문의
 * 회사 홈페이지(howtom.co.kr)의 "무료 광고 진단" 신청을 보고 처리 상태를 관리합니다.
 * 데이터는 홈페이지 서비스가 같은 DB의 homepage_inquiries 테이블에 저장합니다.
 */

type InquiryStatus = 'new' | 'contacted' | 'done' | 'spam';

type Inquiry = {
  id: string;
  company: string;
  phone: string;
  budget: string | null;
  message: string | null;
  /** 유니버스 안 서비스 소개 화면에서 온 문의면 서비스 key, 회사 홈페이지에서 왔으면 null */
  service: string | null;
  status: InquiryStatus;
  memo: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
};

const STATUS_LABEL: Record<InquiryStatus, string> = { new: '신규', contacted: '연락 중', done: '처리 완료', spam: '스팸' };
const STATUS_TONE: Record<InquiryStatus, 'info' | 'warning' | 'success' | 'neutral'> = { new: 'info', contacted: 'warning', done: 'success', spam: 'neutral' };
const SERVICE_LABEL: Record<string, string> = { 'ai-homepage': 'AI 생성형 홈페이지 만들기' };
const FILTERS: Array<{ key: 'all' | InquiryStatus; label: string }> = [
  { key: 'all', label: '전체' }, { key: 'new', label: '신규' }, { key: 'contacted', label: '연락 중' }, { key: 'done', label: '처리 완료' }, { key: 'spam', label: '스팸' },
];

const inquiryApi = {
  list: () => apiFetch<{ items: Inquiry[] }>('/homepage-inquiries').then(r => r.items),
  patch: (id: string, patch: Partial<{ status: InquiryStatus; memo: string }>) =>
    apiFetch<Inquiry>(`/homepage-inquiries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  remove: (id: string) => apiFetch<{ ok: true }>(`/homepage-inquiries/${id}`, { method: 'DELETE' }),
};

function formatDate(value: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function HomepageInquiriesPage() {
  const [items, setItems] = useState<Inquiry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | InquiryStatus>('all');
  const [query, setQuery] = useState('');
  const [memoDrafts, setMemoDrafts] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setError(null);
      setItems(await inquiryApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : '문의를 불러오지 못했습니다.');
      setItems([]);
    }
  };
  useEffect(() => { void refresh(); }, []);

  const counts = useMemo(() => {
    const c = { all: 0, new: 0, contacted: 0, done: 0, spam: 0 } as Record<'all' | InquiryStatus, number>;
    (items || []).forEach(i => { c.all += 1; c[i.status] += 1; });
    return c;
  }, [items]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items || []).filter(i =>
      (filter === 'all' || i.status === filter) &&
      (!q || [i.company, i.phone, i.message, i.memo].some(v => (v || '').toLowerCase().includes(q))),
    );
  }, [items, filter, query]);

  const update = async (row: Inquiry, patch: Partial<{ status: InquiryStatus; memo: string }>) => {
    try {
      const next = await inquiryApi.patch(row.id, patch);
      setItems(list => (list || []).map(i => (i.id === row.id ? next : i)));
      showToast(patch.memo !== undefined ? '메모를 저장했습니다.' : `"${STATUS_LABEL[next.status]}"(으)로 바꿨습니다.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '저장하지 못했습니다.', 'error');
    }
  };

  const remove = async (row: Inquiry) => {
    if (!window.confirm(`${row.company} 문의를 삭제할까요? 삭제하면 되돌릴 수 없습니다.`)) return;
    try {
      await inquiryApi.remove(row.id);
      setItems(list => (list || []).filter(i => i.id !== row.id));
      showToast('삭제했습니다.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : '삭제하지 못했습니다.', 'error');
    }
  };

  return (
    <div className="ctrl-page">
      <PageHeader
        title="홈페이지 문의"
        description="howtom.co.kr의 무료 광고 진단 신청과 유니버스의 AI 홈페이지 제작 문의입니다. 연락한 뒤 상태를 바꾸고 메모를 남겨 팀원과 공유하세요."
        action={<button type="button" className="btn secondary" onClick={() => void refresh()}>새로고침</button>}
      />

      <div className="ctrl-kpi-grid">
        <ControlKpi label="전체 신청" value={`${counts.all}건`} />
        <ControlKpi label="신규 (미연락)" value={`${counts.new}건`} />
        <ControlKpi label="연락 중" value={`${counts.contacted}건`} />
        <ControlKpi label="처리 완료" value={`${counts.done}건`} />
      </div>

      <ControlPanel
        title="신청 목록"
        description="최근 500건까지 최신순으로 보여줍니다."
        actions={
          <input
            type="search"
            aria-label="회사명, 연락처, 내용 검색"
            placeholder="회사명·연락처·내용 검색"
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border, #d0d5dd)', minWidth: 220 }}
          />
        }
      >
        <div className="ctrl-chip-row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {FILTERS.map(f => (
            <button
              key={f.key}
              type="button"
              className={`btn ${filter === f.key ? 'primary' : 'secondary'}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label} {counts[f.key]}
            </button>
          ))}
        </div>

        {error && <ControlEmpty>{error}</ControlEmpty>}
        {items === null && <ControlEmpty>불러오는 중...</ControlEmpty>}
        {items !== null && !error && visible.length === 0 && (
          <ControlEmpty>{counts.all === 0 ? '아직 들어온 신청이 없습니다.' : '조건에 맞는 신청이 없습니다.'}</ControlEmpty>
        )}

        {visible.length > 0 && (
          <div className="ctrl-table-wrap">
            <table className="ctrl-table">
              <thead>
                <tr><th>신청일</th><th>회사·브랜드</th><th>연락처</th><th>월 예산</th><th>문의 내용</th><th>상태</th><th></th></tr>
              </thead>
              <tbody>
                {visible.map(row => {
                  const open = openId === row.id;
                  const draft = memoDrafts[row.id] ?? row.memo ?? '';
                  return (
                    <Fragment key={row.id}>
                      <tr>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDate(row.created_at)}</td>
                        <td><b>{row.company}</b>{row.service && <small className="ctrl-cell-sub">{SERVICE_LABEL[row.service] || row.service} (유니버스)</small>}</td>
                        <td style={{ whiteSpace: 'nowrap' }}><a href={`tel:${row.phone}`}>{row.phone}</a></td>
                        <td>{row.budget || '-'}</td>
                        <td style={{ maxWidth: 320 }}>
                          <span style={{ display: '-webkit-box', WebkitLineClamp: open ? 'unset' : 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{row.message || '-'}</span>
                          {row.memo && !open && <small className="ctrl-cell-sub">메모: {row.memo}</small>}
                        </td>
                        <td>
                          <ControlStatus tone={STATUS_TONE[row.status]}>{STATUS_LABEL[row.status]}</ControlStatus>
                          <select
                            aria-label={`${row.company} 처리 상태`}
                            value={row.status}
                            onChange={e => void update(row, { status: e.target.value as InquiryStatus })}
                            style={{ display: 'block', marginTop: 6, padding: '4px 6px', borderRadius: 6 }}
                          >
                            {(Object.keys(STATUS_LABEL) as InquiryStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                          </select>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn secondary" onClick={() => setOpenId(open ? null : row.id)}>{open ? '닫기' : '메모'}</button>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={7}>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontWeight: 600 }}>
                              처리 메모 (팀원 모두에게 보입니다)
                              <textarea
                                value={draft}
                                onChange={e => setMemoDrafts(m => ({ ...m, [row.id]: e.target.value }))}
                                rows={3}
                                maxLength={2000}
                                placeholder="예: 12/10 통화, 다음 주 미팅 예정"
                                style={{ padding: 10, borderRadius: 8, fontWeight: 400 }}
                              />
                            </label>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                              <small className="ctrl-cell-sub">
                                {row.handled_by ? `마지막 처리: ${row.handled_by} · ${formatDate(row.handled_at)}` : '아직 처리 기록이 없습니다.'}
                              </small>
                              <div style={{ display: 'flex', gap: 8 }}>
                                <button type="button" className="btn secondary" onClick={() => void remove(row)}>삭제</button>
                                <button type="button" className="btn primary" onClick={() => void update(row, { memo: draft })}>메모 저장</button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ControlPanel>
    </div>
  );
}
