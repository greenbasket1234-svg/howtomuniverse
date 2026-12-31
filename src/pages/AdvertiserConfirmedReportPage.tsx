import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ConfirmedReportView } from '../components/reports/ConfirmedReportView';
import { useAuth } from '../context/AuthContext';
import { REPORT_TYPE_LABEL } from '../features/reports/reportCore';
import { CONFIRMED_PERIOD_LABEL, confirmedPeriodText, confirmedReportsApi, confirmedTime, type ConfirmedReport, type ConfirmedReportMeta } from '../utils/confirmedReport';

const monthText = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;

/** 광고주 계정의 보고서 화면: 담당 직원이 확정한 보고서를 고르고 보기만 합니다. */
export function AdvertiserConfirmedReportPage() {
  const { user } = useAuth();
  const advertiserId = user?.advertiserIds?.[0] ?? '';
  const [reports, setReports] = useState<ConfirmedReportMeta[] | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [report, setReport] = useState<ConfirmedReport | null>(null);
  const [error, setError] = useState('');

  const loadList = useCallback(async () => {
    setError('');
    try {
      const list = advertiserId ? await confirmedReportsApi.list(advertiserId) : [];
      setReports(list);
      setSelectedId(current => (list.some(r => r.id === current) ? current : list[0]?.id ?? ''));
    } catch { setError('보고서를 불러오지 못했어요.'); }
  }, [advertiserId]);
  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    if (!selectedId) { setReport(null); return; }
    let alive = true;
    setError('');
    confirmedReportsApi.get(selectedId).then(r => { if (alive) setReport(r); }).catch(() => { if (alive) { setReport(null); setError('보고서를 불러오지 못했어요.'); } });
    return () => { alive = false; };
  }, [selectedId]);

  const months = useMemo(() => [...new Set((reports ?? []).map(r => r.month))].sort().reverse(), [reports]);
  const selected = reports?.find(r => r.id === selectedId);
  const inMonth = (reports ?? []).filter(r => r.month === selected?.month);
  const optionText = (r: ConfirmedReportMeta) => `${CONFIRMED_PERIOD_LABEL[r.periodType]} · ${confirmedPeriodText(r)}${inMonth.some(o => o !== r && o.periodType === r.periodType && o.periodStart === r.periodStart) ? ` · ${REPORT_TYPE_LABEL[r.reportType]}` : ''}`;

  return (
    <div>
      <PageHeader title="보고서" description="담당자가 확인을 마친 광고 성과 보고서예요."/>
      {error && <div className="card cfr-error" role="alert">{error} <button className="btn secondary sm" onClick={() => void loadList()}>다시 불러오기</button></div>}
      {!reports && !error && <p className="cfr-empty">불러오는 중…</p>}
      {reports && !reports.length && (
        <div className="card cfr-blank"><FileText size={26}/><b>아직 확정된 보고서가 없어요</b><span>담당자가 보고서를 확정하면 여기에서 바로 볼 수 있어요.</span></div>
      )}
      {selected && (
        <section className="card cfr-card">
          <div className="cfr-head">
            <div>
              <h3>{selected.advertiserName} {confirmedPeriodText(selected)}</h3>
              <p>{confirmedTime(selected.confirmedAt)} 확정</p>
            </div>
            <div className="cfr-pick">
              <select aria-label="보고 월" value={selected.month} onChange={e => setSelectedId(reports!.find(r => r.month === e.target.value)?.id ?? '')}>
                {months.map(m => <option key={m} value={m}>{monthText(m)}</option>)}
              </select>
              {inMonth.length > 1 && (
                <select aria-label="보고 기간" value={selectedId} onChange={e => setSelectedId(e.target.value)}>
                  {inMonth.map(r => <option key={r.id} value={r.id}>{optionText(r)}</option>)}
                </select>
              )}
            </div>
          </div>
          {report?.id === selectedId
            ? <ConfirmedReportView report={{ ...report, fromDay: Number(report.periodStart.slice(8)), toDay: Number(report.periodEnd.slice(8)) }}/>
            : !error && <p className="cfr-empty">불러오는 중…</p>}
        </section>
      )}
    </div>
  );
}
