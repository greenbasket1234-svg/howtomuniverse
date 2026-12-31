import { Fragment, useEffect, useMemo, useRef } from 'react';
import { confirmedReportSections, confirmedReportSummary, formatConfirmed, type ConfirmedReportDraft } from '../../utils/confirmedReport';

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 광고주가 보는 확정 보고서(보기 전용). 직원의 확정 창 미리보기도 같은 화면을 씁니다. */
export function ConfirmedReportView({ report }: { report: Omit<ConfirmedReportDraft, 'advertiserId' | 'advertiserName' | 'periodType'> }) {
  const { month, currency, fromDay, toDay } = report;
  const sections = useMemo(() => confirmedReportSections(report.rows), [report.rows]);
  const summary = useMemo(() => confirmedReportSummary(report.rows, report.reportType), [report.rows, report.reportType]);
  const days = useMemo(() => Array.from({ length: toDay - fromDay + 1 }, (_, i) => {
    const day = fromDay + i;
    const weekday = new Date(`${month}-${String(day).padStart(2, '0')}T00:00:00Z`).getUTCDay();
    return { day, weekday, tone: weekday === 0 ? 'sun' : weekday === 6 ? 'sat' : '' };
  }), [month, fromDay, toDay]);
  // 날짜가 많으면 최근 날짜가 먼저 보이도록 오른쪽 끝에서 시작합니다.
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (wrapRef.current) wrapRef.current.scrollLeft = wrapRef.current.scrollWidth; }, [report]);
  const cell = (value: number | null, format: Parameters<typeof formatConfirmed>[1]) => formatConfirmed(value, format, currency);
  const storeTotal = report.rows.some(r => r.id === 'store-total-revenue' && r.total);
  const single = days.length === 1;

  if (!sections.length) return <p className="cfr-empty">입력된 값이 없어요.</p>;
  return (
    <div className="cfr" data-no-universal-filter>
      {summary.length > 0 && (
        <div className="cfr-summary">
          {summary.map(row => <div key={row.id}><span>{row.label}</span><strong>{cell(row.total, row.format)}</strong></div>)}
        </div>
      )}
      <div className="cfr-wrap" ref={wrapRef} tabIndex={0} role="region" aria-label="보고서 표">
        <table className="cfr-table" data-no-universal-filter>
          <thead>
            <tr>
              <th className="cfr-name" scope="col">항목</th>
              <th className="cfr-total" scope="col">{single ? `${Number(month.slice(5))}월 ${fromDay}일` : '합계'}</th>
              {!single && days.map(d => <th key={d.day} scope="col" className={d.tone}>{Number(month.slice(5))}/{d.day}<small>{WEEKDAY[d.weekday]}</small></th>)}
            </tr>
          </thead>
          <tbody>
            {sections.map(section => (
              <Fragment key={section.key}>
                <tr className="cfr-section"><th className="cfr-name" scope="rowgroup">{section.title}</th><td className="cfr-total"/>{!single && <td colSpan={days.length}/>}</tr>
                {section.rows.map(row => (
                  <tr key={row.id} className={row.emphasis ? 'cfr-sum' : ''}>
                    <th className="cfr-name" scope="row">{row.name}</th>
                    <td className="cfr-total">{cell(row.total, row.format)}</td>
                    {!single && days.map(d => {
                      const value = row.values[d.day - 1] ?? null;
                      return <td key={d.day} className={value ? '' : 'zero'}>{cell(value, row.format)}</td>;
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {storeTotal && <p className="cfr-note">총 매출은 카페24·스마트스토어의 실제 주문 매출 기준이에요. 매체별 매출은 각 광고 매체가 집계한 값이라 더해도 총 매출과 다를 수 있어요.</p>}
    </div>
  );
}
