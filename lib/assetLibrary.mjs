/**
 * 자산 보관함·공유 자료 서버 저장 (2026-12-22)
 * ------------------------------------------------------------------
 * 예전에는 자산 목록이 브라우저 localStorage, 파일이 브라우저 IndexedDB에만 있어서
 * 다른 기기·직원에게 안 보였어요. 이제 서버(Postgres)에 둡니다.
 *  - asset_items: 자산 한 줄(화면의 Asset 객체를 data JSONB로 그대로). 휴지통은 data.deletedAt.
 *  - asset_files: 직접 올린 파일 원본(BYTEA). 한 파일 20MB까지.
 *  - asset_folders: 폴더.
 *  - asset_shares: 광고주에게 공유한 자료(같은 파일을 복제하지 않고 관계만).
 * 자산 보관함은 회사 직원(전체 광고주 담당)만 씁니다. 공유 자료는 그 광고주를 볼 수 있는 직원과
 * 그 광고주의 포털 계정이 봅니다.
 */

export const ASSET_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const ASSET_DATA_MAX_BYTES = 400 * 1024;
export const ASSET_BULK_MAX = 500;

export const ASSET_LIBRARY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS asset_items (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  advertiser_id TEXT,
  data JSONB NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, asset_id)
);
CREATE TABLE IF NOT EXISTS asset_files (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  name TEXT,
  mime TEXT,
  size INT NOT NULL DEFAULT 0,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, asset_id)
);
CREATE TABLE IF NOT EXISTS asset_folders (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, folder_id)
);
CREATE TABLE IF NOT EXISTS asset_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  advertiser_id UUID NOT NULL REFERENCES advertisers(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL,
  label TEXT,
  shared_by TEXT,
  shared_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, advertiser_id, asset_id)
);
CREATE INDEX IF NOT EXISTS idx_asset_shares_advertiser ON asset_shares(tenant_id, advertiser_id, created_at DESC);
`;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
export const isAssetId = v => typeof v === 'string' && ID_RE.test(v);

/** 화면의 Asset 객체 검사·정리. { error } 또는 { value: { assetId, advertiserId, data } } */
export function normalizeAsset(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: '자산 정보가 올바르지 않습니다.' };
  const assetId = String(input.assetId || '');
  if (!isAssetId(assetId)) return { error: '자산 ID가 올바르지 않습니다.' };
  const name = String(input.name ?? '').trim();
  if (!name) return { error: '자산 이름이 없습니다.' };
  const data = { ...input, assetId, name: name.slice(0, 300) };
  if (!Array.isArray(data.tags)) data.tags = [];
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json, 'utf8') > ASSET_DATA_MAX_BYTES) return { error: `${name}: 자산 정보가 너무 큽니다.` };
  const advertiserId = data.advertiserId ? String(data.advertiserId).slice(0, 120) : null;
  return { value: { assetId, advertiserId, data } };
}

export function normalizeFolder(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: '폴더 정보가 올바르지 않습니다.' };
  const folderId = String(input.folderId || '');
  if (!isAssetId(folderId)) return { error: '폴더 ID가 올바르지 않습니다.' };
  const name = String(input.name ?? '').trim();
  if (!name) return { error: '폴더 이름이 없습니다.' };
  const data = { ...input, folderId, name: name.slice(0, 200) };
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > 20_000) return { error: '폴더 정보가 너무 큽니다.' };
  return { value: { folderId, data } };
}

/** 내려받기 파일 이름 헤더(한글 포함) */
export function contentDisposition(name, inline = false) {
  const safe = String(name || 'file').replace(/[\r\n"]/g, '').slice(0, 200) || 'file';
  return `${inline ? 'inline' : 'attachment'}; filename="file"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

/** 공유 자료 한 줄(광고주 포털에도 보여 주므로 필요한 칸만) */
export function shareRowToJson(row) {
  const d = row.asset_data || {};
  return {
    shareId: String(row.id),
    advertiserId: String(row.advertiser_id),
    assetId: row.asset_id,
    name: d.name || row.label || row.asset_id,
    assetType: d.assetType || 'other',
    documentType: d.documentType || '',
    description: d.description || '',
    thumbnailUrl: typeof d.thumbnailUrl === 'string' && d.thumbnailUrl.startsWith('data:image/') ? d.thumbnailUrl : '',
    fileName: row.file_name || d.originalFileName || '',
    fileSize: row.file_size == null ? null : Number(row.file_size),
    hasFile: row.file_size != null,
    missing: !row.asset_data || Boolean(d.deletedAt),
    sharedByName: row.shared_by_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

export const ASSET_TYPE_LABEL = { image: '이미지', video: '영상', document: '문서', creative: '소재', template: '템플릿', brand: '브랜드', reference: '레퍼런스', other: '기타' };
