import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X } from 'lucide-react';
import { REPORT_TYPE_LABEL } from '../../features/reports/reportCore';
import { CONFIRMED_PERIOD_LABEL, confirmedPeriodText, confirmedReportsApi, confirmedTime, type ConfirmedReportDraft, type ConfirmedReportMeta } from '../../utils/confirmedReport';
import { ConfirmedReportView } from './ConfirmedReportView';

const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** 확정 전에 광고주가 볼 화면을 그대로 보여주고, 확정하면 광고주 로그인 화면에 나타납니다. */
export function ConfirmReportModal({ draft, onClose, onDone }: { draft: ConfirmedReportDraft; onClose: () => void; onDone: (message: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const iso = (day: number) => `${draft.month}-${String(day).padStart(2, '0')}`;
  const period = confirmedPeriodText({ periodStart: iso(draft.fromDay), periodEnd: iso(draft.toDay) });
  const empty = !draft.rows.some(r => r.total || r.values.some(Boolean));
  const confirm = async () => {
    setSaving(true); setError('');
    try {
      const result = await confirmedReportsApi.confirm(draft);
      onDone(`${draft.advertiserName} 광고주 화면에 ${period} 보고서를 보여줘요.${result.reportChecked ? ' 보고 체크의 오늘 칸도 체크했어요.' : ''}`);
    } catch (err) { setError(errorText(err, '확정하지 못했어요. 다시 시도해 주세요.')); setSaving(false); }
  };
  // 왼쪽 메뉴·위쪽 막대에 가리지 않게 문서 맨 위에 띄웁니다.
  return createPortal(
    <div className="modal-backdrop" onClick={() => !saving && onClose()}>
      <div className="modal-card cfr-modal" role="dialog" aria-modal="true" aria-label="광고주에게 확정" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <div><h3>광고주에게 확정</h3><p>{draft.advertiserName} · {CONFIRMED_PERIOD_LABEL[draft.periodType]} · {period}. 광고주에게는 아래 내용만 보기 전용으로 보여요. 같은 기간을 다시 확정하면 새 내용으로 바뀌어요.</p></div>
          <button className="icon-btn" onClick={onClose} disabled={saving} aria-label="닫기"><X size={18}/></button>
        </div>
        <ConfirmedReportView report={draft}/>
        {error && <div className="db-settings-message bad" role="alert" style={{ marginTop: 10 }}>{error}</div>}
        <div className="modal-actions">
          <button className="btn secondary" onClick={onClose} disabled={saving}>취소</button>
          <button className="btn primary" onClick={() => void confirm()} disabled={saving || empty}><CheckCircle2 size={15}/> {saving ? '확정하는 중…' : '확정하고 보여주기'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 직원 화면: 이 달에 광고주에게 보이고 있는 보고서와 확정 취소 */
export function ConfirmedReportStatus({ advertiserId, month, canCancel, version }: { advertiserId: string; month: string; canCancel: boolean; version: number }) {
  const [reports, setReports] = useState<ConfirmedReportMeta[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let alive = true;
    setReports([]); setError('');
    confirmedReportsApi.list(advertiserId).then(list => { if (alive) setReports(list); }).catch(err => { if (alive) setError(errorText(err, '확정한 보고서를 불러오지 못했어요.')); });
    return () => { alive = false; };
  }, [advertiserId, version]);
  const cancel = async (report: ConfirmedReportMeta) => {
    if (!window.confirm(`${confirmedPeriodText(report)} 보고서 확정을 취소할까요? 광고주 화면에서 바로 사라져요.`)) return;
    setBusy(report.id); setError('');
    try { await confirmedReportsApi.cancel(report.id); setReports(list => list.filter(r => r.id !== report.id)); }
    catch (err) { setError(errorText(err, '확정을 취소하지 못했어요.')); }
    finally { setBusy(''); }
  };
  const visible = reports.filter(r => r.month === month);
  if (!visible.length && !error) return null;
  return (
    <section className="card cfr-status">
      <h3>광고주에게 보이는 보고서</h3>
      {error && <div className="db-settings-message bad" role="alert">{error}</div>}
      <ul>
        {visible.map(r => (
          <li key={r.id}>
            <CheckCircle2 size={15}/>
            <b>{CONFIRMED_PERIOD_LABEL[r.periodType]} · {confirmedPeriodText(r)}</b>
            <span>{REPORT_TYPE_LABEL[r.reportType]} · {confirmedTime(r.confirmedAt)}{r.confirmedBy ? ` ${r.confirmedBy}` : ''} 확정</span>
            {canCancel && <button className="btn secondary sm" disabled={busy === r.id} onClick={() => void cancel(r)}>확정 취소</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
