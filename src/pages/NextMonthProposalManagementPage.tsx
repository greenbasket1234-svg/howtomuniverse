import { Link } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MonthlyReportBuilder } from '../components/monthlyReport/MonthlyReportBuilder';
import { useAuth } from '../context/AuthContext';

// 2027-01-02: 설정 > 보고서 탭에 있던 '세부 운영 제안 계산 기준' 바로가기를 이 화면의 버튼으로 옮겼습니다(광고주 계정에는 안 보여요).
export function NextMonthProposalManagementPage() {
  const { user } = useAuth();
  const action = user?.isAdvertiserAccount ? undefined : (
    <Link to="/settings/advanced/proposal-settings" className="btn secondary" title="다음달 예산 제안의 증액·감액 폭과 신규 매체 비율을 정해요">
      <SlidersHorizontal size={15} /> 계산 기준
    </Link>
  );
  return (
    <>
      <PageHeader title="다음달 제안서" description="이번 달 실제 성과를 기준으로, 다음달 예산 제안·매체별 KPI·강점과 보완할 점·인사이트가 담긴 다음달 제안서를 자동으로 만들고 PDF로 저장합니다." action={action} />
      <MonthlyReportBuilder focusMode="proposal" />
    </>
  );
}
