// 정산 마감 엑셀과 광고주 보고서 PDF를 회사 공유 드라이브에 자동으로 보관합니다.
//
//  - 파일은 메모리에서 바로 드라이브로 넘기고 서버(DB·디스크)에는 저장하지 않습니다.
//  - 정산 드라이브와 보고서 드라이브는 반드시 서로 다른 드라이브입니다. 공유 드라이브는 멤버면 안의 파일을 다 볼 수 있어서,
//    한곳에 두면 보고서를 보는 직원이 정산 금액까지 보게 됩니다.
//  - 정산은 마감할 때마다 새 파일로 쌓습니다(다시 마감해도 앞의 파일은 그대로). 보고서는 같은 이름이면 우리가 올린 파일만 새 내용으로 바꿉니다.
//  - 보관에 실패해도 마감·PDF 저장·메일 보내기는 그대로 끝나고, 실패한 이유만 설정 화면에 남깁니다.
import { DRIVE_UPLOAD_API, FOLDER_MIME, driveQueryText } from './googleDrive.mjs';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const DRIVE_ARCHIVE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS drive_archive_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  settlement_drive_id TEXT,
  settlement_drive_name TEXT,
  report_drive_id TEXT,
  report_drive_name TEXT,
  last_saved_name TEXT,
  last_saved_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

// eslint-disable-next-line no-control-regex
const cleanName = (value, max) => String(value || '').replace(/[\u0000-\u001f\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** 정산 파일 자리: '2026년' 폴더, 마감한 때(한국 시간)를 이름에 붙여 앞의 파일과 겹치지 않게 합니다. */
export function settlementPlace(month, closedAt = new Date()) {
  const kst = new Date(closedAt.getTime() + 9 * 3600_000).toISOString();
  return { folder: `${month.slice(0, 4)}년`, name: `정산_${month}_마감 ${kst.slice(0, 10)} ${kst.slice(11, 19).replace(/:/g, '')}.xlsx` };
}

/** 보고서 파일 자리: 광고주 이름 폴더 */
export function reportPlace(advertiserName, filename) {
  return { folder: cleanName(advertiserName, 100) || '광고주', name: cleanName(filename, 150) };
}

/** 정산 드라이브를 다른 용도의 드라이브와 같이 쓰지 못하게 막습니다. otherDriveIds: 보고 시트·사내 채팅 첨부 드라이브 */
export function archiveDriveConflict({ settlementId, reportId, otherDriveIds = [] }) {
  if (settlementId && settlementId === reportId) return '정산과 보고서는 서로 다른 공유 드라이브로 골라 주세요. 같은 곳에 두면 보고서를 보는 직원이 정산 금액도 보게 돼요.';
  if (settlementId && otherDriveIds.includes(settlementId)) return '정산 드라이브는 보고 시트나 사내 채팅 첨부에 쓰는 드라이브와 따로 만들어 주세요. 그 드라이브의 멤버가 정산 금액을 보게 돼요.';
  return '';
}

/**
 * 파일 하나를 올립니다. 폴더가 없으면 만듭니다.
 * replace: 같은 폴더에 우리가 올린 같은 이름의 파일이 있으면 내용을 바꿉니다(사람이 올린 파일은 건드리지 않습니다).
 */
export async function saveToDrive(client, { driveId, folder, name, mime, buffer, replace = false }) {
  const inFolder = parent => `'${parent}' in parents and trashed = false`;
  const folders = await client.list(driveId, `name = '${driveQueryText(folder)}' and mimeType = '${FOLDER_MIME}' and ${inFolder(driveId)}`, { fields: 'files(id)', pageSize: 1 });
  const parentId = folders?.files?.[0]?.id || await client.createFolder(folder, driveId);
  let fileId = '';
  if (replace) {
    const same = await client.list(driveId, `name = '${driveQueryText(name)}' and appProperties has { key='hqArchive' and value='1' } and ${inFolder(parentId)}`, { fields: 'files(id)', pageSize: 1 });
    fileId = same?.files?.[0]?.id || '';
  }
  // 5MB가 넘는 PDF도 있어서 이어 올리기(resumable) 방식으로 주소를 먼저 받고, 그 주소에 한 번에 올립니다.
  const start = await client.call(fileId ? 'PATCH' : 'POST', `${DRIVE_UPLOAD_API}${fileId ? `/${encodeURIComponent(fileId)}` : ''}?uploadType=resumable&supportsAllDrives=true&fields=id`, {
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(buffer.length) },
    body: JSON.stringify(fileId ? {} : { name, parents: [parentId], appProperties: { hqArchive: '1' } }),
  });
  const location = start.headers.get('location');
  if (!location) throw new Error('드라이브가 올릴 주소를 돌려주지 않았어요.');
  const done = await (await client.call('PUT', location, { headers: { 'Content-Type': mime }, body: buffer, timeout: 120_000 })).json();
  if (!done?.id) throw new Error('드라이브가 파일 ID를 돌려주지 않았어요.');
  return done.id;
}
