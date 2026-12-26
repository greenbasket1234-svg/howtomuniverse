import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import {
  AUDIT_ACTION_LABEL, EMPLOYMENT_LABEL, UNIT_ROLE_LABEL, UNIT_STATUS_LABEL, clearHubMeCache, hubApi,
  type AuditEvent, type BusinessUnit, type Department, type EmploymentStatus, type HubMember, type HubOrg, type LegalEntity, type UnitRole, type UnitStatus,
} from './hubApi';

const errorText = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const kst = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '');

/**
 * 설정 > 회사·팀원·권한 > 조직·사업 권한 (1단계 통합 로그인·조직·권한)
 * - 서비스 연결: 콘텐츠제작소·그린바스켓 관리자가 유니버스 로그인을 쓸 준비가 됐는지(비밀값은 보이지 않음)
 * - 법인·사업: 대표 계정만 고침
 * - 부서, 직원별 사업 권한·인사 정보: 팀원 관리 권한
 * - 감사 기록: 대표·시스템 관리자
 */
export function HubOrgPage() {
  const { hasPermission, user, isAdmin } = useAuth();
  const canManage = hasPermission('admin.users.manage');
  const canAudit = Boolean(user?.isOwner) || isAdmin;
  const [org, setOrg] = useState<HubOrg | null>(null);
  const [members, setMembers] = useState<HubMember[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [o, m] = await Promise.all([hubApi.org(), hubApi.members()]);
      setOrg(o); setMembers(m.items);
    } catch (e) { setError(errorText(e, '불러오지 못했어요.')); }
  }, []);
  useEffect(() => { if (canManage) void load(); }, [canManage, load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError(''); setNotice('');
    try { await fn(); setNotice(ok); clearHubMeCache(); await load(); return true; }
    catch (e) { setError(errorText(e, '저장하지 못했어요.')); return false; }
  };

  if (!canManage) {
    return <div className="ctrl-page"><PageHeader title="조직·사업 권한" description=""/><ControlEmpty>'팀원 관리' 권한이 있는 사람만 볼 수 있어요.</ControlEmpty></div>;
  }
  return <div className="ctrl-page ad-ledger hub-org" data-no-action-modal>
    <PageHeader title="조직·사업 권한" description="유니버스 한 번 로그인으로 콘텐츠제작소·그린바스켓 관리자까지 들어가요. 직원마다 쓸 수 있는 사업을 여기서 정해요. 권한이 없는 사업은 메뉴에 보이지 않아요."/>
    {error && <div className="ctrl-form-error">{error}</div>}
    {notice && <div className="ctrl-notice">{notice}</div>}
    {!org || !members ? <ControlEmpty>불러오는 중...</ControlEmpty> : <>
      <ServicesPanel org={org}/>
      <MembersPanel org={org} members={members} run={run}/>
      <DepartmentsPanel org={org} members={members} run={run}/>
      <UnitsPanel org={org} run={run}/>
      <EntitiesPanel org={org} run={run}/>
    </>}
    {canAudit && <AuditPanel departments={org?.departments || []}/>}
  </div>;
}

type Run = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;

function ServicesPanel({ org }: { org: HubOrg }) {
  return <ControlPanel title="유니버스 로그인 연결" description="연결됨이면 그 서비스에서 '유니버스 계정으로 로그인'을 쓸 수 있어요. 준비 안 됨이면 서버 설정(비밀값)이 아직 없어요.">
    {!org.services.length ? <ControlEmpty>등록된 서비스가 없어요.</ControlEmpty> : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table">
      <thead><tr><th>서비스</th><th>상태</th><th>마지막 로그인 넘김</th><th>돌아갈 주소</th></tr></thead>
      <tbody>{org.services.map(s => <tr key={s.client_id}>
        <td>{s.name}</td>
        <td>{s.disabled_at ? <ControlStatus tone="warning">준비 안 됨</ControlStatus> : <ControlStatus tone="success">연결됨</ControlStatus>}{s.problems.length > 0 && <small className="ctrl-muted"> {s.problems.join(', ')}</small>}</td>
        <td>{kst(s.last_used_at) || '-'}</td>
        <td><small>{s.redirect_uris.join(', ')}</small></td>
      </tr>)}</tbody>
    </table></div>}
  </ControlPanel>;
}

function MembersPanel({ org, members, run }: { org: HubOrg; members: HubMember[]; run: Run }) {
  const [showLeft, setShowLeft] = useState(false);
  const units = org.units.filter(u => u.status !== 'closed');
  const depts = org.departments.filter(d => !d.archived_at);
  const list = members.filter(m => showLeft || (m.status !== 'disabled' && m.employment_status !== 'left'));
  return <ControlPanel title="직원별 사업 권한" description="체크한 사업만 그 직원에게 보여요. 퇴사로 바꾸면 계정이 사용 중지되고 유니버스·콘텐츠제작소·그린바스켓 관리자 로그인이 모두 바로 끊겨요."
    actions={<label className="ctrl-muted"><input type="checkbox" checked={showLeft} onChange={e => setShowLeft(e.target.checked)}/> 사용 중지·퇴사도 보기</label>}>
    {!list.length ? <ControlEmpty>직원 계정이 없어요.</ControlEmpty> : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide ad-ledger-table">
      <thead><tr><th>직원</th>{units.map(u => <th key={u.code}>{u.name}</th>)}<th>부서</th><th>사번</th><th>입사일</th><th>재직</th><th/></tr></thead>
      <tbody>{list.map(m => <MemberRow key={m.id} member={m} units={units} depts={depts} run={run}/>)}</tbody>
    </table></div>}
  </ControlPanel>;
}

function MemberRow({ member, units, depts, run }: { member: HubMember; units: BusinessUnit[]; depts: Department[]; run: Run }) {
  const initial = useMemo(() => Object.fromEntries(member.units.map(u => [u.code, u.role])) as Record<string, UnitRole>, [member.units]);
  const [grants, setGrants] = useState<Record<string, UnitRole>>(initial);
  const [dept, setDept] = useState(member.department_id || '');
  const [no, setNo] = useState(member.employee_no || '');
  const [hired, setHired] = useState(member.hired_on || '');
  const [emp, setEmp] = useState<EmploymentStatus>(member.employment_status);
  useEffect(() => { setGrants(initial); }, [initial]);
  const unitsDirty = JSON.stringify(Object.entries(grants).sort()) !== JSON.stringify(Object.entries(initial).sort());
  const profileDirty = dept !== (member.department_id || '') || no !== (member.employee_no || '') || hired !== (member.hired_on || '') || emp !== member.employment_status;
  const save = async () => {
    const name = member.name || member.email;
    if (emp === 'left' && member.employment_status !== 'left' && !window.confirm(`${name}님을 퇴사 처리할까요? 계정이 사용 중지되고 모든 서비스 로그인이 바로 끊겨요.`)) return;
    if (unitsDirty) {
      const ok = await run(() => hubApi.setUnits(member.id, Object.entries(grants).map(([code, role]) => ({ code, role }))), `${name}님의 사업 권한을 저장했어요.`);
      if (!ok) return;
    }
    if (profileDirty) await run(() => hubApi.setProfile(member.id, { departmentId: dept || null, employeeNo: no, hiredOn: hired, employmentStatus: emp }), `${name}님의 인사 정보를 저장했어요.`);
  };
  return <tr>
    <td><b>{member.name || '-'}</b><br/><small className="ctrl-muted">{member.email}{member.status !== 'active' ? ` · ${member.status === 'disabled' ? '사용 중지' : member.status}` : ''}</small></td>
    {units.map(u => <td key={u.code}>
      <label><input type="checkbox" checked={Boolean(grants[u.code])} onChange={e => setGrants(g => { const n = { ...g }; if (e.target.checked) n[u.code] = 'member'; else delete n[u.code]; return n; })}/></label>
      {grants[u.code] && <select value={grants[u.code]} onChange={e => setGrants(g => ({ ...g, [u.code]: e.target.value as UnitRole }))} aria-label={`${u.name} 역할`}>
        {(Object.keys(UNIT_ROLE_LABEL) as UnitRole[]).map(r => <option key={r} value={r}>{UNIT_ROLE_LABEL[r]}</option>)}
      </select>}
    </td>)}
    <td><select value={dept} onChange={e => setDept(e.target.value)} aria-label="부서"><option value="">-</option>{depts.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></td>
    <td><input value={no} onChange={e => setNo(e.target.value)} size={8} aria-label="사번"/></td>
    <td><input type="date" value={hired} onChange={e => setHired(e.target.value)} aria-label="입사일"/></td>
    <td><select value={emp} onChange={e => setEmp(e.target.value as EmploymentStatus)} aria-label="재직 상태">{(Object.keys(EMPLOYMENT_LABEL) as EmploymentStatus[]).map(s => <option key={s} value={s}>{EMPLOYMENT_LABEL[s]}</option>)}</select></td>
    <td><button type="button" className="btn primary mini" disabled={!unitsDirty && !profileDirty} onClick={() => void save()}>저장</button></td>
  </tr>;
}

function DepartmentsPanel({ org, members, run }: { org: HubOrg; members: HubMember[]; run: Run }) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const active = org.departments.filter(d => !d.archived_at);
  const nameOf = (id: string | null) => org.departments.find(d => d.id === id)?.name || '';
  const staff = members.filter(m => m.status === 'active');
  return <ControlPanel title="부서" description="부서를 만들고 부서장을 정해요. 직원의 부서는 위 표에서 골라요. 지우지 않고 '숨기기'로 정리해요.">
    {!org.departments.length ? <ControlEmpty>아직 부서가 없어요.</ControlEmpty> : <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table">
      <thead><tr><th>부서</th><th>상위 부서</th><th>부서장</th><th>인원</th><th/></tr></thead>
      <tbody>{org.departments.map(d => <tr key={d.id} className={d.archived_at ? 'is-muted' : ''}>
        <td>{d.name}{d.archived_at && <small className="ctrl-muted"> (숨김)</small>}</td>
        <td>{nameOf(d.parent_id) || '-'}</td>
        <td><select value={d.head_user_id || ''} onChange={e => void run(() => hubApi.updateDepartment(d.id, { headUserId: e.target.value || null }), `${d.name} 부서장을 저장했어요.`)} aria-label="부서장">
          <option value="">-</option>{staff.map(m => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
        </select></td>
        <td>{d.member_count}</td>
        <td>
          <button type="button" className="btn secondary mini" onClick={() => { const n = window.prompt('새 부서 이름', d.name); if (n && n.trim() && n.trim() !== d.name) void run(() => hubApi.updateDepartment(d.id, { name: n.trim() }), '부서 이름을 바꿨어요.'); }}>이름 바꾸기</button>{' '}
          <button type="button" className="btn secondary mini" onClick={() => void run(() => hubApi.updateDepartment(d.id, { archived: !d.archived_at }), d.archived_at ? '부서를 다시 보이게 했어요.' : '부서를 숨겼어요.')}>{d.archived_at ? '다시 보이기' : '숨기기'}</button>
        </td>
      </tr>)}</tbody>
    </table></div>}
    <div className="ctrl-action-line">
      <input value={name} onChange={e => setName(e.target.value)} placeholder="새 부서 이름" aria-label="새 부서 이름"/>
      <select value={parent} onChange={e => setParent(e.target.value)} aria-label="상위 부서"><option value="">상위 부서 없음</option>{active.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      <button type="button" className="btn primary" disabled={!name.trim()} onClick={() => void run(() => hubApi.createDepartment({ name: name.trim(), parentId: parent || null }), `${name.trim()} 부서를 만들었어요.`).then(ok => { if (ok) { setName(''); setParent(''); } })}>부서 만들기</button>
    </div>
  </ControlPanel>;
}

function UnitsPanel({ org, run }: { org: HubOrg; run: Run }) {
  const entityName = (id: string | null) => org.entities.find(e => e.id === id)?.name || '정해지지 않음';
  return <ControlPanel title="사업" description={org.canEditStructure ? '사업마다 법인과 상태를 정해요. 중지한 사업은 다른 서비스 로그인 넘김이 막혀요.' : '사업 설정은 대표 계정만 바꿀 수 있어요.'}>
    <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table">
      <thead><tr><th>사업</th><th>법인</th><th>상태</th><th>주소</th><th>권한 있는 직원</th></tr></thead>
      <tbody>{org.units.map(u => <tr key={u.code}>
        <td>{u.name} <small className="ctrl-muted">{u.code}</small></td>
        <td>{org.canEditStructure
          ? <select value={u.legal_entity_id || ''} onChange={e => void run(() => hubApi.updateUnit(u.code, { legalEntityId: e.target.value || null }), `${u.name}의 법인을 저장했어요.`)} aria-label="법인">
            <option value="">정해지지 않음</option>{org.entities.map(en => <option key={en.id} value={en.id}>{en.name}</option>)}
          </select>
          : entityName(u.legal_entity_id)}</td>
        <td>{org.canEditStructure && u.code !== 'ad'
          ? <select value={u.status} onChange={e => void run(() => hubApi.updateUnit(u.code, { status: e.target.value as UnitStatus }), `${u.name} 상태를 저장했어요.`)} aria-label="상태">
            {(Object.keys(UNIT_STATUS_LABEL) as UnitStatus[]).map(s => <option key={s} value={s}>{UNIT_STATUS_LABEL[s]}</option>)}
          </select>
          : UNIT_STATUS_LABEL[u.status]}</td>
        <td><small>{u.service_url || '-'}</small>{org.canEditStructure && <> <button type="button" className="btn secondary mini" onClick={() => { const v = window.prompt('서비스 주소(https://...)', u.service_url || ''); if (v !== null) void run(() => hubApi.updateUnit(u.code, { serviceUrl: v.trim() || null }), `${u.name} 주소를 저장했어요.`); }}>바꾸기</button></>}</td>
        <td>{u.member_count}명</td>
      </tr>)}</tbody>
    </table></div>
  </ControlPanel>;
}

function EntitiesPanel({ org, run }: { org: HubOrg; run: Run }) {
  return <ControlPanel title="법인" description="사업의 매출·비용은 법인별로 따로 모아요(2단계 원장부터 씀).">
    <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table">
      <thead><tr><th>법인</th><th>사업자번호</th><th>대표자</th>{org.canEditStructure && <th/>}</tr></thead>
      <tbody>{org.entities.map(e => <EntityRow key={e.id} entity={e} editable={org.canEditStructure} run={run}/>)}</tbody>
    </table></div>
  </ControlPanel>;
}
function EntityRow({ entity, editable, run }: { entity: LegalEntity; editable: boolean; run: Run }) {
  const [name, setName] = useState(entity.name);
  const [bizNo, setBizNo] = useState(entity.biz_no || '');
  const [ceo, setCeo] = useState(entity.ceo_name || '');
  if (!editable) return <tr><td>{entity.name}</td><td>{entity.biz_no || '-'}</td><td>{entity.ceo_name || '-'}</td></tr>;
  const dirty = name !== entity.name || bizNo !== (entity.biz_no || '') || ceo !== (entity.ceo_name || '');
  return <tr>
    <td><input value={name} onChange={e => setName(e.target.value)} aria-label="법인 이름"/></td>
    <td><input value={bizNo} onChange={e => setBizNo(e.target.value)} placeholder="000-00-00000" aria-label="사업자번호"/></td>
    <td><input value={ceo} onChange={e => setCeo(e.target.value)} aria-label="대표자"/></td>
    <td><button type="button" className="btn primary mini" disabled={!dirty || !name.trim()} onClick={() => void run(() => hubApi.updateEntity(entity.id, { name: name.trim(), bizNo, ceoName: ceo }), `${name.trim()} 정보를 저장했어요.`)}>저장</button></td>
  </tr>;
}

/** 감사 기록의 '대상' 칸: 이름이 남아 있으면 이름, 예전 부서 기록은 지금 부서 이름으로, 대표 계정은 '대표'로 보여 줍니다. */
export function auditTargetLabel(a: Pick<AuditEvent, 'target_type' | 'target_id' | 'meta'>, departments: Array<{ id: string; name: string }>): string {
  const named = a.meta?.name || a.meta?.targetName;
  if (named) return String(named);
  if (a.target_type === 'department' && a.target_id) return departments.find(d => d.id === a.target_id)?.name || '(지운 부서)';
  if (a.target_id === 'owner') return '대표(비상 계정)';
  return a.target_id || '-';
}

function AuditPanel({ departments }: { departments: Array<{ id: string; name: string }> }) {
  const [items, setItems] = useState<AuditEvent[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async (before = '') => {
    setError('');
    try {
      const r = await hubApi.audit(before, action);
      setItems(prev => (before && prev ? [...prev, ...r.items] : r.items)); setNext(r.items.length >= 100 ? r.nextBefore : null);
    } catch (e) { setError(errorText(e, '감사 기록을 불러오지 못했어요.')); }
  }, [action]);
  useEffect(() => { void load(); }, [load]);
  return <ControlPanel title="감사 기록" description="로그인, 다른 서비스 로그인 넘김, 계정 상태·권한·사업 권한·조직 변경이 남아요. 이 기록은 아무도 고치거나 지울 수 없어요."
    actions={<select value={action} onChange={e => setAction(e.target.value)} aria-label="종류">
      <option value="">전체</option>{Object.entries(AUDIT_ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>}>
    {error && <div className="ctrl-form-error">{error}</div>}
    {!items ? <ControlEmpty>불러오는 중...</ControlEmpty> : !items.length ? <ControlEmpty>기록이 없어요.</ControlEmpty> : <>
      <div className="ctrl-table-wrap" data-no-universal-filter><table className="ctrl-table wide">
        <thead><tr><th>시각</th><th>종류</th><th>처리한 사람</th><th>대상</th><th>사업</th><th>IP</th></tr></thead>
        <tbody>{items.map(a => <tr key={a.id}>
          <td>{kst(a.at)}</td>
          <td>{AUDIT_ACTION_LABEL[a.action] || a.action}</td>
          <td>{a.actor_name || (a.actor_key === 'owner' ? '대표(비상 계정)' : a.actor_key) || '-'}</td>
          <td><small>{auditTargetLabel(a, departments)}</small></td>
          <td>{a.unit_code || '-'}</td>
          <td><small>{a.ip || '-'}</small></td>
        </tr>)}</tbody>
      </table></div>
      {next && <div className="ctrl-action-line"><button type="button" className="btn secondary" onClick={() => void load(next)}>더 보기</button></div>}
    </>}
  </ControlPanel>;
}
