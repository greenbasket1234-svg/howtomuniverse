import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { DailyReportEntry } from './DailyReportEntry';
import { ReportsHubPage } from './ReportsHubPage';
import { MonthlyReportManagementPage } from './MonthlyReportManagementPage';

// 2027-01-02: 보고서 탭 줄의 '일간 광고 데이터'·'통합 보고서'·'월간 보고서'를 탭 하나(광고 보고서)로 합쳤습니다.
// 화면 위의 일간·기간별·월간 버튼으로 고르고, 예전 주소(/reports, /monthly-reports)는 여기로 넘어옵니다.
// 월간 보고서는 예전처럼 직원만 씁니다(광고주 계정 메뉴에는 원래 없었음).
export type ReportView = 'daily' | 'period' | 'monthly';

export function reportViewsFor(isAdvertiserAccount: boolean): { key: ReportView; label: string }[] {
  const views: { key: ReportView; label: string }[] = [
    { key: 'daily', label: '일간' },
    { key: 'period', label: '기간별' },
  ];
  if (!isAdvertiserAccount) views.push({ key: 'monthly', label: '월간' });
  return views;
}

export function ReportsMergedPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const views = reportViewsFor(Boolean(user?.isAdvertiserAccount));
  const asked = params.get('view');
  const view: ReportView = views.find(v => v.key === asked)?.key ?? 'period';
  return (
    <>
      <div className="channel-switch-tabs" role="tablist" aria-label="보고서 기간">
        {views.map(v => (
          <Link key={v.key} to={`/report-center?view=${v.key}`} role="tab" aria-selected={view === v.key} className={view === v.key ? 'active' : ''}>{v.label}</Link>
        ))}
      </div>
      {view === 'daily' && <DailyReportEntry />}
      {view === 'period' && <ReportsHubPage />}
      {view === 'monthly' && <MonthlyReportManagementPage />}
    </>
  );
}
