import { describe, expect, it } from 'vitest';
import { ASSET_LIBRARY_SCHEMA_SQL, contentDisposition, isAssetId, normalizeAsset, normalizeFolder, shareRowToJson } from '../../lib/assetLibrary.mjs';
import { ADVERTISER_ACTIVITY_ACTIONS, describeAdvertiserActivity } from '../../lib/advertiserActivity.mjs';

describe('자산 보관함 서버 저장 입력', () => {
  it('브라우저에서 만든 자산 ID를 그대로 받음', () => {
    expect(isAssetId('asset-1734850000000-ab12cd')).toBe(true);
    expect(isAssetId('report-2026-12')).toBe(true);
    expect(isAssetId('../etc/passwd')).toBe(false);
    expect(isAssetId('')).toBe(false);
  });
  it('이름·ID 필수, 태그 기본값, 광고주 ID 분리', () => {
    const r = normalizeAsset({ assetId: 'asset-1', name: '  배너 A ', advertiserId: 'adv-1' });
    expect(r.value).toMatchObject({ assetId: 'asset-1', advertiserId: 'adv-1', data: { name: '배너 A', tags: [] } });
    expect(normalizeAsset({ assetId: 'asset-1', name: '' }).error).toBeTruthy();
    expect(normalizeAsset({ name: 'x' }).error).toBeTruthy();
    expect(normalizeAsset(null).error).toBeTruthy();
    expect(normalizeAsset({ assetId: 'a', name: 'n' }).value?.advertiserId).toBeNull();
  });
  it('너무 큰 자산 정보(미리보기 포함)는 거절', () => {
    expect(normalizeAsset({ assetId: 'a', name: 'n', thumbnailUrl: 'x'.repeat(500 * 1024) }).error).toBeTruthy();
  });
  it('폴더 검사', () => {
    expect(normalizeFolder({ folderId: 'folder-1', name: '시안' }).value?.folderId).toBe('folder-1');
    expect(normalizeFolder({ folderId: 'folder-1', name: ' ' }).error).toBeTruthy();
  });
  it('한글 파일 이름 내려받기 헤더', () => {
    expect(contentDisposition('12월 보고서.pdf')).toBe(`attachment; filename="file"; filename*=UTF-8''${encodeURIComponent('12월 보고서.pdf')}`);
    expect(contentDisposition('a"\r\nb')).toContain(encodeURIComponent('ab'));
  });
  it('테이블: 공유는 광고주·자료당 한 번', () => {
    expect(ASSET_LIBRARY_SCHEMA_SQL).toMatch(/UNIQUE \(tenant_id, advertiser_id, asset_id\)/);
    expect(ASSET_LIBRARY_SCHEMA_SQL).toMatch(/data BYTEA NOT NULL/);
  });
});

describe('공유 자료 한 줄', () => {
  it('필요한 칸만, 파일 유무와 지워진 자료 표시', () => {
    const base = { id: 's1', advertiser_id: 'a1', asset_id: 'asset-1', label: '배너', shared_by_name: '김', created_at: '2026-12-22T01:00:00Z' };
    const j = shareRowToJson({ ...base, asset_data: { name: '배너 A', assetType: 'image', thumbnailUrl: 'data:image/webp;base64,AAA', storageUrl: 'https://x', spend: 100 }, file_name: 'a.png', file_size: 1234 });
    expect(j).toMatchObject({ shareId: 's1', name: '배너 A', assetType: 'image', hasFile: true, fileSize: 1234, missing: false, sharedByName: '김' });
    expect(j).not.toHaveProperty('spend');
    expect(j).not.toHaveProperty('storageUrl');
    expect(shareRowToJson({ ...base, asset_data: { name: 'x', thumbnailUrl: 'javascript:alert(1)' } }).thumbnailUrl).toBe('');
    expect(shareRowToJson({ ...base, asset_data: null, file_size: null })).toMatchObject({ missing: true, hasFile: false, name: '배너' });
    expect(shareRowToJson({ ...base, asset_data: { name: 'x', deletedAt: '2026-12-22' } }).missing).toBe(true);
  });
  it('공유·해제와 광고주의 답이 활동 기록에', () => {
    expect(ADVERTISER_ACTIVITY_ACTIONS).toEqual(expect.arrayContaining(['asset_shared', 'asset_unshared']));
    expect(describeAdvertiserActivity({ id: 1, action: 'asset_shared', data: { assetName: '배너 A', assetTypeLabel: '이미지' } })).toMatchObject({ category: 'share', categoryLabel: '공유 자료', title: '자료 공유: 배너 A', detail: '이미지' });
    expect(describeAdvertiserActivity({ id: 2, action: 'advertiser_approval_approved', data: { approvalTitle: '소재 A', byAdvertiser: true } }).title).toBe('광고주가 승인: 소재 A');
  });
});
