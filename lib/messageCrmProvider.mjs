/**
 * 카카오 메시지 CRM 발송사(카카오 공식 딜러사) 연결.
 * ------------------------------------------------------------------
 * 기본은 센드온(lib/sendonProvider.mjs)이고, 이 파일에는 솔라피(SOLAPI)와 발송사 고르기가 있습니다.
 * 발송사는 같은 모양(configured/missingEnv/send/fetchStatuses, 선택: prepare/check)입니다. 솔라피 키는 환경 변수에만 둡니다: SOLAPI_API_KEY, SOLAPI_API_SECRET.
 * 키가 없으면 configured() = false이고, 서버는 발송 승인·발송을 막고 화면에 '발송 미연동'을 보여 줍니다.
 *
 * 솔라피 문서(2026-12 확인)
 * - 인증: Authorization: HMAC-SHA256 apiKey=…, date=ISO8601, salt=…, signature=hex(HMAC_SHA256(date+salt, apiSecret))
 * - 발송: POST https://api.solapi.com/messages/v4/send-many/detail  { messages: [...], allowDuplicates: false, showMessageList: true }
 *   알림톡 type ATA, kakaoOptions { pfId, templateId, variables {"#{이름}": "값"}, disableSms }
 *   브랜드 메시지 type BMS_TEXT, kakaoOptions { pfId, bms { targeting: 'I', chatBubbleType: 'TEXT', buttons } } (채널 친구에게만)
 * - 결과: GET https://api.solapi.com/messages/v4/list?groupId=…&limit=500&startKey=… → messageList는 messageId를 키로 한 객체
 */
import crypto from 'node:crypto';
import { createSendonProvider } from './sendonProvider.mjs';

export const SOLAPI_BASE = 'https://api.solapi.com';
const REQUIRED_ENV = ['SOLAPI_API_KEY', 'SOLAPI_API_SECRET'];

export function solapiAuthHeader(apiKey, apiSecret, { date = new Date().toISOString(), salt = crypto.randomBytes(16).toString('hex') } = {}) {
  const signature = crypto.createHmac('sha256', apiSecret).update(date + salt).digest('hex');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

/** 공통 메시지(buildOutgoingMessage 결과) → 솔라피 메시지 */
export function toSolapiMessage(msg) {
  if (msg.kind === 'alimtalk') {
    const variables = {};
    if (/#\{이름\}/.test(msg.templateText || '')) variables['#{이름}'] = msg.name || '고객';
    return {
      to: msg.to,
      type: 'ATA',
      kakaoOptions: { pfId: msg.pfId, templateId: msg.templateId, variables, disableSms: true },
      customFields: { recipientId: msg.recipientId },
    };
  }
  const bms = { targeting: 'I', chatBubbleType: 'TEXT' };
  if (msg.button) bms.buttons = [{ name: msg.button.name, linkType: 'WL', linkMobile: msg.button.url, linkPc: msg.button.url }];
  return {
    to: msg.to,
    type: 'BMS_TEXT',
    text: msg.text,
    kakaoOptions: { pfId: msg.pfId, bms },
    customFields: { recipientId: msg.recipientId },
  };
}

/**
 * 솔라피 발송 응답 → 수신자별 결과.
 * 접수된 메시지(messageList)는 accepted, 접수 실패(failedMessageList)는 failed.
 * 응답에서 찾지 못한 수신자는 unknown(보냈는지 모름: 다시 보내지 않음).
 */
export function parseSolapiSendResponse(json, messages) {
  const byRecipient = new Map();
  const byTo = new Map(messages.map(m => [m.to, m.customFields?.recipientId]));
  const idOf = (entry) => entry?.customFields?.recipientId || byTo.get(entry?.to) || null;
  for (const f of Array.isArray(json?.failedMessageList) ? json.failedMessageList : []) {
    const id = idOf(f);
    if (id) byRecipient.set(id, { status: 'failed', messageId: f.messageId || null, statusCode: String(f.statusCode ?? ''), statusMessage: String(f.statusMessage ?? f.reason ?? '').slice(0, 300) });
  }
  const list = json?.messageList;
  const entries = Array.isArray(list) ? list : (list && typeof list === 'object' ? Object.entries(list).map(([k, v]) => ({ messageId: k, ...v })) : []);
  for (const m of entries) {
    const id = idOf(m);
    if (!id || byRecipient.has(id)) continue;
    const code = String(m.statusCode ?? '');
    const failed = Boolean(code) && !['2000', '3000', '4000'].includes(code);
    byRecipient.set(id, { status: failed ? 'failed' : 'accepted', messageId: m.messageId || null, statusCode: code, statusMessage: String(m.statusMessage ?? m.reason ?? '').slice(0, 300) });
  }
  return messages.map(m => {
    const id = m.customFields?.recipientId;
    return { recipientId: id, ...(byRecipient.get(id) || { status: 'unknown', messageId: null, statusCode: '', statusMessage: '발송사 응답에서 찾지 못했어요.' }) };
  });
}

export function createSolapiProvider(env = process.env, fetchImpl = globalThis.fetch) {
  const apiKey = String(env.SOLAPI_API_KEY || '').trim();
  const apiSecret = String(env.SOLAPI_API_SECRET || '').trim();
  const configured = Boolean(apiKey && apiSecret);
  async function call(method, path, body) {
    const res = await fetchImpl(`${SOLAPI_BASE}${path}`, {
      method,
      headers: { Authorization: solapiAuthHeader(apiKey, apiSecret), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      const message = json?.errorMessage || json?.message || `HTTP ${res.status}`;
      const err = new Error(`솔라피 오류: ${String(message).slice(0, 200)}`);
      err.status = res.status;
      // 4xx는 솔라피가 받지 않은 것(인증·형식 오류). 5xx·끊김은 접수됐는지 알 수 없어요.
      err.definitelyNotSent = res.status >= 400 && res.status < 500;
      throw err;
    }
    return json;
  }
  return {
    name: 'solapi',
    label: '솔라피',
    kinds: ['alimtalk', 'brand'],
    configured: () => configured,
    missingEnv: () => REQUIRED_ENV.filter(k => !String(env[k] || '').trim()),
    /** messages: buildOutgoingMessage 결과 배열(최대 500) → { groupId, results } */
    async send(messages) {
      if (!configured) throw Object.assign(new Error('발송 미연동: 솔라피 키가 없어요.'), { definitelyNotSent: true });
      const solapiMessages = messages.map(toSolapiMessage);
      const json = await call('POST', '/messages/v4/send-many/detail', { messages: solapiMessages, allowDuplicates: false, showMessageList: true });
      return { groupId: json?.groupInfo?.groupId || json?.groupId || null, results: parseSolapiSendResponse(json, solapiMessages) };
    },
    /** 그룹의 메시지별 최종 상태. → [{ messageId, statusCode, reason }] */
    async fetchStatuses(groupId) {
      if (!configured || !groupId) return [];
      const out = [];
      let startKey = '';
      for (let page = 0; page < 40; page += 1) {
        const qs = new URLSearchParams({ groupId, limit: '500' });
        if (startKey) qs.set('startKey', startKey);
        const json = await call('GET', `/messages/v4/list?${qs}`);
        const list = json?.messageList && typeof json.messageList === 'object' ? json.messageList : {};
        for (const [messageId, m] of Object.entries(list)) out.push({ messageId, statusCode: String(m?.statusCode ?? ''), reason: String(m?.reason ?? '').slice(0, 300) });
        startKey = json?.nextKey || '';
        if (!startKey) break;
      }
      return out;
    },
  };
}

/** 쓸 발송사: 센드온. 센드온 키가 없고 솔라피 키만 있는 서버는 끊기지 않게 솔라피를 그대로 씁니다. */
export function createMessageCrmProvider(env = process.env, fetchImpl = globalThis.fetch) {
  const sendon = createSendonProvider(env, fetchImpl);
  if (sendon.configured()) return sendon;
  const solapi = createSolapiProvider(env, fetchImpl);
  return solapi.configured() ? solapi : sendon;
}
