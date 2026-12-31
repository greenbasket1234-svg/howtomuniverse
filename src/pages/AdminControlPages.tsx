import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Download, Plus, Save, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { loadAssets } from '../utils/assetStore';
import { automationApi } from '../automation/automationApi';
import { ROLE_CONTROLLED_FEATURES, ROLE_OPEN_FEATURES, roleFeatureStatus, type FeatureRow } from '../control/roleFeatureAccess';
import { BackendBadge, ControlEmpty, ControlKpi, ControlPanel, ControlStatus, DemoBadge } from '../control/ControlUi';
import { apiFetch } from '../hooks/useApi';
import {
  exportFrontendBackup,
  importFrontendBackup,
  loadAuditEvents,
  loadControlUiSettings,
  loadControlUsers,
  loadFeatureFlags,
  loadMenuVisibility,
  loadNotices,
  loadOrganization,
  patchFeatureFlag,
  saveControlUiSettings,
  saveFeatureFlags,
  saveMenuVisibility,
  upsertNotice,
} from '../control/controlStore';
import type { FeatureFlagState } from '../control/controlTypes';
import { isMainMenuVisible, UNIVERSE_MAIN_MENU_LABELS } from '../data/universeMenu';
import { teamApi, type AppRole } from '../control/teamApi';
import { TeamMembersPanel } from '../control/TeamMembersPanel';
import { subscriptionApi, type SubscriptionPlanRow } from '../utils/subscriptionApi';
import { ChangelogPanel } from './ChangelogPanel';
import { AiKeysPanel, AiUsageByAdvertiserPanel } from '../control/AiKeysPanel';
import type { AiKeysList } from '../utils/aiKeysApi';
import { runSave, toastSaved, toastSaveError } from '../utils/saveToast';

const ADMIN_SECTIONS = [
  ['users','사용자 관리'],['advertisers','광고주 관리'],['roles','권한 묶음 관리'],['feature-permissions','기능별 이용 권한'],['plans','구독 상품 관리'],
  ['payments','결제 내역'],['ai-usage','AI 사용량'],['storage','저장 공간 사용량'],['executions','작업 실행 기록'],['security','접속 보안 기록'],
  ['notices','공지사항'],['menu','메뉴 관리'],['feature-flags','기능 공개 설정'],['backup','데이터 백업'],['system','시스템 설정'],['changelog','업데이트 기록'],
] as const;
type AdminSectionKey=typeof ADMIN_SECTIONS[number][0];
function useRevision(){const [v,setV]=useState(0);useEffect(()=>{const f=()=>setV(x=>x+1);['howtom:control-changed','howtom:audit-changed','howtom:subscriptions-changed','howtom:usage-changed','howtom-automation-updated'].forEach(n=>window.addEventListener(n,f as EventListener));return()=>['howtom:control-changed','howtom:audit-changed','howtom:subscriptions-changed','howtom:usage-changed','howtom-automation-updated'].forEach(n=>window.removeEventListener(n,f as EventListener))},[]);return v}
function bytes(v:number){if(v<1024)return `${v} B`;if(v<1024**2)return `${(v/1024).toFixed(1)} KB`;if(v<1024**3)return `${(v/1024**2).toFixed(1)} MB`;return `${(v/1024**3).toFixed(2)} GB`}
function money(v?:number){return v==null?'-':`${Math.round(v).toLocaleString()}원`}

export function AdminControlDashboardPage(){
  useRevision();const users=loadControlUsers();const [advertisers]=useAdvertisers();const assets=loadAssets(true);const audits=loadAuditEvents();
  const [subCount,setSubCount]=useState<number|null>(null);const [usageCount,setUsageCount]=useState<number|null>(null);
  const [jobCount,setJobCount]=useState<number|null>(null);const [failedCount,setFailedCount]=useState<number|null>(null);
  useEffect(()=>{ subscriptionApi.listAllSubscriptions().then(rows=>setSubCount(rows.length)).catch(()=>setSubCount(0)); subscriptionApi.listUsage().then(rows=>setUsageCount(rows.length)).catch(()=>setUsageCount(0));
    automationApi.rules.list().then(rows=>setJobCount(rows.length)).catch(()=>setJobCount(0));
    automationApi.runs.list().then(rows=>setFailedCount(rows.filter(r=>r.status==='failed').length)).catch(()=>setFailedCount(0)); },[]);
  return <div className="ctrl-page"><PageHeader title="관리자 대시보드" description="HOWTOM 서비스의 사용자·광고주·구독·AI·자동화·저장공간·보안 상태를 관리합니다."/><div className="ctrl-toolbar"><DemoBadge/><BackendBadge/><span className="ctrl-muted">현재 수치는 프론트 저장 데이터 기준이며 실제 회원·결제·서버 세션 통계가 아닙니다.</span></div><div className="ctrl-kpi-grid admin"><ControlKpi label="프론트 사용자" value={`${users.length}명`}/><ControlKpi label="광고주" value={`${advertisers.length}곳`}/><ControlKpi label="구독 설정" value={subCount==null?'확인 중':`${subCount}건`} sub="결제 미연동"/><ControlKpi label="AI/콘텐츠 사용 이벤트" value={usageCount==null?'확인 중':`${usageCount}건`}/><ControlKpi label="자동화 규칙" value={jobCount==null?'확인 중':`${jobCount}개`}/><ControlKpi label="자동화 실패 기록" value={failedCount==null?'확인 중':`${failedCount}건`}/><ControlKpi label="자산" value={`${assets.length}개`}/><ControlKpi label="감사 이벤트" value={`${audits.length}건`}/></div><div className="ctrl-admin-grid">{ADMIN_SECTIONS.map(([key,label])=><Link key={key} className="card ctrl-admin-card" to={`/admin/${key}`}><strong>{label}</strong><span>{adminDescription(key)}</span><em>관리 →</em></Link>)}</div></div>
}
function adminDescription(key:AdminSectionKey){const map:Record<AdminSectionKey,string>={users:'팀원 초대, 역할·담당 광고주 범위, 사용 중지를 관리합니다.',advertisers:'서비스 이용 광고주 현황을 확인합니다.',roles:'역할별 권한 묶음을 편집합니다.','feature-permissions':'기능을 역할 기준으로 비교합니다.',plans:'상품과 entitlement 설계안을 관리합니다.',payments:'PG 연결 후 결제·환불을 조회합니다.','ai-usage':'광고주·기능별 사용량과 원가 기록을 확인합니다.',storage:'자산과 브라우저 저장량을 확인합니다.',executions:'전체 자동화 실행 기록을 조회합니다.',security:'로그인·매체 연동·관리 변경 기록을 최신순으로 확인합니다.',notices:'내부/광고주 공지사항을 관리합니다.',menu:'메뉴 노출 정책을 관리합니다.','feature-flags':'Internal·Beta·Public 공개 단계를 관리합니다.',backup:'프론트 데이터를 백업·복원합니다.',system:'서비스 공통 운영값을 관리합니다.',changelog:'기능 추가·변경 내역을 날짜별로 확인합니다.'};return map[key]}

export function AdminControlPage(){
  useRevision();const {isAdmin}=useAuth();const {sectionKey}=useParams<{sectionKey:AdminSectionKey}>();const meta=ADMIN_SECTIONS.find(x=>x[0]===sectionKey);if(!meta)return <Navigate to={isAdmin?'/admin':'/settings'} replace/>;return <div className="ctrl-page">{isAdmin&&<div className="ctrl-back-row"><Link to="/admin">← 관리자 대시보드</Link></div>}<PageHeader title={meta[1]} description={adminDescription(meta[0])}/>{renderAdmin(meta[0])}</div>
}
function renderAdmin(key:AdminSectionKey){
  if(key==='users')return <Navigate to="/settings/control/team" replace/>;if(key==='advertisers')return <AdvertisersAdmin/>;if(key==='roles')return <RolesAdmin/>;if(key==='feature-permissions')return <FeaturePermissionAdmin/>;if(key==='plans')return <PlansAdmin/>;if(key==='payments')return <PaymentsAdmin/>;if(key==='ai-usage')return <AiUsageAdmin/>;if(key==='storage')return <StorageAdmin/>;if(key==='executions')return <ExecutionsAdmin/>;if(key==='security')return <SecurityAdmin/>;if(key==='notices')return <NoticesAdmin/>;if(key==='menu')return <MenuAdmin/>;if(key==='feature-flags')return <FlagsAdmin/>;if(key==='backup')return <BackupAdmin/>;if(key==='changelog')return <ChangelogPanel/>;return <SystemAdmin/>;
}

// 사용자 관리는 설정 > 회사·팀원·권한 > 팀원 관리로 합쳤습니다(같은 화면을 그대로 씁니다).
function UsersAdmin(){ return <TeamMembersPanel/>; }

// 권한 묶음·기능별 이용 권한 화면이 쓰는 역할 목록.
function useTeamData(){
  const [roles,setRoles]=useState<AppRole[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const refresh=async()=>{
    setLoading(true);setError('');
    try{ setRoles(await teamApi.listRoles()); }
    catch(e){ setError(e instanceof Error?e.message:'불러오기에 실패했습니다.'); }
    finally{ setLoading(false); }
  };
  useEffect(()=>{refresh()},[]);
  return {roles,loading,error,refresh};
}

function AdvertisersAdmin(){
  const [advertisers]=useAdvertisers();const assets=loadAssets(true);
  const [subs,setSubs]=useState<{advertiser_id:string;plan_name:string}[]>([]);
  useEffect(()=>{ subscriptionApi.listAllSubscriptions().then(setSubs).catch(()=>setSubs([])); },[]);
  return <ControlPanel title="광고주 서비스 이용 현황" description="실무 광고주 관리와 달리 구독·자산·계정 준비 상태 관점으로 확인합니다."><div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>광고주</th><th>월 예산</th><th>연결 매체</th><th>구독 설정</th><th>자산</th><th></th></tr></thead><tbody>{advertisers.map(a=>{const sub=subs.find(s=>s.advertiser_id===a.id);return <tr key={a.id}><td><b>{a.name}</b></td><td>{money(a.monthlyBudget)}</td><td>{a.links.filter(l=>l.status==='연결됨').length}개</td><td>{sub?.plan_name||'미설정'}</td><td>{assets.filter(x=>x.advertiserId===a.id).length}개</td><td><Link className="btn secondary" to={`/advertisers/dashboard?advertiser=${a.id}`}>Workspace</Link></td></tr>})}</tbody></table></div></ControlPanel>
}
function RolesAdmin(){
  const {roles,loading,error,refresh}=useTeamData();
  const [name,setName]=useState('');
  const add=async()=>{ if(!name.trim())return; await teamApi.createRole({name:name.trim(),description:'사용자 정의 역할',scope:'internal'}); setName('');refresh(); };
  return <ControlPanel title="권한 묶음" description="Role은 Permission key 묶음이며 사용자별 광고주 접근 범위와 분리됩니다.">
    {error&&<div className="ctrl-form-error">{error}</div>}
    <div className="ctrl-inline-form"><input value={name} onChange={e=>setName(e.target.value)} placeholder="새 역할명"/><button className="btn primary" onClick={add}>역할 추가</button></div>
    <div className="ctrl-role-grid">{loading?<span>불러오는 중...</span>:roles.map(r=><article className="card ctrl-role-card" key={r.id}><div><strong>{r.name}</strong><ControlStatus tone={r.scope==='internal'?'info':'neutral'}>{r.scope}</ControlStatus></div><p>{r.description}</p><small>{r.permission_keys.length}개 권한 {r.is_system?'기본 역할':''}</small></article>)}</div>
  </ControlPanel>;
}
function FeaturePermissionAdmin(){
  const {roles: allRoles,loading,error,refresh}=useTeamData();
  // 같은 이름의 역할이 중복 저장된 경우 첫 번째만 유지합니다.
  const roles = allRoles.filter((r, idx) => allRoles.findIndex(x => x.name === r.name) === idx);
  const locked=(role:AppRole)=>role.is_system&&role.name==='관리자';
  const toggle=async(role:AppRole,featureKey:string)=>{
    if(locked(role))return;
    const has=role.permission_keys.includes(featureKey);
    const next=has?role.permission_keys.filter(k=>k!==featureKey):[...role.permission_keys,featureKey];
    await teamApi.patchRole(role.id,{permissionKeys:next}); refresh();
  };
  const cell=(role:AppRole,featureKey:string)=>{
    const status=roleFeatureStatus(role,featureKey);
    if(status==='advertiser-blocked')return <span title="광고주 계정은 역할과 관계없이 쓸 수 없는 기능입니다"><ControlStatus>차단</ControlStatus></span>;
    const title=locked(role)?'관리자 역할은 여기서 수정할 수 없습니다'
      :status==='staff-default'?'전체 광고주를 담당하는 직원은 이미 쓸 수 있습니다. 누르면 일부 광고주만 담당하는 팀원에게도 열립니다'
      :'클릭해서 전환';
    return <button type="button" className="ctrl-permission-toggle" disabled={locked(role)} onClick={()=>toggle(role,featureKey)} title={title}>
      {status==='blocked'?<ControlStatus>차단</ControlStatus>:<ControlStatus tone="success">허용</ControlStatus>}
      {status==='staff-default'&&<small className="ctrl-cell-sub">전체 담당 직원만</small>}
    </button>;
  };
  const head=<thead><tr><th>기능</th>{roles.map(r=><th key={r.id}>{r.name}{locked(r)?' (수정 불가)':''}</th>)}</tr></thead>;
  const nameCell=(f:FeatureRow)=><td><b>{f.label}</b>{f.note&&<small className="ctrl-cell-sub">{f.note}</small>}</td>;
  return <>
    <ControlPanel title="역할로 허용·차단하는 기능" description="셀을 클릭하면 그 역할의 접근이 바로 바뀝니다. '관리자' 역할은 스스로 잠기는 것을 막기 위해 여기서 수정할 수 없습니다. '전체 담당 직원만'은 전체 광고주를 담당하는 직원이면 역할과 관계없이 쓸 수 있다는 뜻입니다.">
      {error&&<div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-table-wrap" data-no-universal-filter>{loading?<span>불러오는 중...</span>:<table className="ctrl-table wide">{head}<tbody>{ROLE_CONTROLLED_FEATURES.map(f=><tr key={f.featureKey}>{nameCell(f)}{roles.map(r=><td key={r.id}>{cell(r,f.featureKey)}</td>)}</tr>)}</tbody></table>}</div>
    </ControlPanel>
    <ControlPanel title="역할로 막지 않는 기능" description="팀원은 역할과 관계없이 담당 광고주 범위 안에서 모두 쓸 수 있습니다. 광고주 계정에 보이는 메뉴는 광고주 > 계약·구독에서 광고주별로 정합니다.">
      <div className="ctrl-table-wrap" data-no-universal-filter>{loading?<span>불러오는 중...</span>:<table className="ctrl-table wide">{head}<tbody>{ROLE_OPEN_FEATURES.map(f=><tr key={f.featureKey}>{nameCell(f)}{roles.map(r=><td key={r.id}>{r.scope==='advertiser'?<ControlStatus tone="info">계약·구독에 따름</ControlStatus>:<ControlStatus tone="success">허용</ControlStatus>}</td>)}</tr>)}</tbody></table>}</div>
    </ControlPanel>
  </>;
}
const PLAN_FEATURE_KEYS:{key:string;label:string}[]=[
  {key:'content.blog',label:'블로그'},{key:'content.video-script',label:'영상 대본'},{key:'content.document',label:'문서 작성'},
  {key:'content.ad-creation',label:'광고 제작'},{key:'ai.content',label:'AI 생성 크레딧'},{key:'content.blog-integration',label:'블로그 외부 연동'},
];
function usePlans(){
  const [plans,setPlans]=useState<SubscriptionPlanRow[]>([]);const [loading,setLoading]=useState(true);
  const refresh=async()=>{setLoading(true);try{setPlans(await subscriptionApi.listPlans());}finally{setLoading(false);}};
  useEffect(()=>{refresh()},[]);
  return {plans,loading,refresh};
}
function PlansAdmin(){
  const {plans,loading,refresh}=usePlans();
  const [editing,setEditing]=useState<SubscriptionPlanRow|null>(null);
  const setStatus=async(id:string,status:string)=>{await subscriptionApi.patchPlan(id,{status});refresh();};
  const newPlan=():SubscriptionPlanRow=>({id:'',name:'',description:'',monthly_price:0,vat_included:true,status:'draft',entitlements:[],created_at:''});
  const save=async(p:SubscriptionPlanRow)=>{
    if(!p.name.trim()){toastSaveError(undefined,'상품명을 입력해 주세요.');return;}
    try{
      if(p.id) await subscriptionApi.patchPlan(p.id,{name:p.name,description:p.description||undefined,monthlyPrice:p.monthly_price??undefined,entitlements:p.entitlements});
      else await subscriptionApi.createPlan({name:p.name,description:p.description||undefined,monthlyPrice:p.monthly_price??undefined,entitlements:p.entitlements});
    }catch(e){toastSaveError(e);return;}
    toastSaved('구독 상품이 저장되었습니다.');
    setEditing(null);refresh();
  };
  return <ControlPanel title="구독 상품 설계" description="여기서 만든 상품은 계약 구독 화면에서 광고주에게 실제로 적용되어 월 사용 한도를 강제합니다." actions={<button className="btn primary" onClick={()=>setEditing(newPlan())}><Plus size={14}/> 상품 추가</button>}>
    {loading?<p className="ctrl-muted">불러오는 중...</p>:<div className="ctrl-plan-grid">{plans.map(p=><article className="card ctrl-plan-card" key={p.id}><div><strong>{p.name}</strong><ControlStatus tone={p.status==='active'?'success':'warning'}>{p.status==='draft'?'설계안':p.status==='active'?'판매중':'보관'}</ControlStatus></div><b>{money(p.monthly_price||0)} / 월</b><p>{p.description||'설명 없음'}</p><small>{p.entitlements.length}개 entitlement 설정됨 · 결제 미연동</small><div className="ctrl-plan-actions"><button className="btn secondary sm" onClick={()=>setEditing(p)}>편집</button>{p.status!=='active'&&<button className="btn secondary sm" onClick={()=>setStatus(p.id,'active')}>판매중으로 전환</button>}{p.status==='active'&&<button className="btn secondary sm" onClick={()=>setStatus(p.id,'draft')}>설계안으로 되돌리기</button>}{p.status!=='archived'&&<button className="btn secondary sm" onClick={()=>setStatus(p.id,'archived')}>보관</button>}</div></article>)}</div>}
    {editing&&<PlanEditModal value={editing} onClose={()=>setEditing(null)} onSave={save}/>}
  </ControlPanel>;
}
function PlanEditModal({value,onClose,onSave}:{value:SubscriptionPlanRow;onClose:()=>void;onSave:(p:SubscriptionPlanRow)=>void}){
  const [v,setV]=useState(value);
  const setLimit=(key:string,patch:Partial<{enabled:boolean;limit?:number}>)=>{
    const rest=v.entitlements.filter(e=>e.featureKey!==key);const current=v.entitlements.find(e=>e.featureKey===key)||{featureKey:key,enabled:true};
    setV({...v,entitlements:[...rest,{...current,...patch}]});
  };
  return <div className="ctrl-modal-backdrop" onClick={onClose}><div className="card ctrl-modal" onClick={e=>e.stopPropagation()}>
    <h3>{value.id?'상품 수정':'새 상품'}</h3>
    <div className="ctrl-form-grid"><label>상품명<input value={v.name} onChange={e=>setV({...v,name:e.target.value})}/></label><label>월 요금<input type="number" value={v.monthly_price||0} onChange={e=>setV({...v,monthly_price:Number(e.target.value)})}/></label><label className="span-2">설명<input value={v.description||''} onChange={e=>setV({...v,description:e.target.value})}/></label></div>
    <label style={{display:'flex',alignItems:'center',gap:8,margin:'14px 0 0',fontWeight:700}}><input type="checkbox" checked={Boolean(v.entitlements.find(e=>e.featureKey==='automation')?.enabled)} onChange={ev=>setLimit('automation',{enabled:ev.target.checked,limit:undefined})}/>자동화 포함 = 유니버스 PRO (광고주 계정에 AI 광고 관리·카카오 메시지 CRM·경쟁사 AI 정리를 엽니다)</label>
    <label style={{display:'flex',alignItems:'center',gap:8,margin:'8px 0 0',fontWeight:700}}><input type="checkbox" checked={Boolean(v.entitlements.find(e=>e.featureKey==='clickguard')?.enabled)} onChange={ev=>setLimit('clickguard',{enabled:ev.target.checked,limit:undefined})}/>부정클릭차단 포함 (네이버·구글 의심 IP 자동 차단. 이 기능만 든 상품은 기존 구독에 더해지는 추가 상품입니다)</label>
    <b style={{display:'block',margin:'14px 0 8px'}}>기능별 월 한도(비워두면 무제한)</b>
    <div className="ctrl-form-grid">{PLAN_FEATURE_KEYS.map(f=>{const e=v.entitlements.find(x=>x.featureKey===f.key);return <label key={f.key}><span>{f.label}</span><input type="number" placeholder="무제한" value={e?.limit??''} onChange={ev=>setLimit(f.key,{enabled:true,limit:ev.target.value===''?undefined:Number(ev.target.value)})}/></label>})}</div>
    <div className="ctrl-modal-actions" style={{marginTop:16,display:'flex',justifyContent:'flex-end',gap:8}}><button className="btn secondary" onClick={onClose}>취소</button><button className="btn primary" onClick={()=>onSave(v)}>저장</button></div>
  </div></div>;
}
function PaymentsAdmin(){return <ControlPanel title="결제 내역" description="실제 거래를 가장한 샘플 결제는 표시하지 않습니다."><ControlEmpty><BackendBadge/> PG·Webhook·환불 처리가 연결되면 광고주별 결제 성공·실패·환불·갱신 내역이 이곳에 표시됩니다.</ControlEmpty></ControlPanel>}
function AiUsageAdmin(){
  const [usage,setUsage]=useState<{feature:string;quantity:number;ai_cost:number|null;provider_cost:number|null}[]>([]);
  useEffect(()=>{ subscriptionApi.listUsage().then(setUsage).catch(()=>setUsage([])); },[]);
  const byFeature=useMemo(()=>{const m=new Map<string,number>();usage.forEach(u=>m.set(u.feature,(m.get(u.feature)||0)+u.quantity));return [...m.entries()]},[usage]);
  const cost=usage.reduce((s,u)=>s+(u.ai_cost||u.provider_cost||0),0);
  const [keys,setKeys]=useState<AiKeysList|null>(null);
  const connected=keys?keys.items.filter(k=>k.connected).length:null;
  return <><div className="ctrl-kpi-grid"><ControlKpi label="사용 이벤트" value={`${usage.length}건`}/><ControlKpi label="기록된 원가" value={cost?money(cost):'실측 없음'} sub="Provider 비용이 기록된 이벤트만"/><ControlKpi label="AI 키 연결 광고주" value={connected===null?'-':`${connected}곳`} sub={keys?`키 없는 광고주는 회사 키(${keys.company.configured?(keys.company.provider==='openai'?'ChatGPT':'Claude'):'미설정'})`:undefined}/><ControlKpi label="월 한도 강제" value="실시간 강제 중"/></div><ControlPanel title="기능별 사용량"><div className="ctrl-list">{byFeature.map(([feature,q])=><div className="ctrl-list-row" key={feature}><b>{feature}</b><strong>{q.toLocaleString()}</strong></div>)}{!byFeature.length&&<ControlEmpty>AI/콘텐츠 사용 이벤트가 없습니다.</ControlEmpty>}</div></ControlPanel><AiKeysPanel onChanged={setKeys}/><AiUsageByAdvertiserPanel/></>
}
function StorageAdmin(){const assets=loadAssets(true);const fileBytes=assets.reduce((s,a)=>s+(a.fileSize||0),0);let localBytes=0;for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k)localBytes+=(k.length+(localStorage.getItem(k)?.length||0))*2}return <div className="ctrl-kpi-grid"><ControlKpi label="자산" value={`${assets.length}개`}/><ControlKpi label="자산 메타 파일크기" value={bytes(fileBytes)}/><ControlKpi label="localStorage 추정" value={bytes(localBytes)}/><ControlKpi label="R2/클라우드" value="미연동"/></div>}
function ExecutionsAdmin(){
  const [runs,setRuns]=useState<import('../automation/automationApi').AutomationRun[]>([]);
  useEffect(()=>{ automationApi.runs.list().then(setRuns).catch(()=>setRuns([])); },[]);
  return <ControlPanel title="전체 작업 실행 기록" description="AI 자동화 → 실행 기록과 같은 automation_runs 저장소를 관리자 관점에서 조회합니다."><div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>시각</th><th>작업</th><th>광고주</th><th>상태</th></tr></thead><tbody>{runs.slice(0,100).map(r=><tr key={r.id}><td>{new Date(r.started_at).toLocaleString('ko-KR')}</td><td><b>{r.rule_name||r.rule_type}</b></td><td>{r.advertiser_id||'-'}</td><td><ControlStatus tone={r.status==='success'?'success':r.status==='failed'?'danger':'warning'}>{r.status}</ControlStatus></td></tr>)}</tbody></table>{!runs.length&&<ControlEmpty>실행 기록이 없습니다.</ControlEmpty>}</div></ControlPanel>
}
type SecurityLogKind='sync'|'login'|'admin';
type SecurityLogResult='all'|'success'|'failed';
type SecurityLogItem={id:string;createdAt:string|null;action:string;label:string;advertiser:string;channel:string;target:string;detail:string;actor:string;result:'success'|'fail'};
type SecurityLogPage={items:SecurityLogItem[];nextBefore:string|null;total:number|null};
const SECURITY_LOG_TABS:[SecurityLogKind,string][]=[['sync','매체 연동·동기화'],['login','로그인'],['admin','관리 변경·작업']];
function securityTone(item:SecurityLogItem):'success'|'danger'|'neutral'{if(item.result==='fail')return 'danger';if(item.action==='channel_disconnected')return 'neutral';return 'success'}
function logTime(v:string|null){return v?new Date(v).toLocaleString('ko-KR',{year:'2-digit',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'-'}
// 접속 보안 기록: 서버 activity_logs(추가만 가능)를 종류별로 최신 20건씩 읽고, 더 보기로 이어서 읽습니다.
function SecurityAdmin(){
  const [kind,setKind]=useState<SecurityLogKind>('sync');
  const [result,setResult]=useState<SecurityLogResult>('all');
  const [items,setItems]=useState<SecurityLogItem[]>([]);
  const [nextBefore,setNextBefore]=useState<string|null>(null);
  const [total,setTotal]=useState<number|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const requestRef=useRef(0);
  const load=async(before:string|null)=>{
    const req=++requestRef.current;
    setLoading(true);setError('');
    const qs=new URLSearchParams({kind,result});if(before)qs.set('before',before);
    try{
      const page=await apiFetch<SecurityLogPage>(`/security-logs?${qs.toString()}`);
      if(req!==requestRef.current)return;
      setItems(prev=>before?[...prev,...page.items]:page.items);
      setNextBefore(page.nextBefore);
      if(!before)setTotal(page.total);
    }catch(e){if(req===requestRef.current)setError(e instanceof Error?e.message:'기록을 불러오지 못했습니다.');}
    finally{if(req===requestRef.current)setLoading(false);}
  };
  useEffect(()=>{setItems([]);setNextBefore(null);setTotal(null);void load(null);},[kind,result]);// eslint-disable-line react-hooks/exhaustive-deps
  const pickKind=(k:SecurityLogKind)=>{setKind(k);setResult('all');};
  const empty=kind==='sync'?'아직 기록된 연동·동기화 이력이 없습니다.':kind==='login'?'아직 기록된 로그인이 없습니다.':'아직 기록된 관리 변경이 없습니다.';
  return <ControlPanel title="접속 보안 기록" description="로그인 시도, 매체 연동·동기화, 관리 변경 기록을 최신순으로 확인합니다. 기록은 서버에 저장되며 수정·삭제할 수 없습니다.">
    <div className="settings-segmented security-log-tabs" role="tablist">
      {SECURITY_LOG_TABS.map(([k,label])=><button key={k} type="button" role="tab" aria-selected={kind===k} className={kind===k?'active':''} onClick={()=>pickKind(k)}>{label}</button>)}
    </div>
    {kind!=='admin'&&<div className="security-log-filters" style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap'}}>
      {(['all','success','failed'] as const).map(f=><button key={f} type="button" className={`btn secondary sm${result===f?' active':''}`} style={result===f?{background:'#2563eb',color:'#fff'}:undefined} onClick={()=>setResult(f)}>{f==='all'?'전체':f==='success'?'성공만':'실패만'}</button>)}
    </div>}
    <p className="ctrl-muted security-log-count" style={{margin:'0 0 8px',fontSize:12.5}}>
      {total==null?(loading?'불러오는 중…':''):`최근 ${items.length.toLocaleString()}건 표시 / 전체 ${total.toLocaleString()}건`}
    </p>
    <div className="ctrl-table-wrap" data-no-universal-filter>
      <table className="ctrl-table">
        {kind==='sync'&&<><thead><tr><th>시각</th><th>구분</th><th>광고주</th><th>매체</th><th>건수/오류</th></tr></thead>
          <tbody>{items.map(e=><tr key={e.id}><td>{logTime(e.createdAt)}</td><td><ControlStatus tone={securityTone(e)}>{e.label}</ControlStatus></td><td>{e.advertiser||'-'}</td><td>{e.channel||'-'}</td><td>{e.detail||'-'}</td></tr>)}
            {!loading&&!error&&!items.length&&<tr><td colSpan={5}><ControlEmpty>{empty}</ControlEmpty></td></tr>}</tbody></>}
        {kind==='login'&&<><thead><tr><th>시각</th><th>결과</th><th>계정</th><th>IP</th></tr></thead>
          <tbody>{items.map(e=><tr key={e.id}><td>{logTime(e.createdAt)}</td><td><ControlStatus tone={securityTone(e)}>{e.label}</ControlStatus></td><td>{e.target||'-'}</td><td>{e.detail||'-'}</td></tr>)}
            {!loading&&!error&&!items.length&&<tr><td colSpan={4}><ControlEmpty>{empty}</ControlEmpty></td></tr>}</tbody></>}
        {kind==='admin'&&<><thead><tr><th>시각</th><th>작업</th><th>광고주</th><th>대상·내용</th><th>처리자</th><th>결과</th></tr></thead>
          <tbody>{items.map(e=><tr key={e.id}><td>{logTime(e.createdAt)}</td><td><b>{e.label}</b></td><td>{e.advertiser||'-'}</td><td>{[e.target,e.detail].filter(Boolean).join(' · ')||'-'}</td><td>{e.actor||'-'}</td><td><ControlStatus tone={securityTone(e)}>{e.result==='fail'?'실패':'완료'}</ControlStatus></td></tr>)}
            {!loading&&!error&&!items.length&&<tr><td colSpan={6}><ControlEmpty>{empty}</ControlEmpty></td></tr>}</tbody></>}
      </table>
    </div>
    {error&&<p style={{color:'#dc2626',fontSize:13,margin:'10px 0 0'}}>{error}</p>}
    <div className="security-log-more" style={{display:'flex',justifyContent:'center',marginTop:12}}>
      {nextBefore&&<button type="button" className="btn secondary" disabled={loading} onClick={()=>void load(nextBefore)}>{loading?'불러오는 중…':'이전 기록 20건 더 보기'}</button>}
      {!nextBefore&&!loading&&items.length>0&&<span className="ctrl-muted" style={{fontSize:12.5}}>마지막 기록까지 모두 봤어요.</span>}
    </div>
  </ControlPanel>;
}
function NoticesAdmin(){const notices=loadNotices();const [title,setTitle]=useState('');const [body,setBody]=useState('');return <ControlPanel title="공지사항" description="프론트 단계에서는 공지 콘텐츠와 공개 대상을 저장합니다."><div className="ctrl-form-grid"><label>제목<input value={title} onChange={e=>setTitle(e.target.value)}/></label><label>내용<textarea rows={3} value={body} onChange={e=>setBody(e.target.value)}/></label></div><button className="btn primary" onClick={()=>{if(!title.trim())return;void runSave(()=>{upsertNotice({title:title.trim(),body:body.trim(),audience:'internal',status:'published'});setTitle('');setBody('')},'공지를 등록했습니다.')}}>공지 등록</button><div className="ctrl-list">{notices.map(n=><div className="ctrl-list-row" key={n.noticeId}><div><b>{n.title}</b><small>{n.audience} · {new Date(n.createdAt).toLocaleDateString('ko-KR')}</small></div><ControlStatus tone={n.status==='published'?'success':'neutral'}>{n.status}</ControlStatus></div>)}{!notices.length&&<ControlEmpty>등록된 공지가 없습니다.</ControlEmpty>}</div></ControlPanel>}
function MenuAdmin(){const visibility=loadMenuVisibility();const menu=[...UNIVERSE_MAIN_MENU_LABELS];const [state,setState]=useState<Record<string,boolean>>(()=>Object.fromEntries(menu.map(m=>[m,isMainMenuVisible(visibility,m)])));return <ControlPanel title="메뉴 노출" description="저장하면 사이드바에 실제로 반영됩니다(라우트 자체는 지우지 않아 주소를 직접 입력하면 화면은 계속 열립니다). 진짜 접근 차단은 서버 전환 시 권한 엔진과 결합해서 처리합니다."><div className="ctrl-toggle-list">{menu.map(m=><label key={m}><input type="checkbox" checked={state[m]} onChange={e=>setState({...state,[m]:e.target.checked})}/><span><b>{m}</b><small>{m==='설정'?'메인 메뉴 마지막 유지':'메인 메뉴'}</small></span></label>)}</div><button className="btn primary" onClick={()=>void runSave(()=>saveMenuVisibility(state),'메뉴 노출 설정이 저장되었습니다.')}><Save size={14}/> 저장</button></ControlPanel>}
function FlagsAdmin(){const flags=loadFeatureFlags();return <ControlPanel title="기능 공개 설정" description="Internal → Beta → Public 단계를 관리하며 Disabled 기능은 노출/사용 대상에서 제외할 수 있습니다."><div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>기능</th><th>featureKey</th><th>공개 단계</th></tr></thead><tbody>{flags.map(f=><tr key={f.featureKey}><td><b>{f.label}</b></td><td>{f.featureKey}</td><td><select value={f.state} onChange={e=>patchFeatureFlag(f.featureKey,{state:e.target.value as FeatureFlagState})}>{['disabled','internal','beta','public'].map(s=><option key={s}>{s}</option>)}</select></td></tr>)}</tbody></table></div></ControlPanel>}
function BackupAdmin(){const inputRef=useRef<HTMLInputElement|null>(null);const download=()=>{const data=exportFrontendBackup();const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`HOWTOM_Universe_Frontend_Backup_${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(url)};const restore=async(file?:File)=>{if(!file)return;const text=await file.text();const data=JSON.parse(text);if(!confirm('현재 브라우저 저장값을 백업 파일 값으로 덮어쓸 수 있습니다. 복원할까요?'))return;importFrontendBackup(data);location.reload()};return <ControlPanel title="프론트엔드 데이터 백업" description="localStorage 기반 Ver.1 백업입니다. 정식 SaaS에서는 DB Snapshot·Object Storage·Retention 정책으로 전환합니다."><div className="ctrl-backup-actions"><button className="btn primary" onClick={download}><Download size={15}/> 전체 JSON 백업</button><button className="btn secondary" onClick={()=>inputRef.current?.click()}><Upload size={15}/> 백업 복원</button><input ref={inputRef} type="file" accept="application/json" hidden onChange={e=>void restore(e.target.files?.[0])}/></div></ControlPanel>}
function MigrationPanel(){
  const [status,setStatus]=useState<{databaseConfigured:boolean;encryptionKeyConfigured:boolean}|null>(null);
  const [running,setRunning]=useState(false);
  const [result,setResult]=useState<{ok:boolean;log?:string[];error?:string}|null>(null);
  useEffect(()=>{apiFetch<{databaseConfigured:boolean;encryptionKeyConfigured:boolean}>('/admin/migration-status').then(setStatus).catch(()=>setStatus(null));},[]);
  const run=async()=>{
    setRunning(true);setResult(null);
    try{const r=await apiFetch<{ok:boolean;log:string[]}>('/admin/migrate-to-postgres',{method:'POST'});setResult(r);}
    catch(e){setResult({ok:false,error:e instanceof Error?e.message:'마이그레이션에 실패했습니다.'});}
    setRunning(false);
  };
  return <ControlPanel title="PostgreSQL 마이그레이션" description="기존 JSON 데이터를 Postgres로 복사합니다. 원본 파일은 그대로 남고, 버튼을 여러 번 눌러도 안전합니다.">
    <div className="ctrl-info-list">
      <div><span>DATABASE_URL</span><b>{status?.databaseConfigured?'연결됨':'미설정'}</b></div>
      <div><span>SECRET_ENCRYPTION_KEY</span><b>{status?.encryptionKeyConfigured?'설정됨':'미설정'}</b></div>
    </div>
    <button className="btn primary" style={{marginTop:12}} onClick={run} disabled={running||!status?.databaseConfigured||!status?.encryptionKeyConfigured}>{running?'마이그레이션 실행 중...':'마이그레이션 실행'}</button>
    {result&&(result.ok
      ?<div style={{marginTop:12,padding:12,background:'#ecfdf5',borderRadius:8,fontSize:13}}>✅ 완료<br/>{result.log?.map((l,i)=><div key={i}>· {l}</div>)}</div>
      :<div style={{marginTop:12,padding:12,background:'#fef2f2',borderRadius:8,fontSize:13,color:'#dc2626'}}>❌ {result.error}</div>
    )}
  </ControlPanel>;
}
function SystemAdmin(){const org=loadOrganization();const saved=loadControlUiSettings();const [serviceName,setServiceName]=useState(String(saved.serviceName||'HOWTOM 유니버스'));const [maintenance,setMaintenance]=useState(Boolean(saved.maintenanceMode));return <div className="ctrl-grid-2"><ControlPanel title="서비스 기본값"><div className="ctrl-form-grid"><label>서비스명<input value={serviceName} onChange={e=>setServiceName(e.target.value)}/></label><label>기본 시간대<input value={org.settings.timezone} disabled/></label><label>기본 통화<input value={org.settings.currency} disabled/></label></div><div className="ctrl-toggle-list"><label><input type="checkbox" checked={maintenance} onChange={e=>setMaintenance(e.target.checked)}/><span><b>점검 모드 설계값</b><small>실제 접속 차단은 서버 연결 후 강제</small></span></label></div><button className="btn primary" onClick={()=>void runSave(()=>saveControlUiSettings({...saved,serviceName,maintenanceMode:maintenance}),'시스템 설정이 저장되었습니다.')}><Save size={14}/> 저장</button></ControlPanel><ControlPanel title="백엔드 전환 기준" description="프론트 최종 Ver.1 이후 비용이 발생하는 기능은 유료 고객 확보와 함께 순차 활성화합니다."><div className="ctrl-info-list"><div><span>인증/세션</span><BackendBadge/></div><div><span>PostgreSQL</span><BackendBadge/></div><div><span>PG/Webhook</span><BackendBadge/></div><div><span>Secret Store</span><BackendBadge/></div><div><span>감사로그</span><BackendBadge/></div></div></ControlPanel><MigrationPanel/></div>}
