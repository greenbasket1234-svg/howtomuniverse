/**
 * 사내 채팅 첨부를 구글 공유 드라이브('사내 채팅 첨부')에 보관합니다.
 * - 유니버스 서비스 계정(GOOGLE_SERVICE_ACCOUNT_JSON)이 그 공유 드라이브의 콘텐츠 관리자여야 합니다.
 * - 파일은 링크로 공유하지 않습니다. 직원이 열 때는 유니버스가 방 권한을 확인한 뒤 드라이브에서 가져다 줍니다.
 * - 드라이브 안에서는 달마다 폴더(예: 2026-12)로 나눕니다.
 * - 설정이 없거나 드라이브가 잠깐 안 되면 채팅은 예전처럼 DB에 저장합니다(chatRoutes 쪽에서 처리).
 */

export const CHAT_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

/** 공유 드라이브 ID 또는 주소(https://drive.google.com/drive/folders/ID)에서 ID만 꺼냅니다. 이상하면 ''. */
export function parseDriveId(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const m = s.match(/\/folders\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  const id = m ? m[1] : s;
  return /^[A-Za-z0-9_-]{10,100}$/.test(id) ? id : '';
}

/** 한국 시간 기준 달 폴더 이름(YYYY-MM) */
export function monthFolderName(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 드라이브에 보일 파일 이름. 원래 이름 앞에 짧은 표시를 붙여 같은 이름이 섞이지 않게 합니다. */
export function driveFileName(name, tag = '') {
  const safe = String(name || '첨부').replace(/[\u0000-\u001f\\/]/g, '_').slice(0, 180) || '첨부';
  return tag ? `${tag}_${safe}` : safe;
}

/** multipart/related 업로드 본문 */
export function multipartBody(metadata, buffer, mime, boundary) {
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`, 'utf8');
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return Buffer.concat([head, Buffer.from(buffer), tail]);
}

/** 작은 메모리 보관함(최근에 연 파일). 같은 사진을 여러 사람이 볼 때 드라이브를 매번 부르지 않게 합니다. */
export function createByteCache(maxBytes = 24 * 1024 * 1024) {
  const map = new Map();
  let total = 0;
  return {
    get(key) {
      const v = map.get(key);
      if (!v) return null;
      map.delete(key); map.set(key, v);
      return v;
    },
    set(key, buf) {
      if (!buf || buf.length > maxBytes / 4) return;
      if (map.has(key)) { total -= map.get(key).length; map.delete(key); }
      map.set(key, buf); total += buf.length;
      for (const [k, b] of map) { if (total <= maxBytes) break; map.delete(k); total -= b.length; }
    },
    delete(key) { const v = map.get(key); if (v) { total -= v.length; map.delete(key); } },
    get size() { return total; },
  };
}

/**
 * deps: { driveId, getToken: () => Promise<string>, fetch?, now?, log?, cacheBytes? }
 * 설정이 없으면 enabled=false 인 객체를 돌려줍니다.
 */
export function createChatDrive({ driveId, getToken, fetch: fetchImpl = globalThis.fetch, now = () => new Date(), log = console, cacheBytes } = {}) {
  const id = parseDriveId(driveId);
  const enabled = Boolean(id && typeof getToken === 'function');
  const folders = new Map(); // 'YYYY-MM' → Promise<folderId>
  const cache = createByteCache(cacheBytes);

  async function call(method, url, { body, headers = {}, timeout = 30_000 } = {}) {
    const token = await getToken();
    const res = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const err = new Error(`드라이브 ${res.status} ${data?.error?.message || ''}`.trim());
      err.status = res.status;
      throw err;
    }
    return res;
  }

  async function findOrCreateFolder(name) {
    const q = `name = '${name}' and mimeType = '${FOLDER_MIME}' and '${id}' in parents and trashed = false`;
    const listUrl = `${API}/files?q=${encodeURIComponent(q)}&driveId=${id}&corpora=drive&includeItemsFromAllDrives=true&supportsAllDrives=true&fields=files(id)&pageSize=1`;
    const found = await (await call('GET', listUrl)).json();
    if (found?.files?.[0]?.id) return found.files[0].id;
    const made = await (await call('POST', `${API}/files?supportsAllDrives=true&fields=id`, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [id] }),
    })).json();
    if (!made?.id) throw new Error('드라이브 폴더를 만들지 못했어요.');
    return made.id;
  }

  function monthFolder() {
    const name = monthFolderName(now());
    if (!folders.has(name)) {
      const p = findOrCreateFolder(name).catch(err => { folders.delete(name); throw err; });
      folders.set(name, p);
    }
    return folders.get(name);
  }

  return {
    enabled,
    driveId: id,
    /** 공유 드라이브에 접근되는지(서버 시작 때 한 번 확인). 성공하면 드라이브 이름. */
    async check() {
      if (!enabled) return { ok: false, reason: 'not_configured' };
      try {
        const d = await (await call('GET', `${API}/drives/${id}?fields=id,name`)).json();
        return { ok: true, name: d?.name || '' };
      } catch (err) {
        return { ok: false, reason: err.message, status: err.status };
      }
    },
    /** 올리고 드라이브 파일 ID를 돌려줍니다. */
    async upload({ name, mime, buffer, tag = '' }) {
      if (!enabled) throw new Error('드라이브가 설정되지 않았어요.');
      const parent = await monthFolder();
      const boundary = `hchat${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      const body = multipartBody({ name: driveFileName(name, tag), mimeType: mime || 'application/octet-stream', parents: [parent] }, buffer, mime, boundary);
      const res = await call('POST', UPLOAD, { headers: { 'Content-Type': `multipart/related; boundary=${boundary}`, 'Content-Length': String(body.length) }, body, timeout: 60_000 });
      const data = await res.json();
      if (!data?.id) throw new Error('드라이브가 파일 ID를 돌려주지 않았어요.');
      cache.set(data.id, Buffer.from(buffer));
      return data.id;
    },
    /** 파일 내용을 가져옵니다. */
    async download(fileId) {
      const hit = cache.get(fileId);
      if (hit) return hit;
      const res = await call('GET', `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, { timeout: 60_000 });
      const buf = Buffer.from(await res.arrayBuffer());
      cache.set(fileId, buf);
      return buf;
    },
    /** 휴지통으로(보내지 않은 첨부 정리용). 드라이브 휴지통은 30일 뒤 비워집니다. */
    async trash(fileId) {
      cache.delete(fileId);
      await call('PATCH', `${API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id`, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
    },
    _cache: cache,
  };
}
