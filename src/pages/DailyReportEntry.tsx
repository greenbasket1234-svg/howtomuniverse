import { useAuth } from '../context/AuthContext';
import { AdvertiserConfirmedReportPage } from './AdvertiserConfirmedReportPage';
import { AdvertiserDailyReportPage } from './AdvertiserDailyReportPage';

/** 보고서 > 일간 광고 데이터: 직원은 작성 화면, 광고주 계정은 직원이 확정한 보고서만(보기 전용) 봅니다. */
export function DailyReportEntry() {
  const { user } = useAuth();
  return user?.isAdvertiserAccount ? <AdvertiserConfirmedReportPage/> : <AdvertiserDailyReportPage/>;
}
