import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Wallet } from 'lucide-react';
import { apiFetch } from '../../hooks/useApi';
import type { NaverBizmoneyStatus } from '../../utils/aiActionsApi';
import { matchesAdvertiserFilter } from '../../utils/advertiserMatch';
import { MediaLogo } from '../../components/MediaLogo';

/** 홈 화면용 네이버 비즈머니 잔액(무료). 유료 플랜과 상관없이 볼 수 있는 광고주의 마지막 확인 잔액을 보여줍니다. */
export function fetchHomeNaverBizmoney(): Promise<NaverBizmoneyStatus[]> {
  return apiFetch<{ items: NaverBizmoneyStatus[] }>('/naver-bizmoney').then(r => r.items ?? []);
}

/** 화면에 보여줄 순서: 잔액 0원(광고 중단)을 먼저, 그다음 잔액이 적은 순서. 광고주 필터가 있으면 그 광고주만. */
export function sortBizmoneyForHome(items: NaverBizmoneyStatus[], filterValue: string): NaverBizmoneyStatus[] {
  return items
    .filter(item => matchesAdvertiserFilter(item.advertiser_name || '', filterValue))
    .slice()
    .sort((a, b) => Number(b.exhausted) - Number(a.exhausted) || Number(isUnchecked(a)) - Number(isUnchecked(b)) || Number(a.balance ?? 0) - Number(b.balance ?? 0));
}

/** 아직 한 번도 잔액을 읽지 못한 계정(고객 ID·API 키가 틀린 경우 등). 0원으로 보이지 않게 따로 표시합니다. */
export function isUnchecked(item: NaverBizmoneyStatus): boolean {
  return item.balance === null || item.balance === undefined;
}

const won = (value: number) => `₩${Math.round(value).toLocaleString()}`;

export function NaverBizmoneyCard({ filterValue }: { filterValue: string }) {
  const [items, setItems] = useState<NaverBizmoneyStatus[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetchHomeNaverBizmoney().then(rows => { if (alive) setItems(rows); }).catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);
  const rows = sortBizmoneyForHome(items ?? [], filterValue);
  // 네이버 계정이 연결되지 않았거나 아직 확인 전이면 카드를 숨깁니다.
  if (!rows.length) return null;
  const emptyCount = rows.filter(row => row.exhausted).length;
  const checkedAt = rows.map(row => row.checked_at).filter(Boolean).sort().pop();
  return (
    <section className="card home-bizmoney-card" style={{ marginBottom: 16, borderColor: emptyCount ? '#fecaca' : undefined }}>
      <div className="home-card-head home-card-head-compact" style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <MediaLogo name="naver" size={16} />
          <h2 style={{ margin: 0 }}>네이버 비즈머니 잔액</h2>
        </div>
        <small style={{ color: 'var(--text-secondary)' }}>
          {emptyCount ? `${emptyCount}개 계정 잔액 0원 · 광고가 노출되지 않아요` : '30분마다 확인'}
          {checkedAt ? ` · ${new Date(checkedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 확인` : ''}
        </small>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
        {rows.slice(0, 8).map(row => {
          const balance = Number(row.balance ?? 0);
          if (isUnchecked(row)) {
            return (
              <div key={`${row.advertiser_id}:${row.account_id}`} style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
                  <AlertTriangle size={14} color="#b45309" aria-hidden="true" />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.advertiser_name}</span>
                </div>
                <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6, color: '#b45309' }}>잔액 확인 안 됨</div>
                <small style={{ color: 'var(--text-secondary)' }}>네이버 고객 ID·API 키를 확인해 주세요</small>
              </div>
            );
          }
          return (
            <div key={`${row.advertiser_id}:${row.account_id}`} style={{ border: `1px solid ${row.exhausted ? '#fecaca' : 'var(--border, #e5e7eb)'}`, background: row.exhausted ? '#fef2f2' : undefined, borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)' }}>
                {row.exhausted ? <AlertTriangle size={14} color="#b91c1c" aria-hidden="true" /> : <CheckCircle2 size={14} color="#15803d" aria-hidden="true" />}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.advertiser_name}</span>
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: row.exhausted ? '#b91c1c' : undefined }}>
                <Wallet size={15} aria-hidden="true" style={{ marginRight: 4, verticalAlign: '-2px' }} />{won(balance)}
              </div>
              {row.exhausted && <small style={{ color: '#b91c1c' }}>충전하면 광고가 다시 나가요</small>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
