import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

// 월간 보고서 광고주 칸: 관리자도 유니버스 광고주 목록에서 고르게(휴대폰에서 직접 입력칸만 보여 고를 수 없던 문제)
vi.mock('jspdf', () => ({ jsPDF: class {} }));
vi.mock('html2canvas', () => ({ default: () => Promise.resolve(null) }));
vi.mock('../hooks/useAdvertisers', () => ({ useAdvertisers: () => [[{ id: 'a2', name: '다방이사' }, { id: 'a1', name: '그린바스켓' }], () => {}, async () => {}] }));
const auth = { isAdmin: true, user: { isOwner: true } };
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../context/AdvertiserFilterContext', () => ({ useAdvertiserFilter: () => ({ filterValue: '' }) }));

const { MonthlyReportBuilder } = await import('../components/monthlyReport/MonthlyReportBuilder');

const advertiserField = (html: string) => html.slice(html.indexOf('광고주'), html.indexOf('보고서 유형'));

describe('월간 보고서 광고주 칸', () => {
  it('관리자에게도 직접 입력칸이 아니라 유니버스 광고주 목록을 보여줘요', () => {
    const field = advertiserField(renderToStaticMarkup(<MonthlyReportBuilder focusMode="report" />));
    expect(field).toContain('<select');
    expect(field).not.toContain('<input');
    expect(field).not.toContain('datalist');
    // 가나다 순, 아직 안 골랐으면 안내 문구
    expect(field.indexOf('그린바스켓')).toBeGreaterThan(-1);
    expect(field.indexOf('그린바스켓')).toBeLessThan(field.indexOf('다방이사'));
    expect(field).toContain('광고주를 골라 주세요');
  });
  it('관리자가 아닌 직원도 같은 목록을 봐요', () => {
    auth.isAdmin = false;
    const field = advertiserField(renderToStaticMarkup(<MonthlyReportBuilder focusMode="report" />));
    expect(field).toContain('<select');
    expect(field).toContain('그린바스켓');
    auth.isAdmin = true;
  });
});
