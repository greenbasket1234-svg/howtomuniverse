/**
 * 구글 드라이브 공용 도구(유니버스 서비스 계정, 공유 드라이브용).
 * 사내 채팅 첨부(lib/hub/chatDrive.mjs)와 광고 보고 시트 고르기 등 드라이브를 쓰는 곳이 함께 씁니다.
 * 토큰은 server.mjs의 googleServiceToken(DRIVE_SCOPE)로 받습니다(도메인 위임 없이, 서비스 계정이 멤버인 공유 드라이브만 열림).
 */

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

/** 공유 드라이브·폴더 ID 또는 주소(https://drive.google.com/drive/folders/ID)에서 ID만 꺼냅니다. 이상하면 ''. */
export function parseDriveId(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const m = s.match(/\/folders\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  const id = m ? m[1] : s;
  return /^[A-Za-z0-9_-]{10,100}$/.test(id) ? id : '';
}

/** 드라이브 검색식 안에 넣을 글자(작은따옴표·역슬래시 처리) */
export function driveQueryText(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** multipart/related 업로드 본문 */
export function multipartBody(metadata, buffer, mime, boundary) {
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`, 'utf8');
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, Buffer.from(buffer), tail]);
}

/**
 * 드라이브 API 호출 도구. 모든 호출에 supportsAllDrives를 붙입니다. 실패하면 error.status를 가진 오류를 던집니다.
 * deps: { getToken: () => Promise<string>, fetch? }
 */
export function createDriveClient({ getToken, fetch: fetchImpl = globalThis.fetch } = {}) {
  async function call(method, url, { body, headers = {}, timeout = 30_000 } = {}) {
    const token = await getToken();
    const res = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const err = new Error(`드라이브 ${res.status} ${data?.error?.message || ''}`.trim());
      err.status = res.status;
      err.google = data?.error || null;
      throw err;
    }
    return res;
  }
  const withAll = (path, query = '') => `${DRIVE_API}${path}${path.includes('?') ? '&' : '?'}supportsAllDrives=true${query ? `&${query}` : ''}`;
  return {
    call,
    /** 공유 드라이브 정보(이름 등) */
    async getDrive(driveId, fields = 'id,name') {
      return (await call('GET', `${DRIVE_API}/drives/${encodeURIComponent(driveId)}?fields=${encodeURIComponent(fields)}`)).json();
    },
    /** 한 공유 드라이브 안에서 찾기. q는 드라이브 검색식. */
    async list(driveId, q, { fields = 'nextPageToken,files(id,name,mimeType)', pageSize = 100, pageToken = '', orderBy = '' } = {}) {
      const params = new URLSearchParams({ q, driveId, corpora: 'drive', includeItemsFromAllDrives: 'true', fields, pageSize: String(pageSize) });
      if (pageToken) params.set('pageToken', pageToken);
      if (orderBy) params.set('orderBy', orderBy);
      return (await call('GET', withAll('/files', params.toString()))).json();
    },
    /** 폴더 만들기 */
    async createFolder(name, parentId) {
      const made = await (await call('POST', withAll('/files', 'fields=id'), { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }) })).json();
      if (!made?.id) throw new Error('드라이브 폴더를 만들지 못했어요.');
      return made.id;
    },
    /** 파일 올리기(10MB 안팎의 작은 파일용 multipart). 드라이브 파일 ID를 돌려줍니다. */
    async upload({ name, mime, buffer, parentId }) {
      const boundary = `hdrv${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      const body = multipartBody({ name, mimeType: mime || 'application/octet-stream', parents: [parentId] }, buffer, mime, boundary);
      const res = await call('POST', `${DRIVE_UPLOAD_API}?uploadType=multipart&supportsAllDrives=true&fields=id`, { headers: { 'Content-Type': `multipart/related; boundary=${boundary}`, 'Content-Length': String(body.length) }, body, timeout: 60_000 });
      const data = await res.json();
      if (!data?.id) throw new Error('드라이브가 파일 ID를 돌려주지 않았어요.');
      return data.id;
    },
    /** 파일 내용 */
    async download(fileId) {
      const res = await call('GET', withAll(`/files/${encodeURIComponent(fileId)}`, 'alt=media'), { timeout: 60_000 });
      return Buffer.from(await res.arrayBuffer());
    },
    /** 휴지통으로(30일 뒤 비워짐) */
    async trash(fileId) {
      await call('PATCH', withAll(`/files/${encodeURIComponent(fileId)}`, 'fields=id'), { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    },
  };
}
