/**
 * Meta 캠페인·광고 세트·광고(소재) ON/OFF 전에 "이 대상이 정말 이 광고주의 연결된
 * Meta 광고 계정 소속인가"를 확인합니다. 공유 토큰은 여러 광고 계정 권한을 갖고 있어서,
 * 다른 광고주의 대상 ID가 넘어오면 외부 쓰기를 막아야 합니다.
 *
 * (2026-12-13) 예전 확인은 daily_metrics의 campaign_id·adgroup_id·ad_id 칸과
 * campaign_management 표를 조회했는데, 실제 DB에는 그 칸도 그 표도 없습니다. 조회가 매번
 * 실패했고 실패를 "소속 아님"으로 처리해, 9월 17일부터 모든 Meta ON/OFF(예약·수동)가
 * "소속으로 확인되지 않습니다"로 막혔습니다. 이제는 실제로 있는 표를 보고, DB에 아직
 * 없는 새 대상은 Meta에 직접 소속 계정을 물어 확인합니다. 조회 오류는 숨기지 않습니다.
 *
 * 확인 순서
 *  1. 서버 DB(동기화된 데이터): ad_entity_status, creative_daily_metrics, campaign_daily_metrics
 *     - 이 광고주 행이 있으면 허용
 *     - 다른 광고주 행만 있으면 차단(Meta에 묻지 않음)
 *  2. DB에 없으면 Meta에 대상의 account_id를 물어, 이 광고주의 연결된 Meta 계정과 같을 때만 허용
 */

/** 'act_123' → '123'. Meta account_id는 상황에 따라 act_ 접두사가 붙거나 안 붙습니다. */
export function normalizeMetaAccountId(value) {
  return String(value ?? '').trim().replace(/^act_/i, '');
}

const OWN_ROW_QUERIES = [
  {
    table: 'ad_entity_status',
    sql: `SELECT advertiser_id::text AS advertiser_id FROM ad_entity_status
          WHERE tenant_id=$1 AND channel='meta' AND entity_id=$2 LIMIT 20`,
  },
  {
    table: 'creative_daily_metrics',
    sql: `SELECT DISTINCT advertiser_id::text AS advertiser_id FROM creative_daily_metrics
          WHERE tenant_id=$1 AND channel='meta' AND (campaign_id=$2 OR adgroup_id=$2 OR ad_id=$2) LIMIT 20`,
  },
  {
    table: 'campaign_daily_metrics',
    sql: `SELECT DISTINCT advertiser_id::text AS advertiser_id FROM campaign_daily_metrics
          WHERE tenant_id=$1 AND channel='meta' AND campaign_id=$2 LIMIT 20`,
  },
];

/**
 * @param {object} p
 * @param {string} p.tenantId
 * @param {string} p.advertiserId
 * @param {string} p.targetId
 * @param {(sql: string, params: unknown[]) => Promise<{ rows: any[] }>} p.query  DB 조회 함수
 * @param {(path: string, params: Record<string,string>) => Promise<any>} [p.graphGet]  Meta GET 함수
 * @returns {Promise<{ owned: boolean, via?: string, reason: string, errors: string[] }>}
 */
export async function verifyMetaTargetOwnership({ tenantId, advertiserId, targetId, query, graphGet }) {
  const errors = [];
  const adv = String(advertiserId || '').trim();
  const target = String(targetId || '').trim();
  if (!tenantId || !adv || !target || typeof query !== 'function') {
    return { owned: false, reason: 'missing_input', errors };
  }

  // 1) 동기화된 DB 데이터
  const foundAdvertisers = new Set();
  for (const q of OWN_ROW_QUERIES) {
    try {
      const r = await query(q.sql, [String(tenantId), target]);
      for (const row of r?.rows || []) if (row?.advertiser_id) foundAdvertisers.add(String(row.advertiser_id));
    } catch (error) {
      errors.push(`${q.table}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (foundAdvertisers.has(adv)) return { owned: true, via: 'db', reason: 'db_match', errors };
  if (foundAdvertisers.size > 0) return { owned: false, via: 'db', reason: 'other_advertiser', errors };

  // 2) DB에 아직 없는 대상(동기화 전에 만든 광고 등) → Meta에 소속 계정을 직접 확인
  if (typeof graphGet !== 'function') return { owned: false, reason: errors.length ? 'db_error' : 'not_found', errors };
  let accountRows = [];
  try {
    const r = await query(
      `SELECT account_id, extra_account_ids FROM media_accounts
       WHERE tenant_id=$1 AND advertiser_id::text=$2 AND channel='meta' AND status='connected'`,
      [String(tenantId), adv]
    );
    accountRows = r?.rows || [];
  } catch (error) {
    errors.push(`media_accounts: ${error instanceof Error ? error.message : String(error)}`);
    return { owned: false, reason: 'db_error', errors };
  }
  // 광고계정이 여러 개인 광고주(extra_account_ids)는 그 계정들도 이 광고주 소속으로 봅니다.
  const connected = new Set(accountRows
    .flatMap(row => [row?.account_id, ...(Array.isArray(row?.extra_account_ids) ? row.extra_account_ids : [])])
    .map(normalizeMetaAccountId).filter(Boolean));
  if (connected.size === 0) return { owned: false, reason: 'no_connected_account', errors };

  try {
    const data = await graphGet(`/${encodeURIComponent(target)}`, { fields: 'account_id' });
    const targetAccount = normalizeMetaAccountId(data?.account_id);
    if (targetAccount && connected.has(targetAccount)) return { owned: true, via: 'meta', reason: 'meta_match', errors };
    return { owned: false, via: 'meta', reason: targetAccount ? 'other_account' : 'not_found', errors };
  } catch (error) {
    errors.push(`meta: ${error instanceof Error ? error.message : String(error)}`);
    return { owned: false, reason: 'lookup_error', errors };
  }
}

/** 차단 사유를 사람이 읽을 문장으로. */
export function ownershipDeniedMessage(result, targetId, advertiserId) {
  const base = `변경 대상(${targetId})이 광고주(${advertiserId})의 연결된 Meta 계정 소속으로 확인되지 않습니다. 외부 쓰기를 차단합니다.`;
  switch (result?.reason) {
    case 'other_advertiser': return `${base} (다른 광고주의 대상입니다)`;
    case 'other_account': return `${base} (Meta 기준으로 다른 광고 계정 소속입니다)`;
    case 'no_connected_account': return `${base} (이 광고주에 연결된 Meta 계정이 없습니다)`;
    case 'db_error':
    case 'lookup_error': return `${base} (소속 확인 중 오류: ${(result.errors || []).join(' / ').slice(0, 300)})`;
    default: return base;
  }
}
