/** 쪽 넘기기: 처음·이전·번호(앞뒤 2쪽)·다음·끝 */
export function LedgerPager({ page, pageCount, total, onGo, unit = '건', label = '장부' }: { page: number; pageCount: number; total: number; onGo: (n: number) => void; unit?: string; label?: string }) {
  if (pageCount <= 1) return <p className="ctrl-muted ad-ledger-pager-info">전체 {total}{unit}</p>;
  const from = Math.max(1, Math.min(page - 2, pageCount - 4));
  const nums = Array.from({ length: Math.min(5, pageCount) }, (_, i) => from + i);
  return <nav className="ad-ledger-pager" aria-label={`${label} 쪽 넘기기`}>
    <button type="button" className="btn secondary mini" disabled={page === 1} onClick={() => onGo(1)} aria-label="첫 쪽">«</button>
    <button type="button" className="btn secondary mini" disabled={page === 1} onClick={() => onGo(page - 1)} aria-label="이전 쪽">‹</button>
    {nums.map(n => <button type="button" key={n} className={`btn mini ${n === page ? 'primary' : 'secondary'}`} aria-current={n === page ? 'page' : undefined} onClick={() => onGo(n)}>{n}</button>)}
    <button type="button" className="btn secondary mini" disabled={page === pageCount} onClick={() => onGo(page + 1)} aria-label="다음 쪽">›</button>
    <button type="button" className="btn secondary mini" disabled={page === pageCount} onClick={() => onGo(pageCount)} aria-label="마지막 쪽">»</button>
    <span className="ctrl-muted">{page} / {pageCount}쪽 · 전체 {total}{unit}</span>
  </nav>;
}
