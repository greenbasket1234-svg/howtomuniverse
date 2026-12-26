import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, RotateCcw, Save, Undo2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { ControlEmpty, ControlPanel } from '../control/ControlUi';
import { reportChecksApi, type ReportCheckView } from '../control/reportChecksApi';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { channelLabel } from '../utils/channelColors';
import { configuredKpiMode, guessKpiMode } from '../utils/kpiMode';
import { dailyReportApi, type DailyReportData } from '../utils/dailyReportApi';
import {
  buildDailyReportText, dailyReportWarningText, defaultDailyReportSettings, METRIC_LABEL, METRIC_ORDER, rangeText,
  type DailyReportMetric, type DailyReportSettings,
} from '../utils/dailyReportText';
import { buildDailyTemplateText, dailyItemGap, defaultDailyTemplate, suggestDailyItems, type DailyReportBreakdown } from '../utils/dailyReportTemplate';
import { DailyReportTemplateEditor } from './DailyReportTemplateEditor';

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
const timeText = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const el = document.createElement('textarea'); el.value = text; document.body.appendChild(el); el.select();
      const ok = document.execCommand('copy'); document.body.removeChild(el); return ok;
    } catch { return false; }
  }
}

function initialSettings(data: DailyReportData): DailyReportSettings {
  if (data.settings) return data.settings;
  const mode = data.basis === 'store' ? 'revenue' : configuredKpiMode(data.advertiser.name)?.mode ?? guessKpiMode(data.rows.reduce((n, r) => n + r.revenue, 0));
  return defaultDailyReportSettings(mode);
}

type Draft = { comment: string; edited: string | null };
const EMPTY_DRAFT: Draft = { comment: '', edited: null };

/** 성과 보기 > 보고서 > 데일리 보고: 광고주별 카톡 보고 문구를 만들어 복사하고, 완료하면 업무 > 보고 체크에 체크합니다. */
export function DailyKakaoReportPage() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('advertiserId') || '';
  const today = kstToday();
  const yesterday = addDays(today, -1);
  const isMonday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1;
  const [from, setFrom] = useState(yesterday);
  const [to, setTo] = useState(yesterday);

  const [checks, setChecks] = useState<ReportCheckView | null>(null);
  const [data, setData] = useState<DailyReportData | null>(null);
  const [settings, setSettings] = useState<DailyReportSettings | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef(0);
  const flash = (text: string) => { setNotice(text); window.clearTimeout(noticeTimer.current); noticeTimer.current = window.setTimeout(() => setNotice(''), 4000); };

  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const select = useCallback((id: string) => setParams(id ? { advertiserId: id } : {}, { replace: true }), [setParams]);
  const loadChecks = useCallback(async () => {
    try { setChecks(await reportChecksApi.get('')); }
    catch (err) { setError(errorText(err, '광고주 목록을 불러오지 못했어요.')); }
  }, []);
  useEffect(() => { void loadChecks(); }, [loadChecks]);

  // 화면 위 광고주 필터에서 고르면 그 광고주를 엽니다.
  const { filterValue } = useAdvertiserFilter();
  const topBarId = useMemo(() => advertiserForFilter(checks?.allAdvertisers ?? [], filterValue)?.id ?? '', [checks, filterValue]);
  useEffect(() => { if (topBarId) select(topBarId); }, [topBarId, select]);

  const doneMap = useMemo(() => new Map((checks?.checks ?? []).filter(c => c.date === checks?.today).map(c => [c.advertiserId, c])), [checks]);
  const included = useMemo(() => (checks?.allAdvertisers ?? []).filter(a => a.included), [checks]);
  const listAll = showAll || !included.length;
  const list = (listAll ? checks?.allAdvertisers ?? [] : included)
    .filter(a => !query.trim() || a.name.toLowerCase().includes(query.trim().toLowerCase()));
  const doneCount = included.filter(a => doneMap.has(a.id)).length;

  useEffect(() => {
    if (!checks || selectedId) return;
    const first = included.find(a => !doneMap.has(a.id)) ?? included[0];
    if (first) select(first.id);
  }, [checks, selectedId, included, doneMap, select]);

  useEffect(() => {
    setData(null); setSettings(null); setError('');
    if (!selectedId) return undefined;
    let stale = false;
    setLoading(true);
    dailyReportApi.data(selectedId, from, to)
      .then(d => { if (!stale) { setData(d); setSettings(initialSettings(d)); } })
      .catch(err => { if (!stale) setError(errorText(err, '성과를 불러오지 못했어요.')); })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [selectedId, from, to]);

  // 직접 쓰는 서식은 누적 시작일부터의 성과와 이름별 성과가 더 필요해서 따로 읽습니다.
  const breakdownKey = data && settings?.useTemplate ? [data.advertiser.id, data.range.from, data.range.to, settings.itemLevel, settings.cumulativeFrom].join('|') : '';
  const [breakdownState, setBreakdownState] = useState<{ key: string; value: DailyReportBreakdown } | null>(null);
  useEffect(() => {
    if (!breakdownKey) return undefined;
    const [id, a, b, level, cumulativeFrom] = breakdownKey.split('|');
    let stale = false;
    dailyReportApi.breakdown(id, a, b, level, cumulativeFrom)
      .then(value => { if (!stale) setBreakdownState({ key: breakdownKey, value }); })
      .catch(err => { if (!stale) setError(errorText(err, '항목별 성과를 불러오지 못했어요.')); });
    return () => { stale = true; };
  }, [breakdownKey]);
  const breakdown = breakdownState && breakdownState.key === breakdownKey ? breakdownState.value : null;

  const draftKey = `${selectedId}|${from}|${to}`;
  const sent = data?.message && data.message.from === from && data.message.to === to ? data.message : null;
  const draft = drafts[draftKey] ?? (sent ? { comment: '', edited: sent.message } : EMPTY_DRAFT);
  const patchDraft = (patch: Partial<Draft>) => setDrafts(all => ({ ...all, [draftKey]: { ...draft, ...patch } }));
  const autoText = useMemo(() => {
    if (!data || !settings) return '';
    const common = { advertiserName: data.advertiser.name, range: data.range, settings, comment: draft.comment };
    if (settings.useTemplate) return breakdown ? buildDailyTemplateText({ ...common, breakdown }) : '';
    return buildDailyReportText({ ...common, rows: data.rows, store: data.store });
  }, [data, settings, breakdown, draft.comment]);
  const gap = useMemo(() => (data && settings?.useTemplate && breakdown
    ? dailyItemGap({ advertiserName: data.advertiser.name, range: data.range, settings, breakdown, comment: '' }) : null), [data, settings, breakdown]);
  const text = draft.edited ?? autoText;

  const baseSettings = useMemo(() => (data ? initialSettings(data) : null), [data]);
  const settingsDirty = Boolean(settings && baseSettings && JSON.stringify(settings) !== JSON.stringify(baseSettings));
  const patchSettings = (patch: Partial<DailyReportSettings>) => setSettings(s => s && { ...s, ...patch });
  const flipMetric = (field: 'metrics' | 'channelMetrics', key: DailyReportMetric) => setSettings(s => {
    if (!s) return s;
    const has = s[field].includes(key);
    return { ...s, [field]: METRIC_ORDER.filter(k => (k === key ? !has : s[field].includes(k))) };
  });
  const flipChannel = (channel: string) => settings && patchSettings({
    hiddenChannels: settings.hiddenChannels.includes(channel) ? settings.hiddenChannels.filter(c => c !== channel) : [...settings.hiddenChannels, channel],
  });

  const switchTemplate = async (on: boolean) => {
    if (!data || !settings) return;
    if (!on || settings.template.trim()) { patchSettings({ useTemplate: on }); return; }
    // 처음 켜면 예시 서식을 넣고, 광고세트 이름에서 항목을 만들어 둡니다.
    const id = data.advertiser.id;
    const mode = settings.metrics.includes('dbCount') ? 'db' : 'revenue';
    let items = settings.items;
    try { if (!items.length) items = suggestDailyItems((await dailyReportApi.breakdown(id, from, to, settings.itemLevel, settings.cumulativeFrom)).names); }
    catch { /* 항목은 화면에서 직접 넣을 수 있습니다 */ }
    if (selectedRef.current === id) patchSettings({ useTemplate: true, template: defaultDailyTemplate(mode), items });
  };

  const check = doneMap.get(selectedId);
  const storeMissing = data?.store ? Array.from({ length: data.range.days }, (_, i) => addDays(from, i)).filter(d => !data.store?.[d]).length : 0;
  const channels = data ? [...new Set([...data.channels, ...data.rows.map(r => r.channel)])] : [];
  const warnings = (data?.warnings ?? []).filter(w => !w.channel || !settings?.hiddenChannels.includes(w.channel));

  const copy = async () => {
    if (await copyText(text)) flash('복사했어요. 카톡에 붙여넣고 보낸 뒤 "보고 완료"를 눌러 주세요.');
    else setError('복사하지 못했어요. 문구를 직접 선택해 복사해 주세요.');
  };
  const saveSettings = async () => {
    if (!data || !settings) return;
    setBusy(true); setError('');
    try {
      const r = await dailyReportApi.saveSettings(data.advertiser.id, settings);
      setData(d => d && d.advertiser.id === data.advertiser.id ? { ...d, settings: r.settings } : d);
      setSettings(r.settings);
      flash(`${data.advertiser.name} 보고 모양을 저장했어요. 내일도 이 모양으로 나와요.`);
    } catch (err) { setError(errorText(err, '저장하지 못했어요.')); }
    finally { setBusy(false); }
  };
  const complete = async () => {
    if (!data) return;
    setBusy(true); setError('');
    try {
      await dailyReportApi.complete(data.advertiser.id, from, to, text);
      setDrafts(all => ({ ...all, [draftKey]: { ...draft, edited: text } }));
      await loadChecks();
      const next = included.find(a => a.id !== data.advertiser.id && !doneMap.has(a.id));
      flash(`${data.advertiser.name} 보고 완료. 보고 체크에도 표시했어요.${next ? ` 다음 광고주: ${next.name}` : ''}`);
      if (next) select(next.id);
    } catch (err) { setError(errorText(err, '완료 처리하지 못했어요.')); }
    finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!data) return;
    setBusy(true); setError('');
    try {
      await dailyReportApi.cancel(data.advertiser.id);
      setData(d => d && { ...d, message: null });
      await loadChecks();
      flash(`${data.advertiser.name} 완료를 취소했어요. 보고 체크의 오늘 칸도 풀었어요.`);
    } catch (err) { setError(errorText(err, '취소하지 못했어요.')); }
    finally { setBusy(false); }
  };
  const setDay = (a: string, b: string) => { setFrom(a); setTo(b); };

  return <div className="ctrl-page daily-kakao" data-no-action-modal>
    <PageHeader title="데일리 보고" description="광고주마다 정해 둔 모양으로 보고 문구가 나와요. 복사해서 카톡에 붙여넣고, 보고 완료를 누르면 회사 업무 > 보고 체크에 자동으로 체크돼요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice" role="status">{notice}</div>}
    <div className="daily-kakao-layout">
      <aside className="card daily-kakao-list" data-no-universal-filter>
        <div className="daily-kakao-progress"><span>오늘 보고</span><strong>{included.length ? `${doneCount} / ${included.length}` : '-'}</strong><Link to="/work/report-checks">보고 체크 보기</Link></div>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="광고주 찾기" aria-label="광고주 찾기"/>
        <ul>
          {list.map(a => <li key={a.id}><button type="button" className={a.id === selectedId ? 'active' : ''} aria-pressed={a.id === selectedId} onClick={() => select(a.id)}>
            <span>{a.name}</span>{doneMap.has(a.id) ? <em className="done"><Check size={12}/> 완료</em> : a.included ? <em>대기</em> : null}
          </button></li>)}
        </ul>
        {checks && !list.length && <p className="ctrl-muted">맞는 광고주가 없어요.</p>}
        {included.length > 0 && <label className="daily-kakao-toggle"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)}/> 전체 광고주 보기</label>}
        {checks && !included.length && <p className="ctrl-muted">보고 완료를 누른 광고주는 매일 보고하는 광고주로 자동으로 들어가요.</p>}
      </aside>

      <div className="daily-kakao-main">
        <ControlPanel title={data ? data.advertiser.name : '보고 문구'} description={`${rangeText(from, to)} 성과`} actions={<>
          <button type="button" className={`ctrl-chip${from === yesterday && to === yesterday ? ' active' : ''}`} onClick={() => setDay(yesterday, yesterday)}>어제</button>
          {isMonday && <button type="button" className={`ctrl-chip${from === addDays(today, -3) && to === yesterday ? ' active' : ''}`} onClick={() => setDay(addDays(today, -3), yesterday)}>금~일</button>}
          <input type="date" value={from} max={to} aria-label="보고 시작일" onChange={e => e.target.value && setDay(e.target.value, e.target.value > to ? e.target.value : to)}/>
          <span className="ctrl-muted">~</span>
          <input type="date" value={to} max={today} aria-label="보고 종료일" onChange={e => e.target.value && setDay(e.target.value < from ? e.target.value : from, e.target.value)}/>
        </>}>
          {!selectedId && checks && <ControlEmpty>왼쪽에서 광고주를 골라 주세요.</ControlEmpty>}
          {loading && <ControlEmpty>성과를 불러오는 중...</ControlEmpty>}
          {data && settings && <>
            {(warnings.length > 0 || storeMissing > 0 || gap) && <ul className="daily-kakao-warnings">
              {warnings.map(w => <li key={`${w.channel}-${w.kind}`}>{dailyReportWarningText(w)}</li>)}
              {gap && <li>항목별 숫자를 더하면 전체와 달라요. 빠진 성과: {rangeText(from, to)} 광고비 {gap.current.spend.toLocaleString('ko-KR')}원·DB {gap.current.dbCount}건, 누적 광고비 {gap.cumulative.spend.toLocaleString('ko-KR')}원·DB {gap.cumulative.dbCount}건. 아래 항목 나누기를 확인해 주세요.</li>}
              {storeMissing > 0 && <li>자사몰 매출이 없는 날이 {storeMissing}일 있어 매출·ROAS에서 뺐어요. <Link to="/sheet-report">시트 데일리 보고</Link>에서 매출을 넣으면 반영돼요.</li>}
            </ul>}
            {draft.edited === null && <label className="daily-kakao-field">오늘 코멘트<textarea rows={2} value={draft.comment} onChange={e => patchDraft({ comment: e.target.value })} placeholder="예: 주말 소재 2종을 새로 올렸습니다. (비워 두면 문구에서 빠져요)"/></label>}
            <label className="daily-kakao-field">카톡에 붙여넣을 문구<textarea className="daily-kakao-text" rows={Math.min(30, Math.max(12, text.split('\n').length + 1))} value={text} onChange={e => patchDraft({ edited: e.target.value })}/></label>
            <div className="daily-kakao-actions">
              <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => void copy()}><Copy size={15}/> 문구 복사</button>
              {check
                ? <><span className="daily-kakao-done"><CheckCircle2 size={16}/> 오늘 보고 완료{check.checkedBy ? ` · ${check.checkedBy}` : ''}{check.checkedAt ? ` ${timeText(check.checkedAt)}` : ''}</span>
                  <button type="button" className="btn secondary" disabled={busy} onClick={() => void cancel()}><Undo2 size={15}/> 완료 취소</button></>
                : <button type="button" className="btn secondary" disabled={busy || !text.trim()} onClick={() => void complete()}><Check size={15}/> 보고 완료</button>}
              {draft.edited !== null && <button type="button" className="btn secondary" onClick={() => patchDraft({ edited: null })}><RotateCcw size={15}/> 자동 문구로 되돌리기</button>}
            </div>
          </>}
        </ControlPanel>

        {data && settings && <ControlPanel title="이 광고주의 보고 모양" description="바꾸면 위 문구에 바로 보여요. 저장하면 매일 이 모양으로 나오고, 다른 팀원에게도 똑같이 보여요."
          actions={<button type="button" className="btn primary" disabled={busy || (settings.useTemplate ? !settings.template.trim() : !settings.metrics.length) || (!settingsDirty && Boolean(data.settings))} onClick={() => void saveSettings()}><Save size={15}/> 모양 저장</button>}>
          {draft.edited !== null && <p className="daily-kakao-hint">지금은 직접 고친 문구라 모양을 바꿔도 위 문구는 그대로예요. "자동 문구로 되돌리기"를 누르면 반영돼요.</p>}
          <div className="daily-kakao-options">
            <div><div className="ctrl-chip-row">
              <button type="button" aria-pressed={!settings.useTemplate} className={`ctrl-chip${settings.useTemplate ? '' : ' active'}`} onClick={() => void switchTemplate(false)}>기본 모양</button>
              <button type="button" aria-pressed={settings.useTemplate} className={`ctrl-chip${settings.useTemplate ? ' active' : ''}`} onClick={() => void switchTemplate(true)}>직접 쓰는 서식</button>
            </div></div>
            {settings.useTemplate && <DailyReportTemplateEditor settings={settings} breakdown={breakdown} today={today} onChange={patchSettings}/>}
            {!settings.useTemplate && <>
            <div><b>전체 성과에 넣을 지표</b><div className="ctrl-chip-row">{METRIC_ORDER.map(k => <button key={k} type="button" aria-pressed={settings.metrics.includes(k)} className={`ctrl-chip${settings.metrics.includes(k) ? ' active' : ''}`} onClick={() => flipMetric('metrics', k)}>{METRIC_LABEL[k]}</button>)}</div></div>
            <div><b>넣을 내용</b><div className="ctrl-chip-row">
              {([['showCompare', '이전 기간 대비'], ['showChannels', '매체별 성과'], ['showMonth', '이번 달 누적']] as const).map(([k, label]) => <button key={k} type="button" aria-pressed={settings[k]} className={`ctrl-chip${settings[k] ? ' active' : ''}`} onClick={() => patchSettings({ [k]: !settings[k] })}>{label}</button>)}
            </div></div>
            {settings.showChannels && <div><b>매체별로 넣을 지표</b><div className="ctrl-chip-row">{METRIC_ORDER.map(k => <button key={k} type="button" aria-pressed={settings.channelMetrics.includes(k)} className={`ctrl-chip${settings.channelMetrics.includes(k) ? ' active' : ''}`} onClick={() => flipMetric('channelMetrics', k)}>{METRIC_LABEL[k]}</button>)}</div></div>}
            </>}
            {channels.length > 1 && <div><b>보고할 매체 <small>빼면 합계에서도 빠져요</small></b><div className="ctrl-chip-row">{channels.map(c => { const on = !settings.hiddenChannels.includes(c); return <button key={c} type="button" aria-pressed={on} className={`ctrl-chip${on ? ' active' : ''}`} onClick={() => flipChannel(c)}>{channelLabel(c)}</button>; })}</div></div>}
            {!settings.useTemplate && <><label className="daily-kakao-field">첫인사 <small>{'{광고주}, {날짜}는 자동으로 바뀌어요'}</small><textarea rows={2} maxLength={500} value={settings.greeting} onChange={e => patchSettings({ greeting: e.target.value })}/></label>
            <label className="daily-kakao-field">끝인사<textarea rows={2} maxLength={500} value={settings.closing} onChange={e => patchSettings({ closing: e.target.value })}/></label></>}
          </div>
        </ControlPanel>}
      </div>
    </div>
  </div>;
}
