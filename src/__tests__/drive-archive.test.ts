import { describe, expect, it } from 'vitest';
import { archiveDriveConflict, reportPlace, saveToDrive, settlementPlace } from '../../lib/driveArchive.mjs';
import { createDriveClient } from '../../lib/googleDrive.mjs';

function fakeDrive(found: { folder?: string; file?: string } = {}) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetchImpl = async (url: string, o: { method: string; body?: unknown }) => {
    calls.push({ method: o.method, url: decodeURIComponent(url).replace(/\+/g, ' '), body: o.body });
    if (url.includes('uploadType=resumable')) return new Response('{}', { headers: { location: 'https://up.example/s1' } });
    if (url.startsWith('https://up.example')) return Response.json({ id: 'done' });
    if (o.method === 'POST') return Response.json({ id: 'newfolder' });
    const id = decodeURIComponent(url).includes('hqArchive') ? found.file : found.folder;
    return Response.json({ files: id ? [{ id }] : [] });
  };
  return { calls, client: createDriveClient({ getToken: async () => 't', fetch: fetchImpl as unknown as typeof fetch }) };
}
const file = { driveId: 'drive1', folder: "김's 상사", name: 'a.pdf', mime: 'application/pdf', buffer: Buffer.from('%PDF-') };

describe('드라이브 자동 보관', () => {
  it('정산은 한국 시간 마감 시각이 붙은 이름으로 쌓인다', () => {
    expect(settlementPlace('2026-12', new Date('2026-12-31T16:05:09Z'))).toEqual({ folder: '2026년', name: '정산_2026-12_마감 2027-01-01 010509.xlsx' });
  });
  it('보고서는 광고주 폴더에 들어가고 경로 글자는 뺀다', () => {
    expect(reportPlace('가/나', 'x/y.pdf')).toEqual({ folder: '가 나', name: 'x y.pdf' });
  });
  it('정산 드라이브는 다른 용도와 같이 쓸 수 없다', () => {
    expect(archiveDriveConflict({ settlementId: 'a', reportId: 'a' })).toBeTruthy();
    expect(archiveDriveConflict({ settlementId: 'a', reportId: 'b', otherDriveIds: ['a'] })).toBeTruthy();
    expect(archiveDriveConflict({ settlementId: 'a', reportId: 'b', otherDriveIds: ['b'] })).toBe('');
    expect(archiveDriveConflict({ settlementId: '', reportId: '' })).toBe('');
  });
  it('폴더가 없으면 만들고 새 파일로 올린다', async () => {
    const { calls, client } = fakeDrive();
    expect(await saveToDrive(client, file)).toBe('done');
    expect(calls.map(c => c.method)).toEqual(['GET', 'POST', 'POST', 'PUT']);
    expect(calls[0].url).toContain("name = '김\\'s 상사'");
    expect(JSON.parse(String(calls[2].body))).toEqual({ name: 'a.pdf', parents: ['newfolder'], appProperties: { hqArchive: '1' } });
  });
  it('replace면 우리가 올린 같은 이름의 파일만 내용을 바꾼다', async () => {
    const { calls, client } = fakeDrive({ folder: 'f1', file: 'old1' });
    await saveToDrive(client, { ...file, replace: true });
    expect(calls.map(c => c.method)).toEqual(['GET', 'GET', 'PATCH', 'PUT']);
    expect(calls[1].url).toContain("appProperties has { key='hqArchive' and value='1' }");
    expect(calls[2].url).toContain('/files/old1?');
  });
});
