// 회사 주소(예: report@howtom.co.kr)로 메일 보내기: 담당자가 확인하고 누른 보고서 메일, 초대 메일
//
//  - Gmail로 보냅니다. 보낸 메일과 첨부는 보내는 Google 계정의 보낸편지함에 남고, 우리 서버에는 저장하지 않습니다.
//  - Gmail은 등록되지 않은 보내는 주소를 조용히 원래 계정 주소로 바꿔 보냅니다. 그래서 켤 때 등록된 주소인지 먼저 확인합니다.
//  - 보내기를 자동으로 다시 시도하지 않습니다(같은 메일이 광고주에게 두 번 가는 일을 막기 위해).
//
// 공식 문서: developers.google.com/workspace/gmail/api/guides/uploads, .../reference/rest/v1/users.settings.sendAs
import crypto from 'node:crypto';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_SEND_URL = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media';
export const MAX_RECIPIENTS = 10;
/** 첨부는 메일에서 약 1.37배로 커집니다. Gmail의 25MB 제한 안에 들어가는 크기입니다. */
export const MAX_ATTACHMENT_BYTES = 17_000_000;
/** 위 첨부가 글자(base64)로 바뀌어 들어올 때의 요청 크기 */
export const REPORT_MAIL_BODY_LIMIT = 24_000_000;

export const COMPANY_MAIL_TABLE_SQL = `CREATE TABLE IF NOT EXISTS company_mail_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  account_email TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

const EMAIL = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
export const isMailAddress = v => String(v || '').length <= 200 && EMAIL.test(String(v || ''));
// eslint-disable-next-line no-control-regex
const oneLine = v => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** 발신 설정 입력값: 두 주소 모두 회사 도메인이어야 합니다. */
export function normalizeSenderInput(body, domains) {
  const accountEmail = oneLine(body?.accountEmail).toLowerCase();
  const fromEmail = oneLine(body?.fromEmail).toLowerCase() || accountEmail;
  const fromName = oneLine(body?.fromName).slice(0, 60) || 'HOWTOM';
  for (const address of [accountEmail, fromEmail]) {
    if (!isMailAddress(address) || !domains.includes(address.split('@')[1])) return { error: `회사 메일 주소(@${domains[0]})를 입력해 주세요.` };
  }
  return { value: { accountEmail, fromEmail, fromName } };
}

/** Gmail의 "다른 주소에서 메일 보내기" 목록에 이 주소가 있고 쓸 수 있는지 */
export function canSendAs(sendAsList, fromEmail) {
  const found = (sendAsList || []).find(s => String(s.sendAsEmail || '').toLowerCase() === fromEmail);
  return Boolean(found) && found.verificationStatus !== 'pending';
}

/** 보고서 메일 입력값 확인. 파일은 PDF만 받습니다. */
export function normalizeReportMail(body) {
  const to = [...new Map((Array.isArray(body?.to) ? body.to : []).map(v => oneLine(v)).filter(Boolean).map(v => [v.toLowerCase(), v])).values()];
  if (!to.length) return { error: '받는 사람을 한 명 이상 골라 주세요.' };
  if (to.length > MAX_RECIPIENTS) return { error: `받는 사람은 한 번에 ${MAX_RECIPIENTS}명까지 넣을 수 있어요.` };
  const wrong = to.find(v => !isMailAddress(v));
  if (wrong) return { error: `받는 사람 주소를 확인해 주세요: ${wrong.slice(0, 80)}` };
  const subject = oneLine(body?.subject).slice(0, 200);
  if (!subject) return { error: '제목을 입력해 주세요.' };
  const text = String(body?.text || '').trim().slice(0, 5000);
  if (!text) return { error: '내용을 입력해 주세요.' };
  const { value: attachment, error } = normalizeReportPdf(body);
  if (error) return { error };
  return { value: { to, subject, text, attachment } };
}

/** 화면에서 만든 보고서 PDF(파일 이름, base64) 확인. 메일과 드라이브 보관이 함께 씁니다. */
export function normalizeReportPdf(body) {
  const filename = oneLine(body?.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  if (!/\.pdf$/i.test(filename)) return { error: 'PDF 파일만 쓸 수 있어요.' };
  const content = Buffer.from(String(body?.pdf || ''), 'base64');
  if (content.subarray(0, 5).toString('latin1') !== '%PDF-') return { error: 'PDF 파일이 올바르지 않아요. 보고서를 다시 만들어 주세요.' };
  if (content.length > MAX_ATTACHMENT_BYTES) return { error: '보고서 파일이 너무 커서 메일이나 드라이브로 보낼 수 없어요. PDF로 저장해 직접 옮겨 주세요.' };
  return { value: { filename, content } };
}

/** 한글이 든 머리글(제목·이름)을 메일 규격(RFC 2047)으로. 한 조각이 75자를 넘지 않게 글자 단위로 끊습니다. */
export function encodeHeader(value) {
  const text = oneLine(value);
  if (/^[\x20-\x7e]*$/.test(text) && text.length <= 60 && !text.includes('=?')) return text;
  const chunks = [''];
  for (const ch of text) {
    if (Buffer.byteLength(chunks.at(-1) + ch) > 42) chunks.push('');
    chunks[chunks.length - 1] += ch;
  }
  return chunks.map(c => `=?UTF-8?B?${Buffer.from(c).toString('base64')}?=`).join('\r\n ');
}
const displayName = value => {
  const text = oneLine(value);
  return /^[\x20-\x7e]*$/.test(text) ? `"${text.replace(/["\\]/g, '\\$&')}"` : encodeHeader(text);
};
const wrap64 = buffer => buffer.toString('base64').replace(/.{76}/g, '$&\r\n').trimEnd();
const textPart = (type, value) => `Content-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap64(Buffer.from(value))}\r\n`;

/** 메일 한 통의 원문(MIME)을 만듭니다. */
export function buildMime({ fromName, fromEmail, to, replyTo, subject, text, html, attachment, headers: extraHeaders = [] }) {
  const mixed = `mix_${crypto.randomBytes(12).toString('hex')}`;
  const alt = `alt_${crypto.randomBytes(12).toString('hex')}`;
  const headers = [
    `From: ${displayName(fromName)} <${oneLine(fromEmail)}>`,
    `To: ${to.map(oneLine).join(',\r\n ')}`,
    ...(replyTo ? [`Reply-To: ${oneLine(replyTo)}`] : []),
    `Subject: ${encodeHeader(subject)}`,
    // 알림 메일의 수신 거부 머리글(List-Unsubscribe) 같은 추가 머리글. 이름은 영문·하이픈만 받아요.
    ...extraHeaders.filter(([name]) => /^[A-Za-z][A-Za-z-]{0,60}$/.test(String(name || ''))).map(([name, value]) => `${name}: ${oneLine(value)}`),
    'MIME-Version: 1.0',
  ].join('\r\n');
  const body = html
    ? `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n--${alt}\r\n${textPart('text/plain', text)}--${alt}\r\n${textPart('text/html', html)}--${alt}--\r\n`
    : textPart('text/plain', text);
  if (!attachment) return Buffer.from(`${headers}\r\n${body}`);
  const name = encodeURIComponent(attachment.filename).replace(/['()*!]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return Buffer.from(`${headers}\r\nContent-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n--${mixed}\r\n${body}--${mixed}\r\n`
    + `Content-Type: application/pdf;\r\n name="${encodeHeader(attachment.filename)}"\r\nContent-Disposition: attachment;\r\n filename*=UTF-8''${name}\r\nContent-Transfer-Encoding: base64\r\n\r\n`
    + `${wrap64(attachment.content)}\r\n--${mixed}--\r\n`);
}

/** Google 오류 → 화면에 보일 문장 */
export function sendErrorText(status, data) {
  const code = typeof data?.error === 'string' ? data.error : data?.error?.status || '';
  const message = String(data?.error?.message || '');
  if (code === 'unauthorized_client' || code === 'access_denied') return 'Google 관리 콘솔의 도메인 전체 위임에 메일 보내기 범위가 아직 없어요.';
  if (code === 'invalid_grant') return '보내는 Google 계정을 찾을 수 없어요. 주소를 확인해 주세요.';
  if (/has not been used|disabled/i.test(message)) return 'Google Cloud에서 Gmail API를 아직 켜지 않았어요.';
  if (status === 429 || /limit|quota/i.test(message)) return 'Gmail의 발송 한도에 걸렸어요. 나중에 다시 보내 주세요.';
  return 'Gmail이 메일을 받아 주지 않았어요. 잠시 후 다시 시도해 주세요.';
}
