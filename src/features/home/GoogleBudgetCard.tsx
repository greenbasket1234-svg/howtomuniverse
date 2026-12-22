import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleHelp, Wallet } from 'lucide-react';
import { apiFetch } from '../../hooks/useApi';
import { matchesAdvertiserFilter } from '../../utils/advertiserMatch';
import { MediaLogo } from '../../components/MediaLogo';

export type GoogleBudgetStatus = {
  advertiser_id: string;
  advertiser_name: string;
  account_id: string;
  /** null = 아직 한 번도 읽지 못함 */
  state: 'limited' | 'unlimited' | 'none' | null;
  currency: string | null;
  limit_amount: number | string | null;
  used_amount: number | string | null;
  remaining_amount: number | string | null;
  checked_at: string | null;
  last_error: string | null;
};

const VISIBLE_COUNT = 8;
const STATE_ORDER = { limited: 0, unlimited: 1, none: 2 } as const;

export function isGoogleBudgetEmpty(row: GoogleBudgetStatus): boolean {
  return row.state === 'limited' && row.remaining_amount !== null && Number(row.remaining_amount) <= 0;
}

/** 잔여예산이 적은 순서. 금액이 없는 계정(무제한 → 예산 없음 → 확인 실패)은 뒤에 둡니다. */
export function sortGoogleBudgetForHome(items: GoogleBudgetStatus[], filterValue: string): GoogleBudgetStatus[] {
  const order = (row: GoogleBudgetStatus) => (row.state ? STATE_ORDER[row.state] : 3);
  return items
    .filter(item => matchesAdvertiserFilter(item.advertiser_name || '', filterValue))
    .slice()
    .sort((a, b) => order(a) - order(b) || Number(a.remaining_amount ?? 0) - Number(b.remaining_amount ?? 0)
      || a.advertiser_name.localeCompare(b.advertiser_name, 'ko'));
}

function money(value: number | string | null, currency: string | null): string {
  const n = Number(value ?? 0);
  if (!currency || currency === 'KRW') return `${n < 0 ? '-' : ''}₩${Math.abs(Math.round(n)).toLocaleString()}`;
  return `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 큰 글씨와 그 아래 설명. 한도가 없는 계정은 0원 대신 이유를 보여줍니다. */
export function googleBudgetText(row: GoogleBudgetStatus): { main: string; sub: string } {
  if (row.state === 'limited') {
    return { main: money(row.remaining_amount, row.currency), sub: `한도 ${money(row.limit_amount, row.currency)} 중 ${money(row.used_amount, row.currency)} 사용` };
  }
  if (row.state === 'unlimited') return { main: '한도 없음', sub: `지금까지 ${money(row.used_amount, row.currency)} 사용` };
  if (row.state === 'none') return { main: '계정 예산 없음', sub: '구글에 적용 중인 계정 예산이 없어요' };
  return { main: '확인하지 못함', sub: '다음 확인 때 다시 시도해요' };
}

export function GoogleBudgetCard({ filterValue }: { filterValue: string }) {
  const [items, setItems] = useState<GoogleBudgetStatus[]>([]);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let alive = true;
    apiFetch<{ items: GoogleBudgetStatus[] }>('/google-budget')
      .then(r => { if (alive) setItems(r.items ?? []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);
  const rows = sortGoogleBudgetForHome(items, filterValue);
  // 구글 계정이 연결되지 않았거나 아직 확인 전이면 카드를 숨깁니다.
  if (!rows.length) return null;
  const emptyCount = rows.filter(isGoogleBudgetEmpty).length;
  const checkedAt = rows.map(row => row.checked_at).filter(Boolean).sort().pop();
  const time = (value: string) => new Date(value).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <section className="card home-google-budget-card" style={{ marginBottom: 16, borderColor: emptyCount ? '#fecaca' : undefined }}>
      <div className="home-card-head home-card-head-compact" style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <MediaLogo name="google" size={16} />
          <h2 style={{ margin: 0 }}>구글 잔여예산</h2>
        </div>
        <small style={{ color: 'var(--text-secondary)' }}>
          {emptyCount ? `${emptyCount}개 계정 예산 소진` : '30분마다 확인'}
          {checkedAt ? ` · ${time(checkedAt)} 확인` : ''}
        </small>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
        {(showAll ? rows : rows.slice(0, VISIBLE_COUNT)).map(row => {
          const empty = isGoogleBudgetEmpty(row);
          const limited = row.state === 'limited';
          const text = googleBudgetText(row);
          return (
            <div key={`${row.advertiser_id}:${row.account_id}`} style={{ border: `1px solid ${empty ? '#fecaca' : 'var(--border, #e5e7eb)'}`, background: empty ? '#fef2f2' : undefined, borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
                {empty ? <AlertTriangle size={14} color="#b91c1c" aria-hidden="true" />
                  : limited ? <CheckCircle2 size={14} color="#15803d" aria-hidden="true" />
                    : <CircleHelp size={14} aria-hidden="true" />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.advertiser_name}</span>
              </div>
              <div style={{ fontSize: limited ? 20 : 16, lineHeight: '30px', fontWeight: 700, marginTop: 4, color: empty ? '#b91c1c' : limited ? undefined : 'var(--text-secondary)' }}>
                {limited && <Wallet size={15} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-2px' }} />}{text.main}
              </div>
              <small style={{ color: empty ? '#b91c1c' : 'var(--text-secondary)' }}>{text.sub}</small>
              {row.state && row.last_error && row.checked_at && <small style={{ display: 'block', color: '#b45309' }}>최근 확인 실패 · {time(row.checked_at)} 값</small>}
            </div>
          );
        })}
      </div>
      {rows.length > VISIBLE_COUNT && (
        <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => setShowAll(v => !v)}>
          {showAll ? '접기' : `전체 ${rows.length}개 보기`}
        </button>
      )}
    </section>
  );
}
