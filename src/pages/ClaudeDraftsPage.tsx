import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, FileText, Sparkles, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { CLAUDE_DRAFT_KIND_LABEL, claudeDraftText, claudeDraftTime, claudeDraftsApi, type ClaudeDraft, type ClaudeDraftKind } from '../utils/claudeDraftsApi';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);
const KINDS: Array<{ key: '' | ClaudeDraftKind; label: string }> = [
  { key: '', label: '전체' },
  { key: 'report-insights', label: CLAUDE_DRAFT_KIND_LABEL['report-insights'] },
  { key: 'ad-copy', label: CLAUDE_DRAFT_KIND_LABEL['ad-copy'] },
];
const monthText = (m: string | null) => (m ? `${m.slice(0, 4)}년 ${Number(m.slice(5))}월` : '');

/**
 * 보고서 > 클로드 초안(직원 전용): 직원이 Claude(HOWTOM 연결)에 부탁해 저장한 보고서 문장·광고 문구를 봅니다.
 * 사이트 AI 키를 쓰지 않습니다. 보고서 문장은 월간 보고서 화면의 [클로드 문장 불러오기]로 넣고, 광고 문구는 복사해서 씁니다.
 */
export function ClaudeDraftsPage() {
  const { user } = useAuth();
  const keys = user?.permissionKeys ?? [];
  const canEdit = Boolean(user?.isOwner || keys.includes('reports.generate') || keys.includes('reports.proposal'));
  const [params, setParams] = useSearchParams();
  const kindParam = params.get('kind');
  const kind: '' | ClaudeDraftKind = kindParam === 'report-insights' || kindParam === 'ad-copy' ? kindParam : '';

  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => [...advertiserList].sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue } = useAdvertiserFilter();
  const topBar = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [advertiserId, setAdvertiserId] = useState('');
  // 상단 광고주를 바꾸면 따라갑니다(다른 보고서 화면과 같음).
  useEffect(() => { if (topBar) setAdvertiserId(String(topBar.id)); }, [topBar]);

  const [drafts, setDrafts] = useState<ClaudeDraft[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let alive = true;
    setDrafts(null); setError('');
    claudeDraftsApi.list({ advertiserId: advertiserId || undefined, kind: kind || undefined })
      .then(list => { if (alive) setDrafts(list); })
      .catch(err => { if (alive) setError(errorText(err, '클로드 초안을 불러오지 못했어요.')); });
    return () => { alive = false; };
  }, [advertiserId, kind, rev]);

  const setKind = (k: '' | ClaudeDraftKind) => {
    const next = new URLSearchParams(params);
    if (k) next.set('kind', k); else next.delete('kind');
    setParams(next, { replace: true });
  };
  const copy = async (d: ClaudeDraft) => {
    try { await navigator.clipboard.writeText(claudeDraftText(d)); setNotice(`'${d.title}'을(를) 복사했어요.`); }
    catch { setNotice('자동으로 복사하지 못했어요. 글을 길게 눌러 복사해 주세요.'); }
  };
  const remove = async (d: ClaudeDraft) => {
    if (!window.confirm(`'${d.title}' 초안을 지울까요? 되돌릴 수 없어요.`)) return;
    setNotice(''); setError('');
    try { await claudeDraftsApi.remove(d.id); setNotice('초안을 지웠어요.'); setRev(n => n + 1); }
    catch (err) { setError(errorText(err, '지우지 못했어요.')); }
  };

  return (
    <div>
      <PageHeader title="클로드 초안" description="Claude에서 HOWTOM 연결로 저장한 보고서 문장과 광고 문구예요. 광고주에게는 보이지 않아요."/>
      <div className="cdr-bar">
        <select className="adp-select" value={advertiserId} onChange={e => setAdvertiserId(e.target.value)} aria-label="광고주">
          <option value="">전체 광고주</option>
          {advertisers.map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
        </select>
        <div className="cdr-kinds" role="tablist" aria-label="종류">
          {KINDS.map(k => <button key={k.key || 'all'} role="tab" aria-selected={kind === k.key} className={kind === k.key ? 'on' : ''} onClick={() => setKind(k.key)}>{k.label}</button>)}
        </div>
      </div>
      {error && <div className="adp-error">{error}<button className="btn secondary sm" onClick={() => setRev(n => n + 1)}>다시 불러오기</button></div>}
      {notice && <div className="adp-notice" role="status">{notice}</div>}
      {drafts === null && !error && <div className="adp-empty">불러오는 중…</div>}
      {drafts?.length === 0 && (
        <div className="card adp-blank">
          <Sparkles size={26}/>
          <b>아직 저장한 초안이 없어요</b>
          <span>Claude에서 "○○ 12월 보고서 인사이트 써서 유니버스에 저장해줘", "○○ 메타 광고 문구 5개 저장해줘"처럼 부탁하면 여기에 쌓여요.</span>
        </div>
      )}
      {drafts?.map(d => (
        <article key={d.id} className="card cdr-card">
          <header className="cdr-head">
            <div>
              <span className={`cdr-kind ${d.kind === 'ad-copy' ? 'copy' : ''}`}>{d.kindLabel}</span>
              <h3>{d.title}</h3>
              <p>{[d.advertiserName, monthText(d.month), d.kind === 'ad-copy' ? [d.product, d.channel].filter(Boolean).join(' · ') : '', d.createdBy, claudeDraftTime(d.createdAt)].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="cdr-actions">
              {d.kind === 'report-insights' && <Link className="btn secondary sm" to="/report-center?view=monthly"><FileText size={13}/> 월간 보고서 열기</Link>}
              <button className="btn secondary sm" onClick={() => void copy(d)}><Copy size={13}/> 복사</button>
              {canEdit && <button className="btn secondary sm" onClick={() => void remove(d)} aria-label={`${d.title} 지우기`}><Trash2 size={13}/> 지우기</button>}
            </div>
          </header>
          {d.kind === 'report-insights'
            ? <ol className="cdr-lines">{(d.lines || []).map((line, i) => <li key={i}>{line}</li>)}</ol>
            : <div className="cdr-variants">{(d.variants || []).map((v, i) => (
              <div key={i} className="cdr-variant">
                <b>시안 {i + 1}{v.headline ? ` · ${v.headline}` : ''}</b>
                {v.description && <p className="sub">{v.description}</p>}
                {v.body && <p>{v.body}</p>}
                {v.cta && <span className="cta">CTA: {v.cta}</span>}
              </div>
            ))}</div>}
          {d.note && <div className="adp-internal"><b>직원 메모</b><p>{d.note}</p></div>}
        </article>
      ))}
    </div>
  );
}
