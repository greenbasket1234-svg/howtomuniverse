import { apiFetch } from '../hooks/useApi';

/** 보고 시트 공유 드라이브 (서버 /api/report-drive, lib/googleDrive.mjs) */
export type DriveSheet = { id: string; name: string; modifiedTime: string | null; url: string };
export type ReportDriveState = {
  configured: boolean;
  canManage: boolean;
  canCreate: boolean;
  serviceAccountEmail: string;
  drive: { id: string; name: string } | null;
  template: { id: string; name: string } | null;
};

export const reportDriveApi = {
  state: () => apiFetch<ReportDriveState>('/report-drive'),
  drives: () => apiFetch<{ drives: { id: string; name: string }[] }>('/report-drive/drives'),
  save: (driveId: string, templateId: string) =>
    apiFetch<{ ok: boolean }>('/report-drive', { method: 'PUT', body: JSON.stringify({ driveId, templateId }) }),
  clear: () => apiFetch<{ ok: boolean }>('/report-drive', { method: 'DELETE' }),
  sheets: (q = '', pageToken = '') =>
    apiFetch<{ drive: { id: string; name: string }; files: DriveSheet[]; nextPageToken: string | null }>(
      `/report-drive/sheets?${new URLSearchParams({ q, ...(pageToken ? { pageToken } : {}) }).toString()}`),
  create: (advertiserId: string, name = '') =>
    apiFetch<{ ok: boolean; file: DriveSheet }>('/report-drive/create', { method: 'POST', body: JSON.stringify({ advertiserId, name }) }),
};
