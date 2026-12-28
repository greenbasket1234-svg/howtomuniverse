// HOWTOM HQ > 메일: 회사 Gmail(@howtom.co.kr)을 읽기 전용으로 그때그때 불러와 보여줍니다.
//
//  - 메일 내용·첨부는 서버(DB·디스크)에 저장하지 않습니다. 화면을 열 때마다 Gmail에서 읽어 바로 넘깁니다.
//  - 권한 범위는 gmail.readonly 하나입니다. 보내기·삭제·읽음 표시를 할 수 없어서, 열어 봐도 Gmail의 안 읽음 표시는 그대로입니다.
//  - 직원은 Google 로그인으로 확인된 본인 메일함만, 대표(owner)는 회사 도메인의 모든 메일함을 봅니다.
//    대표가 다른 사람의 메일함을 볼 때마다 기록을 남기고, 기록하지 못하면 보여주지 않습니다. 기록에는 제목·내용을 넣지 않습니다.
//  - 서비스 계정에 Google 관리 콘솔의 "도메인 전체 위임"을 주어야 동작합니다.
//
// 공식 문서: developers.google.com/workspace/gmail/api, developers.google.com/identity/protocols/oauth2/service-account

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const MAIL_PAGE_SIZE = 20;
/** 화면에서 고를 수 있는 보관함 → Gmail 라벨 */
export const MAIL_FOLDERS = { inbox: 'INBOX', sent: 'SENT', all: '' };

/**
 * 이 사람이 볼 메일함 주소를 정합니다. ownMailbox는 Google 로그인으로 확인된 주소만 넘깁니다(유니버스에 적힌 이메일은 본인 확인이 안 된 값).
 * @returns {{ mailbox: string, other: boolean } | { error: 'not_linked' | 'forbidden' | 'bad_address' }}
 */
export function resolveMailbox({ isOwner, ownMailbox, requested, domains }) {
  const own = String(ownMailbox || '').trim().toLowerCase();
  const want = String(requested || '').trim().toLowerCase();
  if (!want || want === own) return own ? { mailbox: own, other: false } : { error: 'not_linked' };
  if (!isOwner) return { error: 'forbidden' };
  const m = /^[a-z0-9._%+-]{1,64}@([a-z0-9.-]+)$/.exec(want);
  if (!m || !domains.includes(m[1])) return { error: 'bad_address' };
  return { mailbox: want, other: true };
}

export function mailListQuery({ folder, q, pageToken }) {
  const params = new URLSearchParams({ maxResults: String(MAIL_PAGE_SIZE) });
  const label = MAIL_FOLDERS[folder] ?? MAIL_FOLDERS.inbox;
  if (label) params.set('labelIds', label);
  const query = String(q || '').trim().slice(0, 200);
  if (query) params.set('q', query);
  if (pageToken && /^[\w-]{1,200}$/.test(pageToken)) params.set('pageToken', pageToken);
  return params;
}

export const isMessageId = v => /^[0-9a-f]{8,32}$/i.test(String(v || ''));
export const isAttachmentId = v => /^[\w-]{1,2000}$/.test(String(v || ''));

const header = (part, name) => (part?.headers || []).find(h => String(h.name).toLowerCase() === name)?.value || '';

export function mailSummary(message) {
  const p = message?.payload;
  return {
    id: String(message?.id || ''),
    from: header(p, 'from'), to: header(p, 'to'), subject: header(p, 'subject'),
    date: message?.internalDate ? new Date(Number(message.internalDate)).toISOString() : null,
    snippet: decodeEntities(String(message?.snippet || '')),
    unread: Boolean(message?.labelIds?.includes('UNREAD')),
  };
}

function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (_, k) => named[k]);
}

/** 본문 바이트 → 글자. UTF-8이 아니면 메일에 적힌 문자셋(EUC-KR 등)으로 읽습니다. */
export function decodeMailText(data, contentType = '') {
  const bytes = Buffer.from(String(data || ''), 'base64url');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* 아래에서 다른 문자셋으로 */ }
  const charset = /charset="?([\w.:-]+)/i.exec(contentType)?.[1] || 'euc-kr';
  try { return new TextDecoder(charset).decode(bytes); } catch { return bytes.toString('utf8'); }
}

/** 메일 한 통을 화면용으로 바꿉니다. html은 정리하지 않은 원문이라, 화면에서 반드시 걸러서 격리된 틀 안에만 보여줘야 합니다. */
export function mailDetail(message) {
  let text = null; let html = null;
  const attachments = [];
  const walk = (part, depth) => {
    if (!part || depth > 20) return;
    const type = String(part.mimeType || '').toLowerCase();
    if (part.filename || (part.body?.attachmentId && !type.startsWith('multipart/'))) {
      if (part.body?.attachmentId) attachments.push({ id: part.body.attachmentId, name: part.filename || '이름 없는 파일', size: Number(part.body.size) || 0 });
      return; // 첨부로 붙은 글 파일·전달된 메일을 본문으로 착각하지 않게 합니다.
    }
    if (type === 'text/plain' && part.body?.data) text = (text ? `${text}\n` : '') + decodeMailText(part.body.data, header(part, 'content-type'));
    else if (type === 'text/html' && part.body?.data) html = (html || '') + decodeMailText(part.body.data, header(part, 'content-type'));
    for (const child of part.parts || []) walk(child, depth + 1);
  };
  walk(message?.payload, 0);
  return { ...mailSummary(message), cc: header(message?.payload, 'cc'), text, html, attachments };
}

/** Google 오류 → 사용자가 할 일. setup: 대표가 Google 쪽 설정을 해야 하는 오류 */
export function mailErrorInfo(status, data) {
  const code = typeof data?.error === 'string' ? data.error : '';
  const text = `${code} ${data?.error_description || ''} ${data?.error?.message || ''}`;
  if (code === 'unauthorized_client' || code === 'access_denied') return { status: 409, code: 'MAIL_NOT_AUTHORIZED', error: 'Google 관리 콘솔에서 메일 읽기를 아직 허용하지 않았어요. 방금 허용했다면 적용까지 시간이 걸릴 수 있어요.' };
  if (code === 'invalid_grant') return { status: 404, code: 'MAILBOX_NOT_FOUND', error: '이 주소의 메일함을 열 수 없어요. 주소가 맞는지, 정지되었거나 그룹 메일은 아닌지 확인해 주세요.' };
  if (/has not been used in project|is disabled|accessNotConfigured/i.test(text)) return { status: 409, code: 'GMAIL_API_OFF', error: 'Google Cloud에서 Gmail API가 아직 켜져 있지 않아요.' };
  if (/Mail service not enabled/i.test(text)) return { status: 404, code: 'MAILBOX_NOT_FOUND', error: '이 계정은 Gmail을 쓰지 않아요.' };
  if (status === 404) return { status: 404, code: 'MAIL_GONE', error: '메일을 찾을 수 없어요. 삭제됐을 수 있어요.' };
  if (status === 429) return { status: 429, code: 'MAIL_BUSY', error: 'Gmail 요청이 많아요. 잠시 후 다시 시도해 주세요.' };
  return { status: 502, code: 'MAIL_FAILED', error: 'Gmail에서 메일을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' };
}
