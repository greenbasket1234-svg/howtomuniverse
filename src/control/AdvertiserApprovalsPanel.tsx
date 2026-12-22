import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import { advertiserApprovalsApi, APPROVAL_STATUS_LABEL, type ServerApprovalRequest } from './advertiserApprovalsApi';
import { PushToggle } from './WorkHrPages';

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}
function day(value: string | null) {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
}

/** 광고주 > 승인 요청: 서버에 저장(광고주별). 상단에서 고른 광고주를 따라갑니다. 요청은 지우지 않고 상태만 바꿔요. */
export function AdvertiserApprovalsPanel() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => advertiserList.filter(a => a.id !== 'default').sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue, setFilter } = useAdvertiserFilter();
  const fromTop = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [picked, setPicked] = useState('');
  const advertiserId = fromTop ? String(fromTop.id) : (picked || (advertisers[0] ? String(advertisers[0].id) : ''));

  const [items, setItems] = useState<ServerApprovalRequest[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canDecide, setCanDecide] = useState(false);
  const [isAdvertiser, setIsAdvertiser] = useState(false);
  const [revisionFor, setRevisionFor] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async (id: string) => {
    setItems([]); setError('');
    if (!id) return;
    setLoading(true);
    try {
      const r = await advertiserApprovalsApi.list(id);
      setItems(r.items || []); setCanManage(!!r.canManage); setCanDecide(!!r.canDecide); setIsAdvertiser(!!r.isAdvertiser);
    } catch (e) {
      setError(errorText(e, '승인 요청을 불러오지 못했어요.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(advertiserId); }, [advertiserId, load]);

  const add = async () => {
    const text = title.trim();
    if (!text || !advertiserId || saving) return;
    setSaving(true); setError('');
    try {
      const row = await advertiserApprovalsApi.create(advertiserId, text);
      setItems(prev => [row, ...prev]); setTitle('');
    } catch (e) {
      setError(errorText(e, '승인 요청을 등록하지 못했어요.'));
    } finally {
      setSaving(false);
    }
  };

  const decide = async (row: ServerApprovalRequest, status: 'approved' | 'revision_requested', note?: string) => {
    if (busyId) return;
    setBusyId(row.approvalId); setError('');
    try {
      const next = await advertiserApprovalsApi.decide(row.approvalId, status, note?.trim() || undefined);
      setItems(prev => prev.map(x => x.approvalId === next.approvalId ? next : x));
      setRevisionFor(''); setRevisionNote('');
    } catch (e) {
      setError(errorText(e, '처리하지 못했어요.'));
      void load(advertiserId);
    } finally {
      setBusyId('');
    }
  };

  return <div className="ctrl-page">
    <PageHeader title="승인 요청" description={isAdvertiser ? '담당 매니저가 확인을 요청한 보고서·소재·문구예요. 승인하거나 고칠 점을 적어 수정 요청을 보내 주세요.' : '보고서·제안서·콘텐츠 등 사람의 확인이 필요한 항목을 광고주 단위로 관리합니다.'} />
    <div className="ctrl-toolbar">
      {advertisers.length <= 1
        ? <b>{advertisers[0]?.name || '광고주 없음'}</b>
        : <select className="ctrl-select" value={advertiserId} aria-label="광고주" onChange={e => { setPicked(e.target.value); const a = advertisers.find(x => String(x.id) === e.target.value); if (a) setFilter(a.name); }}>
          {advertisers.map(a => <option value={String(a.id)} key={a.id}>{a.name}</option>)}
        </select>}
      {!isAdvertiser && <span className="ctrl-muted">서버에 저장돼서 이 광고주의 포털 계정에도 같은 목록이 보이고, 광고주가 직접 승인·수정 요청할 수 있어요.</span>}
    </div>
    {isAdvertiser && <PushToggle manager={false} what="새 확인 요청이 오면" />}
    <ControlPanel
      title="승인 요청"
      description={isAdvertiser ? undefined : '등록·승인·수정 요청은 활동 기록에 남아요. 요청은 지우지 않고 상태만 바뀌어요.'}
      actions={canManage ? <form className="ctrl-inline-form" onSubmit={e => { e.preventDefault(); void add(); }}>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="검토 요청 제목" maxLength={200} disabled={!advertiserId} />
        <button className="btn primary" type="submit" disabled={saving || !title.trim() || !advertiserId}><Plus size={14} /> {saving ? '등록 중...' : '등록'}</button>
      </form> : undefined}
    >
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-list">
        {items.map(a => <div className="ctrl-list-row ctrl-approval-row" key={a.approvalId}>
          <div>
            <b>{a.title}</b>
            <small>{[a.targetLabel, day(a.createdAt), a.requestedByName && `요청 ${a.requestedByName}`].filter(Boolean).join(' · ')}</small>
            {a.status !== 'pending' && (a.decidedByName || a.decidedAt) && <small>{[`처리 ${a.decidedByName || '-'}`, day(a.decidedAt), a.decisionNote].filter(Boolean).join(' · ')}</small>}
          </div>
          <ControlStatus tone={a.status === 'pending' ? 'warning' : a.status === 'approved' ? 'success' : a.status === 'cancelled' ? 'neutral' : 'danger'}>{APPROVAL_STATUS_LABEL[a.status] || a.status}</ControlStatus>
          <div className="ctrl-row-actions">{canDecide && a.status === 'pending' && revisionFor !== a.approvalId && <>
            <button className="btn secondary" disabled={busyId === a.approvalId} onClick={() => { setRevisionFor(a.approvalId); setRevisionNote(''); }}>수정 요청</button>
            <button className="btn primary" disabled={busyId === a.approvalId} onClick={() => decide(a, 'approved')}>승인</button>
          </>}</div>
          {revisionFor === a.approvalId && <form className="ctrl-inline-form ctrl-approval-revision" onSubmit={e => { e.preventDefault(); void decide(a, 'revision_requested', revisionNote); }}>
            <input value={revisionNote} onChange={e => setRevisionNote(e.target.value)} placeholder="고칠 점 (선택)" maxLength={1000} autoFocus aria-label="고칠 점" />
            <button type="button" className="btn secondary" data-no-action-modal onClick={() => setRevisionFor('')}>취소</button>
            <button type="submit" className="btn primary" disabled={busyId === a.approvalId}>수정 요청 보내기</button>
          </form>}
        </div>)}
      </div>
      {loading && <ControlEmpty>불러오는 중...</ControlEmpty>}
      {!loading && !error && !items.length && <ControlEmpty>승인 요청이 없습니다.</ControlEmpty>}
    </ControlPanel>
  </div>;
}
