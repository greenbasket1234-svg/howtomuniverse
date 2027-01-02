/**
 * 카카오 메시지 CRM 발송사: 센드온(https://www.sendon.io)
 * ------------------------------------------------------------------
 * 키는 환경 변수에만 둡니다: SENDON_ID(센드온 계정 아이디), SENDON_API_KEY.
 * 센드온 콘솔의 'API KEY > 허용 IP 관리'에 이 서버의 고정 IP를 넣어야 호출이 됩니다(없으면 모두 거절).
 *
 * 센드온 문서·공식 SDK 1.0.6 확인(2027-01)
 * - 인증: Authorization: Basic base64(ID:APIKEY)
 * - HTTP는 늘 200이고 성공 여부는 본문 code(200 = 성공)로 봅니다.
 * - 알림톡: POST /v2/messages/kakao/alim-talk { sendProfileId, templateId, to: [{ phone, variables }] } 최대 1,000명
 * - 브랜드 메시지: POST /v2/messages/kakao/brand-message { sendProfileId, templateCode, to, targeting: 'I' } 본문은 미리 만든 템플릿만
 * - 문자: POST /v2/messages/sms { type: SMS|LMS, from, to, title(LMS), message, isAd } 발신번호는 센드온에 등록·승인된 것만.
 *   API로 보낸 문자는 계정주가 콘솔 '발신번호 > 발송 후 승인'에서 승인해야 하고, 오래 두면 API 발송이 제한될 수 있습니다.
 * - 발송 응답은 groupId뿐이고 메시지별 ID가 없습니다. 결과 조회에는 받는 번호가 오므로,
 *   번호 대신 (그룹, 번호)를 비밀키로 해시한 값을 메시지 ID로 저장해 맞춥니다(발송 뒤 번호를 지우는 규칙 유지).
 */
import crypto from 'node:crypto';
import { CRM_KINDS, isSmsKind, normalizePhone, smsTypeOf } from './messageCrm.mjs';

export const SENDON_BASE = 'https://api.sendon.io';
export const SENDON_BRAND_BODY_MAX = 1000;
const REQUIRED_ENV = ['SENDON_ID', 'SENDON_API_KEY'];
const NAME_VARIABLE = '#{이름}';
const seg = encodeURIComponent;

export function sendonAuthHeader(id, apiKey) {
  return `Basic ${Buffer.from(`${id}:${apiKey}`, 'utf8').toString('base64')}`;
}

/** 저장해 둘 메시지 ID: 번호를 남기지 않고 결과와 맞추기 위한 값 */
export function sendonMessageKey(secret, groupId, phone) {
  const to = normalizePhone(phone) || String(phone ?? '');
  return `sdo_${crypto.createHmac('sha256', secret).update(`${groupId}:${to}`).digest('hex').slice(0, 40)}`;
}

/** 센드온 메시지 상태 → 수신자 상태 */
export function sendonRecipientStatus(status) {
  if (status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED' || status === 'CANCELED') return 'failed';
  return 'accepted';
}

/** 공통 메시지 묶음(buildOutgoingMessage 결과, 한 발송의 것) → { path, body } */
export function toSendonRequest(messages) {
  const first = messages[0];
  const mixed = messages.some(m => m.kind !== first.kind || m.pfId !== first.pfId || m.templateId !== first.templateId);
  if (mixed) throw Object.assign(new Error('한 묶음에는 같은 채널·템플릿의 메시지만 넣을 수 있어요.'), { definitelyNotSent: true });
  if (isSmsKind(first.kind)) {
    if (!first.from) throw Object.assign(new Error('문자 발신번호가 없어 보내지 않았어요.'), { definitelyNotSent: true });
    const type = smsTypeOf(first.text);
    return {
      path: '/v2/messages/sms',
      body: {
        type, from: first.from, to: messages.map(m => m.to), message: first.text, isAd: first.kind === 'sms_ad',
        ...(type === 'LMS' ? { title: String(first.title || '안내').slice(0, 20) } : {}),
      },
    };
  }
  if (!first.templateId) throw Object.assign(new Error('센드온 템플릿이 없어 보내지 않았어요.'), { definitelyNotSent: true });
  const hasName = String(first.templateText || '').includes(NAME_VARIABLE);
  const to = messages.map(m => (hasName ? { phone: m.to, variables: { [NAME_VARIABLE]: m.name || '고객' } } : m.to));
  const common = { sendProfileId: first.pfId, to, fallback: { fallbackType: 'NONE' } };
  return first.kind === 'alimtalk'
    ? { path: '/v2/messages/kakao/alim-talk', body: { ...common, templateId: first.templateId } }
    : { path: '/v2/messages/kakao/brand-message', body: { ...common, templateCode: first.templateId, targeting: 'I' } };
}

const sameText = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();

export function createSendonProvider(env = process.env, fetchImpl = globalThis.fetch) {
  const id = String(env.SENDON_ID || '').trim();
  const apiKey = String(env.SENDON_API_KEY || '').trim();
  const configured = Boolean(id && apiKey);

  async function call(method, path, body) {
    if (!configured) throw Object.assign(new Error('발송 미연동: 센드온 키가 없어요.'), { definitelyNotSent: true });
    const res = await fetchImpl(`${SENDON_BASE}${path}`, {
      method,
      headers: { Authorization: sendonAuthHeader(id, apiKey), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    let json = null;
    try { json = JSON.parse(await res.text()); } catch { json = null; }
    const code = Number(json?.code ?? (res.ok ? NaN : res.status));
    if (!res.ok || code !== 200) {
      const message = json?.message || (json ? `응답 코드 ${json.code ?? res.status}` : `HTTP ${res.status}, 읽을 수 없는 응답`);
      const err = new Error(`센드온 오류: ${String(message).slice(0, 200)}`);
      err.status = Number.isFinite(code) ? code : res.status;
      // 4xx(시간 초과 408 제외)는 센드온이 받지 않은 것. 그 밖에는 접수됐는지 알 수 없어요.
      err.definitelyNotSent = err.status >= 400 && err.status < 500 && err.status !== 408;
      throw err;
    }
    return json.data;
  }

  return {
    name: 'sendon',
    label: '센드온',
    kinds: CRM_KINDS,
    configured: () => configured,
    missingEnv: () => REQUIRED_ENV.filter(k => !String(env[k] || '').trim()),

    /**
     * 승인 직전 확인. 보낼 본문과 센드온 템플릿이 같은지 보고, 광고는 이 발송의 본문 그대로 템플릿을 만듭니다.
     * @returns {{ templateId: string, blocker?: string }} blocker가 있으면 승인하지 않아요(templateId는 저장해 다시 만들지 않게 함).
     */
    async prepare({ kind, pfId, templateId, title, text, button }) {
      if (isSmsKind(kind)) return { templateId: null };
      const base = `/v2/messages/kakao/send-profiles/${seg(pfId)}`;
      if (kind === 'alimtalk') {
        const t = await call('GET', `${base}/templates/${seg(templateId)}`);
        if (t?.status !== 'APPROVED') return { templateId, blocker: '센드온에서 이 알림톡 템플릿이 아직 승인 상태가 아니에요.' };
        if (!sameText(t.templateContent, text)) return { templateId, blocker: '센드온에 승인된 템플릿 본문과 유니버스에 적은 본문이 달라요. 템플릿을 똑같이 맞춘 뒤 다시 요청해 주세요.' };
        return { templateId };
      }
      if (text.length > SENDON_BRAND_BODY_MAX) return { templateId: templateId || null, blocker: `센드온 광고 본문은 수신거부 문구까지 ${SENDON_BRAND_BODY_MAX.toLocaleString('ko-KR')}자까지예요(지금 ${text.length.toLocaleString('ko-KR')}자).` };
      let code = templateId;
      if (!code) {
        const buttons = button ? [{ name: button.name, linkType: 'WL', linkM: button.url, linkP: button.url }] : undefined;
        const made = await call('POST', `${base}/brand-message-templates/text`, { templateName: String(title).slice(0, 50), content: text, buttons });
        code = made?.templateCode;
        if (!code) throw new Error('센드온이 템플릿 코드를 주지 않았어요.');
      }
      const t = await call('GET', `${base}/brand-message-templates/${seg(code)}`).catch(error => ({ checkError: error.message }));
      if (t?.status === 'APPROVED') return { templateId: code };
      if (t?.status === 'REJECTED') return { templateId: code, blocker: '센드온에서 광고 템플릿이 반려됐어요. 이 요청은 반려하고 본문을 고쳐 다시 요청해 주세요.' };
      return { templateId: code, blocker: `센드온에 광고 템플릿을 등록했고 승인을 기다리는 중이에요. 잠시 뒤 다시 승인을 눌러 주세요.${t?.checkError ? ` (${t.checkError})` : ''}` };
    },

    /** messages: buildOutgoingMessage 결과 배열(최대 1,000) → { groupId, results } */
    async send(messages) {
      if (!configured) throw Object.assign(new Error('발송 미연동: 센드온 키가 없어요.'), { definitelyNotSent: true });
      if (!messages.length) return { groupId: null, results: [] };
      const { path, body } = toSendonRequest(messages);
      const data = await call('POST', path, body);
      const groupId = data?.groupId || null;
      return {
        groupId,
        results: messages.map(m => (groupId
          ? { recipientId: m.recipientId, status: 'accepted', messageId: sendonMessageKey(apiKey, groupId, m.to), statusCode: '', statusMessage: '' }
          : { recipientId: m.recipientId, status: 'unknown', messageId: null, statusCode: '', statusMessage: '센드온이 발송 번호를 주지 않아 결과를 확인할 수 없어요.' })),
      };
    },

    /** 그룹의 메시지별 상태. → [{ messageId, status, statusCode, reason }] */
    async fetchStatuses(groupId) {
      if (!configured || !groupId) return [];
      const out = [];
      let cursor = '';
      for (let page = 0; page < 40; page += 1) {
        const qs = new URLSearchParams({ limit: '500' });
        if (cursor) qs.set('cursor', cursor);
        const data = await call('GET', `/v2/statistics/messaging/groups/${seg(groupId)}/messages?${qs}`);
        for (const m of data?.results || []) {
          out.push({ messageId: sendonMessageKey(apiKey, groupId, m.to), status: sendonRecipientStatus(m.messageStatus), statusCode: String(m.resultCode ?? ''), reason: String(m.resultText ?? '').slice(0, 300) });
        }
        const next = data?.cursor ? String(data.cursor) : '';
        if (!next || next === cursor) break;
        cursor = next;
      }
      return out;
    },

    /** 연결 확인(하우투엠 담당자용): 등록된 채널·발신번호와 우리 계정 단가. 아무것도 보내지 않아요. */
    async check() {
      const [profiles, cost, numbers] = await Promise.all([
        call('GET', '/v2/messages/kakao/send-profiles'),
        call('GET', '/v2/point/costs').catch(() => null),
        call('GET', '/v2/sender/numbers').catch(() => null),
      ]);
      const price = type => {
        const n = Number(cost?.pricings?.find(p => p.messageType === type)?.pricing);
        return Number.isFinite(n) ? n : null;
      };
      return {
        channels: (profiles?.sendProfiles || []).map(p => ({ id: p.id, channelId: p.channelId, name: p.channelName, usable: p.status === 'ACTIVE' && p.profileStatus === 'ACTIVATED' && !p.block && !p.dormant })),
        costs: { alimtalk: price('AT'), brand: price('BMT'), sms: price('SMS'), lms: price('LMS') },
        senders: (numbers?.list || []).filter(n => n.senderNumber && n.isHidden !== 'Y').map(n => ({ number: n.senderNumber, name: n.displayName || '', status: n.senderStatus || '' })),
      };
    },
  };
}
