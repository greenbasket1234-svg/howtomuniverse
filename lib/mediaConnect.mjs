/**
 * 광고주 계정이 '내 계정 > 매체 연결'에서 자기 매체 계정을 직접 연결하기(2027-01-02).
 *
 * - 네이버 검색광고: 광고주 본인의 CUSTOMER_ID·API Key·Secret Key를 넣습니다. 키가 그 계정의 것이어야 네이버 확인이
 *   통과하므로 본인 계정임이 확인됩니다. 확인이 통과하면 바로 연결합니다(직원 승인 없음, 업무 알림방에 알림).
 * - 메타·구글·카카오모먼트: 회사 공용 로그인으로 읽는 매체라, 광고주가 남의 계정 번호를 넣어도 확인이 통과할 수 있습니다.
 *   그래서 광고주는 '연결 요청'만 보내고, 직원이 확인한 뒤 승인해야 연결됩니다.
 * - 어느 쪽이든 같은 매체 계정이 다른 광고주에 이미 연결돼 있으면 막습니다. 같은 계정이 두 광고주에 붙으면
 *   한쪽 권한으로 다른 쪽 캠페인을 다룰 수 있게 되기 때문입니다(server.mjs resolveCampaignAdvertiserId).
 *
 * 여기에는 DB·매체 호출 없이 판단만 둡니다(시험하기 쉽게).
 */
import { accountIdsOfRow, bareMetaAccountId } from './metaAccounts.mjs';

/** 광고주가 키를 직접 넣어 바로 연결하는 매체 */
export const SELF_KEY_CHANNELS = ['naver'];
/** 광고주는 요청만 하고 직원이 승인하는 매체 */
export const REQUEST_CHANNELS = ['meta', 'google', 'kakao'];

export const MEDIA_CONNECT_LABEL = { naver: '네이버 검색광고', meta: '메타', google: '구글 애즈', kakao: '카카오모먼트' };

/** 비교·저장용으로 계정 번호를 정리합니다. 형식이 틀리면 빈 문자열입니다. */
export function normalizeMediaAccountId(channel, value) {
  const text = String(value ?? '').trim();
  if (channel === 'meta') { const bare = bareMetaAccountId(text); return /^\d{3,25}$/.test(bare) ? bare : ''; }
  if (channel === 'google') { const digits = text.replace(/[\s-]/g, ''); return /^\d{10}$/.test(digits) ? digits : ''; }
  if (channel === 'naver' || channel === 'kakao') return /^\d{3,20}$/.test(text) ? text : '';
  return '';
}

export function accountIdFormatHint(channel) {
  if (channel === 'meta') return '메타 광고계정 ID는 숫자예요(act_ 뒤의 숫자).';
  if (channel === 'google') return '구글 애즈 고객 ID는 10자리 숫자예요(123-456-7890).';
  if (channel === 'kakao') return '카카오모먼트 광고계정 ID는 숫자예요.';
  return '네이버 검색광고 CUSTOMER_ID는 숫자예요.';
}

/** 같은 매체 계정이 연결된 다른 광고주 ID를 찾습니다. rows: 같은 매체의 media_accounts 행들(advertiser_id, account_id, extra_account_ids). */
export function findOtherAdvertiserWithAccount(rows, { channel, accountId, advertiserId }) {
  const target = normalizeMediaAccountId(channel, accountId);
  if (!target) return null;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (String(row.advertiser_id) === String(advertiserId)) continue;
    const ids = accountIdsOfRow(row).map(id => normalizeMediaAccountId(channel, id)).filter(Boolean);
    if (ids.includes(target)) return String(row.advertiser_id);
  }
  return null;
}

export const DUPLICATE_ACCOUNT_MESSAGE = '이 매체 계정은 이미 다른 광고주에 연결돼 있어 연결할 수 없어요. 담당자에게 문의해 주세요.';

/** 네이버 직접 연결 입력 확인. 오류 문구 또는 정리된 값. */
export function normalizeNaverSelfInput(body) {
  const customerId = normalizeMediaAccountId('naver', body?.customerId);
  const apiKey = String(body?.apiKey ?? '').trim();
  const secretKey = String(body?.secretKey ?? '').trim();
  if (!customerId) return { error: accountIdFormatHint('naver') };
  if (apiKey.length < 10 || apiKey.length > 300 || /\s/.test(apiKey)) return { error: 'API Key(액세스 라이선스)를 다시 확인해 주세요.' };
  if (secretKey.length < 10 || secretKey.length > 300 || /\s/.test(secretKey)) return { error: 'Secret Key(비밀 키)를 다시 확인해 주세요.' };
  return { value: { customerId, apiKey, secretKey } };
}

/** 연결 요청 입력 확인. */
export function normalizeConnectRequestInput(body) {
  const channel = String(body?.channel ?? '');
  if (!REQUEST_CHANNELS.includes(channel)) return { error: '메타·구글 애즈·카카오모먼트만 연결을 요청할 수 있어요.' };
  const accountId = normalizeMediaAccountId(channel, body?.accountId);
  if (!accountId) return { error: accountIdFormatHint(channel) };
  const note = String(body?.note ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500);
  return { value: { channel, accountId, note } };
}

/** 화면에 보여줄 계정 번호(앞뒤만): 네이버 1234567 → 12•••67 */
export function accountIdHint(value) {
  const text = String(value ?? '');
  if (text.length <= 4) return text ? `${text[0]}•••` : '';
  return `${text.slice(0, 2)}•••${text.slice(-2)}`;
}

/** 승인할 때 media_accounts에 넣을 계정 목록. 메타는 기존 계정에 더하고, 구글·카카오는 한 계정만 둡니다. */
export function accountIdsAfterApproval(channel, currentRow, accountId) {
  const id = normalizeMediaAccountId(channel, accountId);
  if (channel !== 'meta') return [id];
  const current = currentRow?.status === 'connected' ? accountIdsOfRow(currentRow).map(x => normalizeMediaAccountId('meta', x)).filter(Boolean) : [];
  return current.includes(id) ? current : [...current, id];
}

/** 광고주 한 곳의 네이버 키 확인 시도 제한(한 시간에 몇 번). 메모리에만 둡니다. */
export function createAttemptLimiter({ max = 10, windowMs = 60 * 60 * 1000, now = () => Date.now() } = {}) {
  const hits = new Map();
  return {
    allow(key) {
      const t = now();
      const list = (hits.get(key) || []).filter(x => t - x < windowMs);
      if (list.length >= max) { hits.set(key, list); return false; }
      list.push(t); hits.set(key, list); return true;
    },
  };
}
