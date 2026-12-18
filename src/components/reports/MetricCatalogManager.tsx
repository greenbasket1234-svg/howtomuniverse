// 보고서 관리 > 3. 양식 설정 > '지표·매체 관리' 창.
// 예전 설정 > 지표 설정 > 세부 운영 지표 표시에 있던 기능 중 실제로 보고서에 쓰이던 세 가지
// (기본 지표 이름 바꾸기, 직접 만든 지표, 직접 추가한 매체)만 옮겨 왔습니다.
// 값은 회사 공통으로 서버에 저장돼 모든 직원이 같은 목록을 봅니다.
import { useEffect, useState } from 'react';
import { PencilLine, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { METRIC_LABELS, RAW_METRICS } from '../../features/reports/reportCore';
import type { CustomMetricDefinition, ReportMetricCatalog } from '../../utils/metricCatalog';
import { toastSaved, toastSaveError } from '../../utils/saveToast';

const BASE_PLATFORM_LIST = ['메타', '네이버', '구글', '구글 SA', '당근', '틱톡', '카카오키워드', '카카오모먼트', 'GFA', '모비온', 'ADN', 'YouTube AD', '카페24', '스마트스토어'];
const EMPTY_METRIC: CustomMetricDefinition = { id: '', name: '', formula: '', unit: '원', description: '', direction: 'up', aggregationType: 'ratio' };

type Props = {
  catalog: ReportMetricCatalog;
  canEdit: boolean;
  onSave: (next: ReportMetricCatalog) => Promise<unknown>;
  onClose: () => void;
};

export function MetricCatalogManager({ catalog, canEdit, onSave, onClose }: Props) {
  const [tab, setTab] = useState<'metrics' | 'platforms'>('metrics');
  const [saving, setSaving] = useState(false);
  const [editingLabel, setEditingLabel] = useState<{ key: string; value: string } | null>(null);
  const [metricForm, setMetricForm] = useState<CustomMetricDefinition | null>(null);
  const [newPlatform, setNewPlatform] = useState('');
  const [editingPlatform, setEditingPlatform] = useState<{ original: string; value: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const persist = async (next: ReportMetricCatalog, message: string) => {
    setSaving(true);
    try { await onSave(next); toastSaved(message); return true; }
    catch (error) { toastSaveError(error, '저장하지 못했어요.'); return false; }
    finally { setSaving(false); }
  };

  // ── 기본 지표 이름 ──
  const saveLabel = async () => {
    if (!editingLabel) return;
    const value = editingLabel.value.trim();
    if (!value || value === (catalog.labelOverrides[editingLabel.key] ?? METRIC_LABELS[editingLabel.key as keyof typeof METRIC_LABELS])) { setEditingLabel(null); return; }
    if (await persist({ ...catalog, labelOverrides: { ...catalog.labelOverrides, [editingLabel.key]: value } }, '지표 이름을 바꿨어요.')) setEditingLabel(null);
  };
  const resetLabel = (key: string) => {
    const next = { ...catalog.labelOverrides };
    delete next[key];
    void persist({ ...catalog, labelOverrides: next }, '원래 이름으로 되돌렸어요.');
  };

  // ── 직접 만든 지표 ──
  const saveMetric = async () => {
    if (!metricForm) return;
    const name = metricForm.name.trim(), formula = metricForm.formula.trim();
    if (!name || !formula) { window.alert('지표 이름과 수식을 입력해 주세요.'); return; }
    // 수식에 계산할 수 없는 변수가 섞이면 결과가 늘 0으로 나와 원인을 알기 어려워서 저장 전에 막습니다.
    const unknown = Array.from(new Set((formula.match(/[a-zA-Z_][a-zA-Z0-9_]*/g) ?? []).filter(t => !(RAW_METRICS as readonly string[]).includes(t))));
    if (unknown.length) { window.alert(`수식에 쓸 수 없는 변수가 있어요: ${unknown.join(', ')}\n\n쓸 수 있는 변수: ${RAW_METRICS.join(', ')}`); return; }
    if (!/^[a-zA-Z0-9_+\-*/().\s]+$/.test(formula)) { window.alert('수식에는 변수, 숫자, + - * / ( )만 쓸 수 있어요.'); return; }
    const item = { ...metricForm, id: metricForm.id || `custom-${Date.now()}`, name, formula };
    const list = metricForm.id ? catalog.customMetrics.map(m => m.id === metricForm.id ? item : m) : [...catalog.customMetrics, item];
    if (await persist({ ...catalog, customMetrics: list }, '지표를 저장했어요.')) setMetricForm(null);
  };
  const deleteMetric = (metric: CustomMetricDefinition) => {
    if (!window.confirm(`"${metric.name}" 지표를 지울까요? 이 지표를 고른 보고서 양식에서도 빠져요.`)) return;
    void persist({ ...catalog, customMetrics: catalog.customMetrics.filter(m => m.id !== metric.id) }, '지표를 지웠어요.');
  };

  // ── 직접 추가한 매체 ──
  const allPlatforms = [...BASE_PLATFORM_LIST, ...catalog.platforms];
  const addPlatform = async () => {
    const name = newPlatform.trim();
    if (!name) return;
    if (allPlatforms.includes(name)) { window.alert('이미 있는 매체예요.'); return; }
    if (await persist({ ...catalog, platforms: [...catalog.platforms, name] }, '매체를 추가했어요.')) setNewPlatform('');
  };
  const renamePlatform = async () => {
    if (!editingPlatform) return;
    const value = editingPlatform.value.trim();
    if (!value || value === editingPlatform.original) { setEditingPlatform(null); return; }
    if (allPlatforms.includes(value)) { window.alert('이미 있는 매체예요.'); return; }
    if (await persist({ ...catalog, platforms: catalog.platforms.map(p => p === editingPlatform.original ? value : p) }, '매체 이름을 바꿨어요.')) setEditingPlatform(null);
  };
  const deletePlatform = (name: string) => {
    if (!window.confirm(`"${name}" 매체를 목록에서 지울까요? 이미 보고서에 들어간 데이터는 남아 있어요.`)) return;
    void persist({ ...catalog, platforms: catalog.platforms.filter(p => p !== name) }, '매체를 지웠어요.');
  };

  const metricKeys = Object.keys(METRIC_LABELS) as (keyof typeof METRIC_LABELS)[];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide metric-catalog-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h3>지표·매체 관리</h3>
            <p>{canEdit ? '여기서 바꾼 내용은 회사 모든 직원의 보고서 관리에 똑같이 보여요.' : '회사에서 정한 지표·매체 목록이에요. 바꾸려면 담당 매니저에게 요청해 주세요.'}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="닫기"><X size={18} /></button>
        </div>
        <div className="settings-segmented" style={{ marginBottom: 12 }}>
          <button className={tab === 'metrics' ? 'active' : ''} onClick={() => setTab('metrics')}>지표</button>
          <button className={tab === 'platforms' ? 'active' : ''} onClick={() => setTab('platforms')}>매체</button>
        </div>

        {tab === 'metrics' && <>
          <div className="metric-catalog-head">
            <span className="muted">기본 지표 이름을 바꾸거나, 기본 지표로 계산하는 새 지표를 만들어요.</span>
            {canEdit && <button className="btn secondary" disabled={saving} onClick={() => setMetricForm({ ...EMPTY_METRIC })}><Plus size={14} /> 지표 만들기</button>}
          </div>
          <div className="table-scroll"><table className="ops-table">
            <thead><tr><th>지표 이름</th><th>수식·키</th><th>구분</th>{canEdit && <th></th>}</tr></thead>
            <tbody>
              {metricKeys.map(key => {
                const current = catalog.labelOverrides[key] ?? METRIC_LABELS[key];
                const editing = editingLabel?.key === key;
                return <tr key={key}>
                  <td>{editing
                    ? <input autoFocus value={editingLabel!.value} onChange={e => setEditingLabel({ key, value: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void saveLabel(); }} />
                    : <>{current}{catalog.labelOverrides[key] && <small className="muted" style={{ marginLeft: 6 }}>(원래 {METRIC_LABELS[key]})</small>}</>}</td>
                  <td><code>{key}</code></td>
                  <td>기본</td>
                  {canEdit && <td className="metric-catalog-actions">
                    {editing
                      ? <button className="icon-btn" title="저장" disabled={saving} onClick={() => void saveLabel()}><Save size={15} /></button>
                      : <button className="icon-btn" title="이름 바꾸기" onClick={() => setEditingLabel({ key, value: current })}><PencilLine size={15} /></button>}
                    {catalog.labelOverrides[key] && <button className="icon-btn" title="원래 이름으로" disabled={saving} onClick={() => resetLabel(key)}><RotateCcw size={15} /></button>}
                  </td>}
                </tr>;
              })}
              {catalog.customMetrics.map(metric => <tr key={metric.id}>
                <td><b>{metric.name}</b>{metric.description && <small className="muted" style={{ display: 'block' }}>{metric.description}</small>}</td>
                <td><code>{metric.formula}</code>{metric.unit && <small className="muted"> {metric.unit}</small>}</td>
                <td>직접 만듦</td>
                {canEdit && <td className="metric-catalog-actions">
                  <button className="icon-btn" title="고치기" onClick={() => setMetricForm({ ...metric })}><PencilLine size={15} /></button>
                  <button className="icon-btn danger" title="지우기" disabled={saving} onClick={() => deleteMetric(metric)}><Trash2 size={15} /></button>
                </td>}
              </tr>)}
            </tbody>
          </table></div>
        </>}

        {tab === 'platforms' && <>
          <p className="muted" style={{ marginTop: 0 }}>보고서 양식의 '매체 표시'와 광고 운영 일정에서 고를 수 있는 매체예요. 기본 매체는 지울 수 없어요.</p>
          <div className="table-scroll"><table className="ops-table">
            <thead><tr><th>매체</th><th>구분</th>{canEdit && <th></th>}</tr></thead>
            <tbody>
              {BASE_PLATFORM_LIST.map(name => <tr key={name}><td>{name}</td><td>기본</td>{canEdit && <td></td>}</tr>)}
              {catalog.platforms.map(name => {
                const editing = editingPlatform?.original === name;
                return <tr key={name}>
                  <td>{editing
                    ? <input autoFocus value={editingPlatform!.value} onChange={e => setEditingPlatform({ original: name, value: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void renamePlatform(); }} />
                    : name}</td>
                  <td>직접 추가</td>
                  {canEdit && <td className="metric-catalog-actions">
                    {editing
                      ? <button className="icon-btn" title="저장" disabled={saving} onClick={() => void renamePlatform()}><Save size={15} /></button>
                      : <button className="icon-btn" title="이름 바꾸기" onClick={() => setEditingPlatform({ original: name, value: name })}><PencilLine size={15} /></button>}
                    <button className="icon-btn danger" title="지우기" disabled={saving} onClick={() => deletePlatform(name)}><Trash2 size={15} /></button>
                  </td>}
                </tr>;
              })}
            </tbody>
          </table></div>
          {canEdit && <div className="metric-catalog-add">
            <input value={newPlatform} onChange={e => setNewPlatform(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void addPlatform(); }} placeholder="새 매체 이름 (예: 오늘의집)" />
            <button className="btn secondary" disabled={saving} onClick={() => void addPlatform()}><Plus size={14} /> 매체 추가</button>
          </div>}
        </>}

        {metricForm && <div className="modal-backdrop" onClick={() => setMetricForm(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <div><h3>{metricForm.id ? '지표 고치기' : '지표 만들기'}</h3><p>쓸 수 있는 변수: {RAW_METRICS.join(', ')}</p></div>
              <button className="icon-btn" onClick={() => setMetricForm(null)} aria-label="닫기"><X size={18} /></button>
            </div>
            <div className="form-grid">
              <label className="field-label">지표 이름<input value={metricForm.name} onChange={e => setMetricForm({ ...metricForm, name: e.target.value })} placeholder="예: 결제 전환율" /></label>
              <label className="field-label">단위<select value={metricForm.unit} onChange={e => setMetricForm({ ...metricForm, unit: e.target.value })}><option>원</option><option>%</option><option>건</option><option>회</option><option>배</option><option>기타</option></select></label>
            </div>
            <label className="field-label">수식<input value={metricForm.formula} onChange={e => setMetricForm({ ...metricForm, formula: e.target.value })} placeholder="예: payments / clicks * 100" /></label>
            <label className="field-label">좋고 나쁨<select value={metricForm.direction ?? 'up'} onChange={e => setMetricForm({ ...metricForm, direction: e.target.value as 'up' | 'down' | 'neutral' })}><option value="up">높을수록 좋음</option><option value="down">낮을수록 좋음 (예: 환불률)</option><option value="neutral">색 표시 안 함</option></select></label>
            <label className="field-label">기간 합치는 방법<select value={metricForm.aggregationType ?? 'ratio'} onChange={e => setMetricForm({ ...metricForm, aggregationType: e.target.value as 'sum' | 'ratio' | 'average' | 'last' })}><option value="ratio">비율 — 기간 합계로 다시 계산 (전환율 등)</option><option value="sum">합계 — 날짜별 값을 더함 (금액·건수)</option><option value="average">평균 — 날짜별 값의 평균</option><option value="last">마지막 값</option></select></label>
            <label className="field-label">설명<textarea value={metricForm.description} onChange={e => setMetricForm({ ...metricForm, description: e.target.value })} placeholder="무엇을 보려는 지표인지 적어 두세요" /></label>
            <div className="modal-actions">
              <button className="btn secondary" onClick={() => setMetricForm(null)}>취소</button>
              <button className="btn primary" disabled={saving} onClick={() => void saveMetric()}><Save size={15} /> 저장</button>
            </div>
          </div>
        </div>}
      </div>
    </div>
  );
}
