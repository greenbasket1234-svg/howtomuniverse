import { describe, it, expect } from 'vitest';
import { parseDriveId, monthFolderName, driveFileName, multipartBody, createByteCache, createChatDrive } from '../../lib/hub/chatDrive.mjs';
import { driveProblemText } from '../../lib/hub/chatRoutes.mjs';

const DRIVE = '0AbCdEfGhIjKlMnOpUk9PVA';

function fakeGoogle() {
  const calls: Array<{ method: string; url: string; body?: unknown; headers?: Record<string, string> }> = [];
  const files = new Map<string, Buffer>();
  let folderMade = 0;
  let seq = 0;
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const fetch = async (url: string, init: { method: string; body?: unknown; headers?: Record<string, string> }) => {
    calls.push({ method: init.method, url, body: init.body, headers: init.headers });
    if (init.headers?.Authorization !== 'Bearer tok') return json(401, { error: { message: 'no token' } });
    if (url.includes(`/drives/${DRIVE}`)) return json(200, { id: DRIVE, name: '사내 채팅 첨부' });
    if (url.includes('/drives/')) return json(404, { error: { message: 'Shared drive not found' } });
    if (init.method === 'GET' && url.includes('/files?') && url.includes('&q=')) return json(200, { files: folderMade ? [{ id: 'folder1' }] : [] });
    if (init.method === 'POST' && url.startsWith('https://www.googleapis.com/drive/v3/files?')) { folderMade += 1; return json(200, { id: 'folder1' }); }
    if (init.method === 'POST' && url.includes('/upload/drive/v3/files')) {
      const id = `file${++seq}`;
      const raw = init.body as Buffer;
      const text = raw.toString('latin1');
      const start = text.indexOf('\r\n\r\n', text.indexOf('Content-Type', text.indexOf('--', 10))) + 4;
      const end = text.lastIndexOf('\r\n--');
      files.set(id, raw.subarray(start, end));
      return json(200, { id });
    }
    const m = url.match(/\/files\/([^?]+)\?.*alt=media/);
    if (m) { const b = files.get(m[1]); return b ? new Response(b, { status: 200 }) : json(404, { error: { message: 'File not found' } }); }
    if (init.method === 'PATCH') return json(200, { id: 'x' });
    return json(500, { error: { message: 'unexpected' } });
  };
  return { fetch, calls, files, get folderMade() { return folderMade; } };
}

describe('채팅 첨부 드라이브 보관', () => {
  it('드라이브 ID나 주소에서 ID만 꺼냄', () => {
    expect(parseDriveId(DRIVE)).toBe(DRIVE);
    expect(parseDriveId(`https://drive.google.com/drive/folders/${DRIVE}?usp=sharing`)).toBe(DRIVE);
    expect(parseDriveId(`https://drive.google.com/drive/u/1/folders/${DRIVE}`)).toBe(DRIVE);
    expect(parseDriveId('')).toBe('');
    expect(parseDriveId('없음 abc')).toBe('');
  });
  it('한국 시간으로 달 폴더 이름을 정함', () => {
    expect(monthFolderName(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01');
    expect(monthFolderName(new Date('2026-12-28T12:00:00Z'))).toBe('2026-12');
  });
  it('드라이브 파일 이름에서 경로 문자를 지움', () => {
    expect(driveFileName('a/b\\c.png', 'ab12')).toBe('ab12_a_b_c.png');
    expect(driveFileName('', '')).toBe('첨부');
  });
  it('multipart 본문에 메타데이터와 파일이 들어감', () => {
    const body = multipartBody({ name: 'x.png' }, Buffer.from([1, 2, 3]), 'image/png', 'BB');
    const t = body.toString('latin1');
    expect(t.startsWith('--BB\r\nContent-Type: application/json')).toBe(true);
    expect(t).toContain('{"name":"x.png"}');
    expect(t).toContain('Content-Type: image/png\r\n\r\n\u0001\u0002\u0003\r\n--BB--');
  });
  it('메모리 보관함은 한도를 넘으면 오래된 것부터 뺌', () => {
    const c = createByteCache(100);
    c.set('a', Buffer.alloc(20)); c.set('b', Buffer.alloc(20)); c.set('c', Buffer.alloc(20)); c.set('d', Buffer.alloc(20)); c.set('e', Buffer.alloc(25));
    expect(c.get('a')).toBeNull();
    expect(c.size).toBeLessThanOrEqual(100);
    c.set('big', Buffer.alloc(30)); // 한도의 1/4보다 크면 넣지 않음
    expect(c.get('big')).toBeNull();
  });
  it('설정이 없으면 꺼져 있음', async () => {
    const d = createChatDrive({ driveId: '', getToken: async () => 'tok' });
    expect(d.enabled).toBe(false);
    expect((await d.check()).ok).toBe(false);
    await expect(d.upload({ name: 'a', mime: 'image/png', buffer: Buffer.from('x') })).rejects.toThrow();
  });
  it('달 폴더를 한 번만 만들고 올린 파일을 다시 가져옴', async () => {
    const g = fakeGoogle();
    const d = createChatDrive({ driveId: DRIVE, getToken: async () => 'tok', fetch: g.fetch as unknown as typeof fetch, now: () => new Date('2026-12-28T12:00:00Z'), cacheBytes: 1 });
    expect(d.enabled).toBe(true);
    expect(await d.check()).toEqual({ ok: true, name: '사내 채팅 첨부' });
    const [a, b] = await Promise.all([
      d.upload({ name: '캡처.png', mime: 'image/png', buffer: Buffer.from([9, 8, 7]), tag: 't1' }),
      d.upload({ name: '보고서.pdf', mime: 'application/pdf', buffer: Buffer.from('pdf'), tag: 't2' }),
    ]);
    expect(g.folderMade).toBe(1);
    const upload = g.calls.find(c => c.url.includes('/upload/'))!;
    expect(upload.url).toContain('supportsAllDrives=true');
    const meta = (upload.body as Buffer).toString('utf8');
    expect(meta).toContain('"parents":["folder1"]');
    expect(meta).not.toContain('anyone'); // 공유 권한은 만들지 않음
    expect([...(await d.download(a))]).toEqual([9, 8, 7]);
    expect((await d.download(b)).toString()).toBe('pdf');
    await d.trash(a);
    expect(g.calls.at(-1)).toMatchObject({ method: 'PATCH' });
    expect(String(g.calls.at(-1)!.body)).toBe('{"trashed":true}');
    expect(g.calls.some(c => c.url.includes('/permissions'))).toBe(false);
  });
  it('최근 연 파일은 드라이브를 다시 부르지 않음', async () => {
    const g = fakeGoogle();
    const d = createChatDrive({ driveId: DRIVE, getToken: async () => 'tok', fetch: g.fetch as unknown as typeof fetch });
    const id = await d.upload({ name: 'a.png', mime: 'image/png', buffer: Buffer.from('img') });
    const before = g.calls.length;
    expect((await d.download(id)).toString()).toBe('img');
    expect(g.calls.length).toBe(before);
  });
  it('드라이브를 못 열면 이유를 돌려주고, 할 일로 바꿔 말함', async () => {
    const g = fakeGoogle();
    const d = createChatDrive({ driveId: '0AzzzzzzzzzzzzzzzzUk9PVA', getToken: async () => 'tok', fetch: g.fetch as unknown as typeof fetch });
    const r = await d.check();
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(driveProblemText(r)).toContain('콘텐츠 관리자');
    expect(driveProblemText({ status: 403, reason: 'Google Drive API has not been used in project 1 before or it is disabled' })).toContain('Drive API');
  });
});

describe('드라이브 공용 도구', () => {
  it('검색식 글자를 안전하게 바꿈', async () => {
    const { driveQueryText } = await import('../../lib/googleDrive.mjs');
    expect(driveQueryText("a'b\\c")).toBe("a\\'b\\\\c");
  });
  it('모든 호출에 공유 드라이브 옵션을 붙이고 실패하면 상태를 담음', async () => {
    const { createDriveClient } = await import('../../lib/googleDrive.mjs');
    const urls: string[] = [];
    const fetch = async (url: string) => { urls.push(url); return new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 403 }); };
    const c = createDriveClient({ getToken: async () => 't', fetch: fetch as unknown as typeof globalThis.fetch, sleep: async () => {} });
    await expect(c.list('0Aaaaaaaaaaaaaaaa', "trashed = false")).rejects.toMatchObject({ status: 403 });
    await expect(c.download('f1')).rejects.toMatchObject({ status: 403 });
    await expect(c.trash('f1')).rejects.toMatchObject({ status: 403 });
    expect(urls.every(u => u.includes('supportsAllDrives=true'))).toBe(true);
    expect(urls[0]).toContain('corpora=drive');
  });
});

describe('드라이브 읽기 다시 보내기', () => {
  it('읽기는 연결 끊김·5xx면 다시 보내고, 쓰기는 한 번만', async () => {
    const { createDriveClient } = await import('../../lib/googleDrive.mjs');
    let n = 0;
    const flaky = async (_url: string, init: { method: string }) => {
      n += 1;
      if (init.method === 'GET' && n === 1) throw new TypeError('fetch failed');
      if (init.method === 'GET' && n === 2) return new Response('{}', { status: 503 });
      if (init.method === 'GET') return new Response(Buffer.from('ok'), { status: 200 });
      return new Response(JSON.stringify({ error: { message: 'x' } }), { status: 500 });
    };
    const waits: number[] = [];
    const c = createDriveClient({ getToken: async () => 't', fetch: flaky as unknown as typeof globalThis.fetch, sleep: async (ms: number) => { waits.push(ms); } });
    expect((await c.download('f1')).toString()).toBe('ok');
    expect(n).toBe(3);
    expect(waits).toEqual([700, 2000]);
    n = 10;
    await expect(c.trash('f1')).rejects.toMatchObject({ status: 500 });
    expect(n).toBe(11);
  });
  it('읽기도 세 번 다 실패하면 오류', async () => {
    const { createDriveClient } = await import('../../lib/googleDrive.mjs');
    let n = 0;
    const down = async () => { n += 1; throw new TypeError('fetch failed'); };
    const c = createDriveClient({ getToken: async () => 't', fetch: down as unknown as typeof globalThis.fetch, sleep: async () => {} });
    await expect(c.download('f1')).rejects.toThrow('fetch failed');
    expect(n).toBe(3);
  });
});
