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
export function createDriveClient({ getToken, fetch: fetchImpl = globalThis.fetch, retryDelays = [700, 2000], sleep = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  /** 읽기(GET)는 연결 끊김·429·5xx면 잠깐 뒤 다시 보냅니다(같은 요청을 다시 보내도 결과가 같음). 쓰기는 한 번만. */
  async function call(method, url, { body, headers = {}, timeout = 30_000 } = {}) {
    const tries = method === 'GET' ? retryDelays.length + 1 : 1;
    for (let i = 0; ; i++) {
      let res;
      try {
        const token = await getToken();
        res = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(timeout) });
      } catch (err) {
        if (i + 1 < tries) { await sleep(retryDelays[i]); continue; }
        throw err;
      }
      if (res.ok) return res;
      if (i + 1 < tries && (res.status === 429 || res.status >= 500)) { await res.body?.cancel?.().catch(() => {}); await sleep(retryDelays[i]); continue; }
      const data = await res.json().catch(() => ({}));
      const err = new Error(`드라이브 ${res.status} ${data?.error?.message || ''}`.trim());
      err.status = res.status;
      err.google = data?.error || null;
      throw err;
    }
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

// ── 광고 보고 시트 공유 드라이브(보고서 센터·설정)용 ─────────────────────────────────────
// 공식 문서: developers.google.com/workspace/drive/api/guides/enable-shareddrives
export const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
export const DRIVE_SHEET_PAGE_SIZE = 50;

/** 공유 드라이브·파일 ID 모양(영문·숫자·-·_) */
export const isDriveId = v => /^[A-Za-z0-9_-]{10,100}$/.test(String(v || ''));

/** supportsAllDrives=true를 붙인 쿼리(빈 값은 뺌). server.mjs driveApi()가 씁니다. */
export function driveParams(extra = {}) {
  const p = new URLSearchParams({ supportsAllDrives: 'true' });
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  return p;
}

/** 공유 드라이브 하나 안의 구글 시트 목록(최근 수정 순). 이름에 q가 들어간 것만. */
export function driveSheetListParams({ driveId, q = '', pageToken = '' }) {
  const terms = [`mimeType='${SHEET_MIME}'`, 'trashed=false'];
  const name = String(q || '').trim().slice(0, 100);
  if (name) terms.push(`name contains '${driveQueryText(name)}'`);
  return driveParams({
    corpora: 'drive', driveId, includeItemsFromAllDrives: 'true',
    q: terms.join(' and '), orderBy: 'modifiedTime desc', pageSize: DRIVE_SHEET_PAGE_SIZE,
    fields: 'nextPageToken,files(id,name,modifiedTime,parents)',
    pageToken: /^[\w.~-]{1,500}$/.test(String(pageToken || '')) ? pageToken : '',
  });
}

export const sheetUrlOf = id => `https://docs.google.com/spreadsheets/d/${id}/edit`;

/** Drive 파일 → 화면용 */
export function driveSheetView(f) {
  return { id: String(f?.id || ''), name: String(f?.name || ''), modifiedTime: f?.modifiedTime || null, url: sheetUrlOf(String(f?.id || '')) };
}

/** 새 보고 시트 이름. 들어갈 수 없는 글자는 빼고, 비면 기본 이름을 씁니다. */
export function newReportSheetName(advertiserName, custom = '') {
  const clean = s => String(s || '').replace(/[\u0000-\u001f/\\]/g, ' ').replace(/\s+/g, ' ').trim();
  const c = clean(custom).slice(0, 120);
  if (c) return c;
  const a = clean(advertiserName).slice(0, 80);
  return a ? `${a} 데일리 보고` : '데일리 보고';
}

/** Google 오류 → 할 일. data는 { error: { message, errors: [{ reason }] } } 모양, clientEmail은 서비스 계정 이메일 */
export function driveErrorMessage(status, data, clientEmail = '') {
  const text = `${data?.error?.message || ''} ${(data?.error?.errors || []).map(e => e?.reason || '').join(' ')}`;
  const who = clientEmail || '서비스 계정';
  if (/has not been used in project|is disabled|accessNotConfigured/i.test(text)) return 'Google Cloud에서 Google Drive API가 아직 켜져 있지 않아요. 서비스 계정이 있는 프로젝트에서 켜 주세요.';
  if (/teamDriveMembershipRequired|sharedDriveMembershipRequired/i.test(text)) return `${who}이 이 공유 드라이브의 멤버가 아니에요. 공유 드라이브 멤버로 추가해 주세요.`;
  if (/insufficientFilePermissions|cannotCopyFile|cannotAddParent|insufficientPermissions/i.test(text)) return `${who}의 권한이 부족해요. 공유 드라이브에서 콘텐츠 관리자 이상으로 바꿔 주세요.`;
  if (/storageQuotaExceeded/i.test(text)) return '서비스 계정은 자기 드라이브에 파일을 만들 수 없어요. 공유 드라이브 안에 만들어야 해요.';
  if (status === 404) return `공유 드라이브나 파일을 찾을 수 없어요. ${who}이 그 공유 드라이브 멤버인지, 주소가 맞는지 확인해 주세요.`;
  if (status === 403) return `Google Drive에서 막혔어요. ${who}이 공유 드라이브 멤버(콘텐츠 관리자)인지 확인해 주세요.`;
  if (status === 429) return 'Google Drive 요청이 잠시 많아요. 조금 뒤 다시 해 주세요.';
  return `Google Drive 오류(${status || '연결 실패'}): ${String(data?.error?.message || '').slice(0, 200)}`;
}

/** 보고 시트를 두는 회사 공유 드라이브 설정(회사에 하나). 양식 시트는 새 광고주 보고 시트를 만들 때 복사합니다. */
export const REPORT_DRIVE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS report_drive_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  drive_id TEXT NOT NULL,
  drive_name TEXT NOT NULL DEFAULT '',
  template_id TEXT,
  template_name TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;
