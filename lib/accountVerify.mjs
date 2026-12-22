/**
 * 광고계정을 저장하기 전에 그 계정으로 실제 접속이 되는지 확인합니다.
 *
 * 예전에는 키가 틀려도 '연결됨'으로 먼저 저장하고, 뒤이은 수집이 실패해도 상태를 되돌리지 않았습니다
 * (2026-12-22 웰컴투바베큐 네이버: 인증 실패인데 '연결됨'으로 보임). 이제 확인에 실패하면 저장하지 않습니다.
 *
 * 매체 호출 자체는 server.mjs가 넘겨주는 checkers가 하고, 여기서는 무엇을 확인할지와 안내 문구만 정합니다.
 */
import { bareMetaAccountId, normalizeMetaAccountIdList, accountIdsOfRow } from './metaAccounts.mjs';

export const VERIFY_TIMEOUT_MS = 25_000;
export const ACCOUNT_VERIFY_FAILED = 'account_verify_failed';

export const VERIFY_LABEL = {
  meta: 'Meta', naver: '네이버', google: '구글', kakao: '카카오모먼트', cafe24: '카페24', naver_store: '네이버 스마트스토어',
};
/** 광고주마다 키를 직접 넣는 매체. 나머지는 회사 공용 로그인으로 광고계정 ID만 고릅니다. */
const KEYED_CHANNELS = new Set(['naver', 'cafe24', 'naver_store']);

const bareId = (channel, value) => {
  const text = String(value ?? '').trim();
  if (channel === 'meta') return String(bareMetaAccountId(text) || '');
  if (channel === 'google' || channel === 'kakao') return text.replace(/\D/g, '');
  return text;
};

/**
 * 이번 저장에서 새로 확인해야 하는 접속 정보를 돌려줍니다. 확인할 것이 없으면 null입니다.
 * 광고주 정보 수정 화면은 이미 연결된 계정도 그대로 다시 보내므로, 바뀐 것이 없으면 확인하지 않습니다
 * (토큰이 잠깐 만료됐다고 전화번호 수정까지 막히면 안 됩니다).
 * @param {object} incoming 요청으로 들어온 계정
 * @param {object|null} current 지금 저장된 계정(복호화된 api_key/secret_key 포함)
 */
export function verificationTarget(incoming, current = null) {
  const channel = incoming?.channel;
  if (!VERIFY_LABEL[channel] || incoming._remove) return null;
  if ((incoming.status || 'connected') !== 'connected') return null;
  const stored = current || {};
  const wasConnected = stored.status === 'connected';

  if (KEYED_CHANNELS.has(channel)) {
    const accountId = String(incoming.account_id || stored.account_id || '').trim();
    const sameId = !incoming.account_id || bareId(channel, incoming.account_id) === bareId(channel, stored.account_id);
    if (wasConnected && sameId && !incoming.api_key && !incoming.secret_key) return null;
    return { channel, accountId, apiKey: incoming.api_key || stored.api_key || '', secretKey: incoming.secret_key || stored.secret_key || '' };
  }

  const list = channel === 'meta' && Array.isArray(incoming.account_ids)
    ? normalizeMetaAccountIdList(incoming.account_ids)
    : [incoming.account_id].filter(Boolean);
  if (channel === 'meta' && Array.isArray(incoming.account_ids) && !list.length) return null; // 빈 목록은 연결 해제입니다.
  const known = new Set(wasConnected ? accountIdsOfRow(stored).map(id => bareId(channel, id)) : []);
  if (!list.length && known.size) return null;
  const accountIds = list.map(id => bareId(channel, id)).filter(id => !known.has(id));
  if (list.length && !accountIds.length) return null;
  return { channel, accountIds };
}

/** 매체 오류를 사람이 읽고 바로 조치할 수 있는 이유로 바꿉니다. */
export function verifyFailureReason(channel, error) {
  const label = VERIFY_LABEL[channel] || channel;
  const status = Number(error?.httpStatus || error?.kakaoStatus || 0);
  const raw = String(error?.message || '').slice(0, 300);
  if (error?.verifyTimeout || status === 429 || status >= 500 || /fetch failed|aborted|timeout/i.test(raw)) {
    return `${label} 서버가 지금 응답하지 않아 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.`;
  }
  if (channel === 'naver' && (status === 401 || status === 403)) {
    return `네이버가 인증을 거절했어요. CUSTOMER_ID, API Key, Secret Key가 모두 같은 네이버 광고계정의 값인지 확인해 주세요. (네이버 응답: ${raw})`;
  }
  return raw || '이유를 알 수 없는 오류예요. 잠시 뒤 다시 시도해 주세요.';
}

export function verifyFailureMessage(channel, error) {
  return `${VERIFY_LABEL[channel] || channel} 계정이 연동되지 않았어요. ${verifyFailureReason(channel, error)}`;
}

/**
 * 확인에 실패하면 안내 문구를 담은 오류를 던집니다.
 * status는 400입니다. 401을 쓰면 화면이 로그인 만료로 알고 로그아웃시킵니다.
 */
export async function verifyAccount(target, checkers, { timeoutMs = VERIFY_TIMEOUT_MS } = {}) {
  if (!target) return;
  const { channel } = target;
  let timer;
  try {
    if (KEYED_CHANNELS.has(channel) && (!target.accountId || !target.apiKey || !target.secretKey)) {
      throw new Error('계정 ID와 키를 모두 입력해 주세요.');
    }
    if (!KEYED_CHANNELS.has(channel) && !target.accountIds.some(Boolean)) throw new Error('광고계정을 선택해 주세요.');
    await Promise.race([
      checkers[channel](target),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { verifyTimeout: true })), timeoutMs); }),
    ]);
  } catch (error) {
    throw Object.assign(new Error(verifyFailureMessage(channel, error)), { status: 400, code: ACCOUNT_VERIFY_FAILED, channel });
  } finally {
    clearTimeout(timer);
  }
}
