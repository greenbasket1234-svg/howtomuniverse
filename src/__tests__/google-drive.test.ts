import { describe, expect, it } from 'vitest';
import { parseDriveId, driveParams, driveQueryText, driveSheetListParams, driveSheetView, newReportSheetName, driveErrorMessage, SHEET_MIME } from '../../lib/googleDrive.mjs';

describe('lib/googleDrive', () => {
  it('공유 드라이브 주소·ID를 읽어요', () => {
    expect(parseDriveId('https://drive.google.com/drive/folders/0AbCdEfGhIjKlUk9PVA')).toBe('0AbCdEfGhIjKlUk9PVA');
    expect(parseDriveId('https://drive.google.com/drive/u/1/folders/0AbCdEfGhIjKlUk9PVA?usp=sharing')).toBe('0AbCdEfGhIjKlUk9PVA');
    expect(parseDriveId(' 0AbCdEfGhIjKlUk9PVA ')).toBe('0AbCdEfGhIjKlUk9PVA');
    expect(parseDriveId('https://example.com/x')).toBe('');
    expect(parseDriveId('')).toBe('');
  });
  it('모든 호출에 supportsAllDrives를 붙여요', () => {
    expect(driveParams({ fields: 'id', empty: '' }).toString()).toBe('supportsAllDrives=true&fields=id');
  });
  it('시트 목록은 그 공유 드라이브 안의 시트만, 이름 검색은 따옴표를 막아요', () => {
    expect(driveQueryText("a'b\\c")).toBe("a\\'b\\\\c");
    const p = driveSheetListParams({ driveId: 'DRIVE123456', q: "다방's", pageToken: 'bad token!' });
    expect(p.get('supportsAllDrives')).toBe('true');
    expect(p.get('includeItemsFromAllDrives')).toBe('true');
    expect(p.get('corpora')).toBe('drive');
    expect(p.get('driveId')).toBe('DRIVE123456');
    expect(p.get('q')).toBe(`mimeType='${SHEET_MIME}' and trashed=false and name contains '다방\\'s'`);
    expect(p.has('pageToken')).toBe(false);
    expect(driveSheetListParams({ driveId: 'D', pageToken: 'abc~1' }).get('pageToken')).toBe('abc~1');
  });
  it('시트 주소와 새 시트 이름', () => {
    expect(driveSheetView({ id: 'abc', name: 'x', modifiedTime: 't' }).url).toBe('https://docs.google.com/spreadsheets/d/abc/edit');
    expect(newReportSheetName('다방이사')).toBe('다방이사 데일리 보고');
    expect(newReportSheetName('다방이사', '  2027 보고 ')).toBe('2027 보고');
    expect(newReportSheetName('a/b\\c')).toBe('a b c 데일리 보고');
    expect(newReportSheetName('')).toBe('데일리 보고');
  });
  it('Drive 오류를 할 일로 바꿔요', () => {
    expect(driveErrorMessage(403, { error: { message: 'Google Drive API has not been used in project 1 before or it is disabled' } })).toContain('Google Drive API');
    expect(driveErrorMessage(404, { error: { message: 'Shared drive not found', errors: [{ reason: 'notFound' }] } }, 'sa@x.iam.gserviceaccount.com')).toContain('sa@x.iam.gserviceaccount.com');
    expect(driveErrorMessage(403, { error: { errors: [{ reason: 'insufficientFilePermissions' }] } })).toContain('콘텐츠 관리자');
    expect(driveErrorMessage(403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } })).toContain('공유 드라이브 안');
  });
});
