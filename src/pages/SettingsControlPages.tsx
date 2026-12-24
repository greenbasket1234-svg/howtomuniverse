import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { apiFetch } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_CAMPAIGN_TYPE_RULES, isUncustomizedCampaignTypeRules, missingDefaultCampaignTypeRules, resolveCampaignTypeRules } from '../ai/campaignTypeRules';
import {
  BarChart3, Bell, Bot, Building2, ChevronLeft, Database, FileSpreadsheet, FileText, HardDrive, KeyRound, MessageSquare, Monitor, Plus, Save, Settings2, ShieldCheck, Sparkles, Store, UserRound, Users, WalletCards, Workflow,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { MediaLogo } from '../components/MediaLogo';
import { loadAssets } from '../utils/assetStore';
import { subscriptionApi } from '../utils/subscriptionApi';
import { runSave, toastSaved, toastSaveError } from '../utils/saveToast';
import { KakaoLoginPanel } from '../control/KakaoLoginPanel';
import { ClaudeConnectionPanel } from '../control/ClaudeConnectionPanel';
import { TeamMembersPanel } from '../control/TeamMembersPanel';
import { ControlEmpty, ControlKpi, ControlPanel, ControlStatus, BackendBadge, DemoBadge } from '../control/ControlUi';
import {
  loadControlUiSettings,
  loadControlUsers,
  loadMemberships,
  loadOrganization,
  loadRoles,
  loadSecurityPolicy,
  saveControlUiSettings,
  saveOrganization,
  saveSecurityPolicy,
  upsertControlUser,
  upsertMembership,
} from '../control/controlStore';

const SETTINGS_SECTIONS = [
  ['account','내 정보','프로필, 역할, 담당 광고주와 계정 상태를 확인합니다.',UserRound],
  ['company','회사 정보','회사 기본 정보와 보고서·포털 공통 표시 정보를 관리합니다.',Building2],
  ['team','팀원 관리','팀원을 초대하고 역할·담당 광고주 범위를 정해요. 퇴사자는 사용 중지하면 바로 로그아웃돼요.',Users],
  ['display','화면 설정','시작 화면, 화면 밀도와 날짜 표시 방식을 설정합니다.',Monitor],
  ['notifications','알림 설정','내부 알림 수신과 자동화 알림 기본 동작을 관리합니다.',Bell],
  ['integrations','매체 계정 연동','광고 매체·판매처·구글 시트·GA4가 지금 어디에 연결돼 있는지 보고 연결 화면으로 가요.',Database],
  ['reports','보고서 설정','보고서·제안서의 회사 정보와 외부 연동 기준을 관리합니다.',Settings2],
  ['content','콘텐츠 설정','콘텐츠 제작 기본값과 검토 정책을 관리합니다.',Sparkles],
  ['ai','AI 설정','AI 사용 정책, 비용 한도와 Provider 연결 준비 상태를 관리합니다.',Bot],
  ['automation','자동화 설정','자동화 기본 시간대, 승인과 실패 처리 정책을 관리합니다.',Workflow],
  ['storage','저장 공간','브라우저 자산과 향후 클라우드 저장 공간 사용량을 확인합니다.',HardDrive],
  ['subscription','구독 결제','HOWTOM 사용 상품과 결제 연결 상태를 확인합니다.',WalletCards],
  ['security','보안','세션·민감정보·2FA·SSO 정책과 서버 전환 기준을 관리합니다.',ShieldCheck],
] as const;

type ControlSettingsKey = typeof SETTINGS_SECTIONS[number][0];
const defaultUi={startPage:'/home',displayDensity:'comfortable',dateFormat:'YYYY. M. D.',notifyInternal:true,notifyFailure:true,contentReviewRequired:true,aiMode:'manual',aiMonthlyBudget:30000,automationApproval:true,automationFailure:'notify'};
function useRevision(){const [v,setV]=useState(0);useEffect(()=>{const f=()=>setV(x=>x+1);window.addEventListener('howtom:control-changed',f);return()=>window.removeEventListener('howtom:control-changed',f)},[]);return v}
function bytes(v:number){if(v<1024)return `${v} B`;if(v<1024**2)return `${(v/1024).toFixed(1)} KB`;if(v<1024**3)return `${(v/1024**2).toFixed(1)} MB`;return `${(v/1024**3).toFixed(2)} GB`}

export function PlatformSettingsHubPage(){
  return <div className="ctrl-page"><PageHeader title="설정" description="내 계정과 회사 운영 기준, 콘텐츠·AI·자동화·구독·보안 설정을 관리합니다."/><div className="ctrl-settings-grid">{SETTINGS_SECTIONS.map(([key,title,desc,Icon])=><Link className="card ctrl-settings-card" key={key} to={`/settings/control/${key}`}><div className="ctrl-settings-icon"><Icon size={20}/></div><div><strong>{title}</strong><p>{desc}</p></div><span>열기 →</span></Link>)}</div><div className="ctrl-setting-note"><b>운영 기준 설정 보존</b><span>설정 홈(/settings)과 각 설정 영역을 기준 화면으로 사용합니다. 보고서 지표 이름·직접 만든 지표·매체 목록은 보고서 관리의 3. 양식 설정 → 지표·매체 관리에서 바꿔요.</span></div></div>
}

export function PlatformSettingsSectionPage(){
  useRevision();
  const {sectionKey}=useParams<{sectionKey:ControlSettingsKey}>();
  const meta=SETTINGS_SECTIONS.find(x=>x[0]===sectionKey);
  if(!meta)return <Navigate to="/settings" replace/>;
  const [,title,desc,Icon]=meta;
  return <div className="ctrl-page"><div className="ctrl-back-row"><Link to="/settings"><ChevronLeft size={15}/> 설정</Link></div><PageHeader title={title} description={desc}/><div className="ctrl-toolbar"><Icon size={18}/>{sectionKey==='account'&&<DemoBadge/>}{['subscription','security'].includes(sectionKey||'')&&<BackendBadge/>}</div>{renderSection(sectionKey!)}</div>
}

function renderSection(key:ControlSettingsKey){
  if(key==='account')return <AccountSettings/>;
  if(key==='company')return <CompanySettings/>;
  if(key==='team')return <TeamSettings/>;
  if(key==='display')return <SimpleSettings kind="display"/>;
  if(key==='notifications')return <SimpleSettings kind="notifications"/>;
  if(key==='integrations')return <IntegrationSettings/>;
  if(key==='reports')return <ReportSettingsLinks/>;
  if(key==='content')return <SimpleSettings kind="content"/>;
  if(key==='ai')return <SimpleSettings kind="ai"/>;
  if(key==='automation')return <SimpleSettings kind="automation"/>;
  if(key==='storage')return <StorageSettings/>;
  if(key==='subscription')return <SubscriptionSettings/>;
  return <SecuritySettings/>;
}

function AccountSettings(){
  const user=loadControlUsers()[0];const memberships=loadMemberships().filter(m=>m.userId===user?.userId);const roles=loadRoles();const [name,setName]=useState(user?.name||'');const [email,setEmail]=useState(user?.email||'');const [title,setTitle]=useState(user?.title||'');const roleNames=roles.filter(r=>memberships.some(m=>m.roleIds.includes(r.roleId))).map(r=>r.name);
  const save=()=>{if(!user){toastSaveError(undefined,'저장할 사용자 정보가 없습니다.');return;}void runSave(()=>upsertControlUser({...user,name,email,title}),'내 정보가 저장되었습니다.');};
  return <div className="ctrl-grid-2"><ControlPanel title="프로필" description="데모 모드에서는 브라우저 로컬 프로필만 변경합니다."><div className="ctrl-form-grid"><label>이름<input value={name} onChange={e=>setName(e.target.value)}/></label><label>이메일<input value={email} onChange={e=>setEmail(e.target.value)}/></label><label>직책<input value={title} onChange={e=>setTitle(e.target.value)}/></label><label>계정 상태<input value={user?.isDemo?'데모 사용자':'활성'} disabled/></label></div><button className="btn primary" onClick={save}><Save size={14}/> 저장</button></ControlPanel><ControlPanel title="내 권한" description="실제 로그인 계정과 권한은 서버 인증 구축 후 강제됩니다."><div className="ctrl-info-list"><div><span>역할</span><b>{roleNames.join(', ')||'미설정'}</b></div><div><span>담당 광고주</span><b>{memberships.some(m=>!m.advertiserIds?.length)?'전체':`${new Set(memberships.flatMap(m=>m.advertiserIds||[])).size}곳`}</b></div><div><span>최근 로그인</span><b>{user?.lastLoginAt?new Date(user.lastLoginAt).toLocaleString('ko-KR'):'데모 세션'}</b></div><div><span>비밀번호 변경</span><b>아래에서 변경</b></div></div></ControlPanel><PasswordChangePanel/><KakaoLoginPanel/><ClaudeConnectionPanel/></div>
}

// 설정 > 내 정보: 로그인한 계정이 현재 비밀번호를 확인한 뒤 직접 새 비밀번호로 바꿉니다.
function PasswordChangePanel(){
  const {user,replaceToken}=useAuth();
  const [current,setCurrent]=useState('');const [next,setNext]=useState('');const [confirm,setConfirm]=useState('');
  const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [done,setDone]=useState('');
  if(user?.isOwner)return <ControlPanel title="비밀번호 변경" description="최초 관리자 계정은 서버 환경변수로 로그인합니다."><div className="ctrl-muted">이 계정의 비밀번호는 Railway 환경변수 HOWTOM_ADMIN_PASSWORD를 바꾸면 변경돼요. 팀원·광고주 계정은 여기서 직접 바꿀 수 있어요.</div></ControlPanel>;
  const submit=async(e:FormEvent)=>{
    e.preventDefault();setError('');setDone('');
    if(!current){setError('현재 비밀번호를 입력하세요.');return;}
    if(next.length<8){setError('새 비밀번호는 8자 이상이어야 합니다.');return;}
    if(next!==confirm){setError('새 비밀번호 확인이 일치하지 않습니다.');return;}
    if(next===current){setError('지금 비밀번호와 다른 비밀번호를 입력하세요.');return;}
    setBusy(true);
    try{
      const r=await apiFetch<{ok:boolean;token?:string}>('/auth/change-password',{method:'POST',body:JSON.stringify({currentPassword:current,newPassword:next})});
      if(r.token)replaceToken(r.token);
      setCurrent('');setNext('');setConfirm('');
      setDone('비밀번호를 바꿨어요. 다른 기기·브라우저의 로그인은 끊겼으니 새 비밀번호로 다시 로그인하세요.');
      toastSaved('비밀번호가 변경되었습니다.');
    }catch(err){setError(err instanceof Error?err.message:'비밀번호를 바꾸지 못했습니다.');}
    finally{setBusy(false);}
  };
  return <ControlPanel title="비밀번호 변경" description="현재 비밀번호를 확인한 뒤 새 비밀번호로 바꿉니다. 바꾸면 다른 기기의 로그인은 끊겨요."><form onSubmit={submit}>{error&&<div className="ctrl-form-error">{error}</div>}{done&&<div className="ctrl-notice">{done}</div>}<div className="ctrl-form-grid"><label>현재 비밀번호<input type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)}/></label><span/><label>새 비밀번호 (8자 이상)<input type="password" autoComplete="new-password" value={next} onChange={e=>setNext(e.target.value)}/></label><label>새 비밀번호 확인<input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></div><button className="btn primary" type="submit" disabled={busy}><KeyRound size={14}/> {busy?'변경 중…':'비밀번호 변경'}</button></form></ControlPanel>;
}

function CompanySettings(){
  const org=loadOrganization();const [form,setForm]=useState(org);const set=(k:keyof typeof form,v:any)=>setForm(prev=>({...prev,[k]:v}));return <ControlPanel title="회사 기본 정보" description="보고서·제안서·광고주 포털에서 공통으로 사용할 Source of Truth입니다."><div className="ctrl-form-grid"><label>회사명<input value={form.name} onChange={e=>set('name',e.target.value)}/></label><label>법인/사업자명<input value={form.legalName||''} onChange={e=>set('legalName',e.target.value)}/></label><label>사업자번호<input value={form.businessNumber||''} onChange={e=>set('businessNumber',e.target.value)}/></label><label>대표 전화<input value={form.phone||''} onChange={e=>set('phone',e.target.value)}/></label><label>홈페이지<input value={form.website||''} onChange={e=>set('website',e.target.value)}/></label><label>주소<input value={form.address||''} onChange={e=>set('address',e.target.value)}/></label></div><button className="btn primary" onClick={()=>void runSave(()=>saveOrganization(form),'회사 정보가 저장되었습니다.')}><Save size={14}/> 회사 정보 저장</button></ControlPanel>
}

function TeamSettings(){ return <TeamMembersPanel/>; }

function SimpleSettings({kind}:{kind:'display'|'notifications'|'content'|'ai'|'automation'}){
  const saved={...defaultUi,...loadControlUiSettings()} as typeof defaultUi;const [state,setState]=useState(saved);const patch=(key:keyof typeof state,value:any)=>setState(prev=>({...prev,[key]:value}));const save=()=>void runSave(()=>saveControlUiSettings(state as unknown as Record<string,unknown>));
  if(kind==='display')return <ControlPanel title="화면 설정" description="HOWTOM UI 개인 환경 설정은 브라우저에 저장됩니다."><div className="ctrl-form-grid"><label>시작 화면<select value={state.startPage} onChange={e=>patch('startPage',e.target.value)}><option value="/home">통합 홈</option><option value="/dashboard">전체 대시보드</option><option value="/insights">인사이트</option></select></label><label>화면 밀도<select value={state.displayDensity} onChange={e=>patch('displayDensity',e.target.value)}><option value="comfortable">기본</option><option value="compact">컴팩트</option></select></label><label>날짜 표시<input value={state.dateFormat} onChange={e=>patch('dateFormat',e.target.value)}/></label></div><button className="btn primary" onClick={save}><Save size={14}/> 저장</button></ControlPanel>;
  if(kind==='notifications')return <ControlPanel title="알림 기본 설정" description="알림 규칙 자체는 AI 자동화 → 알림 자동화에서 관리합니다."><div className="ctrl-toggle-list"><label><input type="checkbox" checked={state.notifyInternal} onChange={e=>patch('notifyInternal',e.target.checked)}/><span><b>HOWTOM 내부 알림</b><small>프론트에서 실제 사용할 수 있는 기본 알림 채널</small></span></label><label><input type="checkbox" checked={state.notifyFailure} onChange={e=>patch('notifyFailure',e.target.checked)}/><span><b>자동화 실패 알림</b><small>실패/데이터 수집 오류를 내부 알림으로 받습니다.</small></span></label></div><div className="ctrl-action-line"><button className="btn primary" onClick={save}><Save size={14}/> 저장</button><Link className="btn secondary" to="/automation/notifications">알림 자동화 열기</Link></div></ControlPanel>;
  if(kind==='content')return <ControlPanel title="콘텐츠 제작 기본값" description="광고·블로그·문서 제작의 공통 검토 정책입니다."><div className="ctrl-toggle-list"><label><input type="checkbox" checked={state.contentReviewRequired} onChange={e=>patch('contentReviewRequired',e.target.checked)}/><span><b>완료 전 담당자 검토 필수</b><small>AI/자동화 결과를 바로 발행하지 않고 Human-in-the-loop를 유지합니다.</small></span></label></div><button className="btn primary" onClick={save}><Save size={14}/> 저장</button></ControlPanel>;
  if(kind==='ai')return <AISettingsPanel/>; // replaced
  
  return <ControlPanel title="자동화 기본 정책" description="예약·보고서·콘텐츠 자동화의 공통 안전 기준입니다."><div className="ctrl-toggle-list"><label><input type="checkbox" checked={state.automationApproval} onChange={e=>patch('automationApproval',e.target.checked)}/><span><b>외부 반영 전 승인 단계</b><small>보고서·콘텐츠·광고 변경은 담당자 확인 후 진행합니다.</small></span></label></div><div className="ctrl-form-grid"><label>실패 처리<select value={state.automationFailure} onChange={e=>patch('automationFailure',e.target.value)}><option value="notify">실패 기록 + 내부 알림</option><option value="pause">실패 기록 + 작업 일시중지</option></select></label></div><div className="ctrl-action-line"><button className="btn primary" onClick={save}><Save size={14}/> 저장</button><Link className="btn secondary" to="/automation/overview">자동화 현황 열기</Link></div></ControlPanel>
}

// ── 설정 > 매체 계정 연동: 지금 실제로 돌아가는 연동과 상태를 한눈에 보여 주고, 각 연결 화면으로 보냅니다.
type IntegrationStatusRow={advertiserId:string;channel:string;lastSyncedAt:string|null;error:string|null};
type IntegrationCount={total:number;advertisers:number;errors:number}|null;
type IntegrationOverview={serviceAccount:boolean;leadSheets:IntegrationCount;reportSheets:IntegrationCount;ga4:IntegrationCount};
type AutoSyncInfo={lastRunAt:string|null;lastResult:{total:number;success:number;failed:number}|null};
const MEDIA_ROWS:{channel:string;logo:string;title:string;desc:string}[]=[
  {channel:'meta',logo:'Meta',title:'Meta 광고',desc:'성과 수집, 캠페인 켜기·끄기·예산'},
  {channel:'naver',logo:'네이버',title:'네이버 검색광고',desc:'성과 수집, 켜기·끄기, 입찰, 파워링크 만들기'},
  {channel:'google',logo:'구글',title:'구글 광고',desc:'성과 수집, 캠페인 켜기·끄기·예산'},
  {channel:'kakao',logo:'카카오',title:'카카오모먼트',desc:'성과 조회 · 캠페인 켜기·끄기'},
];
const STORE_ROWS:{channel:string;title:string;desc:string}[]=[
  {channel:'cafe24',title:'카페24',desc:'자사몰 주문·매출'},
  {channel:'naver_store',title:'네이버 스마트스토어',desc:'스마트스토어 주문·매출'},
];
function kstShort(v?:string|null){if(!v)return '';const d=new Date(v);if(Number.isNaN(d.getTime()))return '';return d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}
function connectionStatus(count:number,errors:number,loading:boolean){
  if(loading)return <ControlStatus>확인 중</ControlStatus>;
  if(!count)return <ControlStatus>연결 없음</ControlStatus>;
  if(errors)return <ControlStatus tone="warning">{count}곳 중 {errors}곳 오류</ControlStatus>;
  return <ControlStatus tone="success">광고주 {count}곳 연결</ControlStatus>;
}
function IntegrationSettings(){
  const [rows,setRows]=useState<IntegrationStatusRow[]|null>(null);
  const [overview,setOverview]=useState<IntegrationOverview|null|undefined>(undefined);
  const [kakaoConnected,setKakaoConnected]=useState<boolean|null>(null);
  const [autoSync,setAutoSync]=useState<AutoSyncInfo|null>(null);
  useEffect(()=>{
    apiFetch<{rows:IntegrationStatusRow[]}>('/integrations/status').then(r=>setRows(r.rows||[])).catch(()=>setRows([]));
    apiFetch<IntegrationOverview>('/integrations/overview').then(setOverview).catch(()=>setOverview(null));
    apiFetch<{connected:boolean}>('/integrations/kakao-moment/status').then(r=>setKakaoConnected(Boolean(r.connected))).catch(()=>setKakaoConnected(null));
    apiFetch<AutoSyncInfo>('/integrations/auto-sync-status').then(setAutoSync).catch(()=>setAutoSync(null));
  },[]);
  const byChannel=useMemo(()=>{
    const map=new Map<string,{advertisers:Set<string>;errors:Set<string>;last:string|null}>();
    for(const r of rows||[]){
      const cur=map.get(r.channel)||{advertisers:new Set<string>(),errors:new Set<string>(),last:null};
      cur.advertisers.add(r.advertiserId);if(r.error)cur.errors.add(r.advertiserId);
      if(r.lastSyncedAt&&(!cur.last||r.lastSyncedAt>cur.last))cur.last=r.lastSyncedAt;
      map.set(r.channel,cur);
    }
    return map;
  },[rows]);
  const loading=rows==null;
  const channelRow=(channel:string,title:string,desc:string,icon:ReactNode)=>{
    const s=byChannel.get(channel);const count=s?.advertisers.size||0;
    let sub=desc;
    if(channel==='kakao'&&kakaoConnected===false)sub=`${desc} · 회사 카카오 로그인이 필요해요`;
    else if(s?.last)sub=`${desc} · 마지막 수집 ${kstShort(s.last)}`;
    return <Link key={channel} className="ctrl-work-integration-row" to="/ad-accounts/connections">{icon}<div><b>{title}</b><span>{sub}</span></div>{connectionStatus(count,s?.errors.size||0,loading)}</Link>;
  };
  const sheetStatus=(c:IntegrationCount|undefined,unit:string)=>{
    if(overview===undefined)return <ControlStatus>확인 중</ControlStatus>;
    if(!c)return <ControlStatus>확인 못 함</ControlStatus>;
    if(!c.total)return <ControlStatus>연결 없음</ControlStatus>;
    if(c.errors)return <ControlStatus tone="warning">{c.total}{unit} 중 {c.errors}개 오류</ControlStatus>;
    return <ControlStatus tone="success">{c.total}{unit} 연결</ControlStatus>;
  };
  const last=autoSync?.lastRunAt?kstShort(autoSync.lastRunAt):'';
  const result=autoSync?.lastResult;
  return <div className="ctrl-grid-2 ctrl-integration-grid">
    <ControlPanel title="광고 매체·판매처" description="매일 9시·18시에 성과를 모두 가져오고, 오늘 숫자는 8시~23시에 30분마다 새로 고쳐요. 매체 키와 토큰은 서버에만 보관해요.">
      {last&&<p className="ctrl-muted" style={{marginTop:0}}>마지막 자동 수집 {last}{result?` · ${result.total}건 중 ${result.success}건 성공`:''}{result?.failed?` · ${result.failed}건 실패`:''}</p>}
      <div className="ctrl-work-integration-list">
        {MEDIA_ROWS.map(m=>channelRow(m.channel,m.title,m.desc,<MediaLogo name={m.logo} size={28} style={{borderRadius:8,flexShrink:0}}/>))}
        {STORE_ROWS.map(m=>channelRow(m.channel,m.title,m.desc,<Store size={18}/>))}
      </div>
      <div className="ctrl-integration-actions"><Link className="btn primary" to="/ad-accounts/connections">광고계정 연동 열기</Link><Link className="btn secondary" to="/ad-accounts/data-sync">데이터 수집 현황</Link></div>
    </ControlPanel>
    <ControlPanel title="구글 시트·GA4" description="회사 구글 서비스 계정으로 시트에 쓰고 GA4 매출을 읽어요. 쓰려는 시트와 GA4 속성에 서비스 계정을 공유해 주세요.">
      {overview&&!overview.serviceAccount&&<p className="ctrl-muted" style={{marginTop:0,color:'#b45309'}}>서버에 구글 서비스 계정이 아직 설정되지 않아 시트·GA4 연결을 쓸 수 없어요.</p>}
      <div className="ctrl-work-integration-list">
        <Link className="ctrl-work-integration-row" to="/db-management/meta-leads"><FileSpreadsheet size={18}/><div><b>메타 잠재고객 → 시트</b><span>새 리드를 매시 10분·40분에 광고주 시트로 보내요</span></div>{sheetStatus(overview?.leadSheets,'개 양식')}</Link>
        <Link className="ctrl-work-integration-row" to="/sheet-report"><FileText size={18}/><div><b>시트 데일리 보고</b><span>일일 성과를 광고주 보고 시트에 채워요</span></div>{sheetStatus(overview?.reportSheets,'곳')}</Link>
        <Link className="ctrl-work-integration-row" to="/sheet-report"><BarChart3 size={18}/><div><b>GA4 자사몰 매출</b><span>구매 매출을 읽어 보고와 자사몰 ROAS에 써요 (취소·환불 미반영)</span></div>{sheetStatus(overview?.ga4,'곳')}</Link>
      </div>
    </ControlPanel>
    <div style={{gridColumn:'1 / -1'}}><ControlPanel title="준비 중인 연동">
      <div className="ctrl-work-integration-list">
        <div className="ctrl-work-integration-row"><Database size={18}/><div><b>네이버 GFA · 당근 · TikTok</b><span>매체 API 연동을 준비하고 있어요. 그동안은 보고 시트에 직접 입력해요.</span></div><ControlStatus>준비 중</ControlStatus></div>
        <div className="ctrl-work-integration-row"><MessageSquare size={18}/><div><b>네이버웍스 알림</b><span>예산·이상 징후 알림을 사내 메신저로 보내요</span></div><ControlStatus>준비 중</ControlStatus></div>
      </div>
    </ControlPanel></div>
  </div>;
}
function ReportSettingsLinks(){return <div className="ctrl-grid-2"><Link className="card ctrl-link-card" to="/sheet-report"><Settings2 size={20}/><strong>구글 시트 보고</strong><span>광고주 구글 시트로 보내는 일일 보고는 시트 데일리 보고에서 미리 보고 보내요.</span></Link><Link className="card ctrl-link-card" to="/settings/advanced/proposal-settings"><Settings2 size={20}/><strong>세부 운영 제안 계산 기준</strong><span>다음달 제안서의 예산 산정 기준을 관리합니다.</span></Link></div>}

function StorageSettings(){const assets=loadAssets(true);const fileBytes=assets.reduce((s,a)=>s+(a.fileSize||0),0);let localBytes=0;for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k)localBytes+=(k.length+(localStorage.getItem(k)?.length||0))*2}return <><div className="ctrl-kpi-grid"><ControlKpi label="자산 인덱스" value={`${assets.length}개`}/><ControlKpi label="자산 메타 파일크기" value={bytes(fileBytes)} sub="파일크기 메타가 있는 항목만"/><ControlKpi label="localStorage 추정" value={bytes(localBytes)} sub="브라우저 문자열 기준"/><ControlKpi label="클라우드 저장" value="미연동" sub="R2/서버 연결 후 실측"/></div><ControlPanel title="저장 구조" description="실제 파일은 Asset Engine, Blob은 IndexedDB/향후 Object Storage로 분리합니다."><div className="ctrl-info-list"><div><span>브라우저 메타데이터</span><b>localStorage</b></div><div><span>로컬 Blob</span><b>IndexedDB</b></div><div><span>클라우드 Blob</span><BackendBadge/></div><div><span>광고주별 사용량 과금</span><BackendBadge/></div></div></ControlPanel></>}

function SubscriptionSettings(){
  const [usageCount,setUsageCount]=useState<number|null>(null);
  useEffect(()=>{ subscriptionApi.listUsage().then(rows=>setUsageCount(rows.length)).catch(()=>setUsageCount(0)); },[]);
  return <div className="ctrl-grid-2"><ControlPanel title="HOWTOM 내부 사용 상태" description="구독 한도는 서버에서 실시간으로 강제되지만, 실제 결제(PG)는 아직 연동되지 않았습니다."><div className="ctrl-info-list"><div><span>플랫폼 상태</span><ControlStatus tone="info">Pre-Revenue / Internal</ControlStatus></div><div><span>결제 수단</span><b>미연동</b></div><div><span>이번 달 기록된 AI/콘텐츠 사용 이벤트</span><b>{usageCount==null?'확인 중':`${usageCount}건`}</b></div><div><span>다음 결제</span><b>-</b></div></div></ControlPanel><ControlPanel title="결제 기능" description="실제 정기 결제는 구독 판매가 시작될 때 PG와 서버 Webhook을 연결합니다."><div className="ctrl-disabled-actions"><button className="btn secondary" disabled>상품 변경 (미구현)</button><button className="btn secondary" disabled>결제수단 등록 (미구현)</button></div><p className="ctrl-muted">광고주 계약·구독의 기능 한도 자체는 서버에서 실제로 집행되지만, 청구·결제는 아직 연결되지 않았습니다.</p></ControlPanel></div>
}

function SecuritySettings(){const original=loadSecurityPolicy();const [p,setP]=useState(original);return <div className="ctrl-grid-2"><ControlPanel title="프론트 보안 정책" description="서버 인증 전에도 비밀정보를 브라우저에 저장하지 않는 원칙을 유지합니다."><div className="ctrl-form-grid"><label>자동 로그아웃 기준(분)<input type="number" value={p.sessionTimeoutMinutes} onChange={e=>setP({...p,sessionTimeoutMinutes:Number(e.target.value)})}/></label><label>광고주 공유 승인<select value={p.requireApprovalForExternalShare?'yes':'no'} onChange={e=>setP({...p,requireApprovalForExternalShare:e.target.value==='yes'})}><option value="yes">승인 필요</option><option value="no">승인 생략</option></select></label></div><div className="ctrl-toggle-list"><label><input type="checkbox" checked={p.maskSensitiveInfo} onChange={e=>setP({...p,maskSensitiveInfo:e.target.checked})}/><span><b>민감정보 마스킹</b><small>계정·연락처 화면에서 최소 정보만 표시합니다.</small></span></label></div><button className="btn primary" onClick={()=>void runSave(()=>saveSecurityPolicy(p),'보안 정책이 저장되었습니다.')}><Save size={14}/> 정책 저장</button></ControlPanel><ControlPanel title="서버 보안 기능" description="실제 로그인·세션·2FA·SSO는 백엔드 회원 시스템 구축 단계에서 연결합니다."><div className="ctrl-info-list"><div><span>2단계 인증</span><BackendBadge/></div><div><span>네이버웍스 SSO</span><BackendBadge/></div><div><span>API Key / Secret</span><b>서버 Secret Store</b></div><div><span>감사로그</span><b>프론트 이벤트 → 서버 append-only 전환 예정</b></div></div></ControlPanel></div>}

// ── AI 분석 지침 편집기 ───────────────────────────────────────────────────────
type AIGuidelines = { customRules?: string[]; campaignTypeRules?: Record<string,string>; };

function AISettingsPanel() {
  const [guidelines, setGuidelines] = useState<AIGuidelines>({ customRules: [], campaignTypeRules: resolveCampaignTypeRules(null) });
  // 저장된 기준이 없거나 예전 기본값 그대로라서 지금 새 기본 기준을 보여 주는 중인지
  const [usingDefaults, setUsingDefaults] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [newRule, setNewRule] = useState('');
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeRule, setNewTypeRule] = useState('');

  useEffect(() => {
    apiFetch<AIGuidelines>('/ai-guidelines').then(g => {
      setUsingDefaults(isUncustomizedCampaignTypeRules(g?.campaignTypeRules));
      setGuidelines({
        customRules: g?.customRules?.length ? g.customRules : [],
        campaignTypeRules: resolveCampaignTypeRules(g?.campaignTypeRules),
      });
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await apiFetch('/ai-guidelines', { method: 'PUT', body: JSON.stringify(guidelines) });
      setUsingDefaults(isUncustomizedCampaignTypeRules(guidelines.campaignTypeRules));
      setNotice('저장됐습니다.');
      toastSaved('AI 분석 지침이 저장되었습니다.');
      setTimeout(() => setNotice(''), 3000);
    } catch (e) { setNotice(e instanceof Error ? e.message : '저장 실패'); toastSaveError(e); }
    finally { setSaving(false); }
  };

  const addCustomRule = () => {
    if (!newRule.trim()) return;
    setGuidelines(prev => ({ ...prev, customRules: [...(prev.customRules || []), newRule.trim()] }));
    setNewRule('');
  };
  const removeCustomRule = (i: number) => setGuidelines(prev => ({ ...prev, customRules: (prev.customRules || []).filter((_, idx) => idx !== i) }));
  const updateCustomRule = (i: number, val: string) => setGuidelines(prev => ({ ...prev, customRules: (prev.customRules || []).map((r, idx) => idx === i ? val : r) }));
  const addTypeRule = () => {
    if (!newTypeName.trim() || !newTypeRule.trim()) return;
    setGuidelines(prev => ({ ...prev, campaignTypeRules: { ...(prev.campaignTypeRules || {}), [newTypeName.trim()]: newTypeRule.trim() } }));
    setNewTypeName(''); setNewTypeRule('');
  };
  const removeTypeRule = (key: string) => setGuidelines(prev => { const next = { ...(prev.campaignTypeRules || {}) }; delete next[key]; return { ...prev, campaignTypeRules: next }; });
  const missingDefaults = missingDefaultCampaignTypeRules(guidelines.campaignTypeRules || {});
  const addMissingDefaults = () => setGuidelines(prev => ({ ...prev, campaignTypeRules: { ...(prev.campaignTypeRules || {}), ...missingDefaultCampaignTypeRules(prev.campaignTypeRules || {}) } }));
  const resetTypeRule = (key: string) => setGuidelines(prev => ({ ...prev, campaignTypeRules: { ...(prev.campaignTypeRules || {}), [key]: DEFAULT_CAMPAIGN_TYPE_RULES[key] } }));

  return (
    <div className="ctrl-page">
      {notice && <div className="ctrl-notice" style={{ marginBottom: 16 }}>{notice}</div>}

      {/* 캠페인 유형별 분석 기준 */}
      <ControlPanel
        title="캠페인 유형별 분석 기준"
        description="AI 추천 화면에서 'AI 심층 분석'을 누르면 이 기준을 AI 지시문에 넣어요. AI는 각 항목의 캠페인 유형과 이름을 보고 가장 가까운 기준을 골라 적용해요. 기준 속 숫자는 팀이 정한 시작값이라 자유롭게 고쳐 쓰면 되고, 광고주 목표(CPA·ROAS·DB 단가)가 있으면 그 값이 먼저 쓰여요."
        actions={missingDefaults && Object.keys(missingDefaults).length ? <button className="btn secondary sm" onClick={addMissingDefaults}><Plus size={14} /> 빠진 기본 기준 {Object.keys(missingDefaults).length}개 추가</button> : undefined}
      >
        {usingDefaults && <p className="ctrl-muted" style={{ marginTop: 0 }}>지금은 HOWTOM 기본 기준이 적용되고 있어요. 고친 뒤 저장하면 회사 기준으로 바뀌어요.</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
          {Object.entries(guidelines.campaignTypeRules || {}).map(([typeName, rule]) => (
            <div key={typeName} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <b style={{ fontSize: 13 }}>{typeName}</b>
                <span style={{ display: 'flex', gap: 6 }}>
                  {DEFAULT_CAMPAIGN_TYPE_RULES[typeName] && DEFAULT_CAMPAIGN_TYPE_RULES[typeName].trim() !== String(rule).trim() && <button className="btn secondary sm" onClick={() => resetTypeRule(typeName)}>기본값으로</button>}
                  <button className="btn secondary sm" onClick={() => removeTypeRule(typeName)}>삭제</button>
                </span>
              </div>
              <textarea
                value={rule}
                onChange={e => setGuidelines(prev => ({ ...prev, campaignTypeRules: { ...(prev.campaignTypeRules || {}), [typeName]: e.target.value } }))}
                rows={Math.min(12, Math.max(4, String(rule).split('\n').length + 1))}
                style={{ width: '100%', fontSize: 13, resize: 'vertical', border: '1px solid #e2e8f0', borderRadius: 6, padding: '6px 10px' }}
              />
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr auto', gap: 8, alignItems: 'end' }}>
          <label className="field-label" style={{ margin: 0 }}>유형 이름<input value={newTypeName} onChange={e => setNewTypeName(e.target.value)} placeholder="예: 트래픽 캠페인" /></label>
          <label className="field-label" style={{ margin: 0 }}>분석 기준<input value={newTypeRule} onChange={e => setNewTypeRule(e.target.value)} placeholder="핵심 지표: ... / 판단 시작값: ... (추가 후 줄바꿈해 다듬을 수 있어요)" /></label>
          <button className="btn primary" onClick={addTypeRule} style={{ alignSelf: 'flex-end' }}><Plus size={14} /> 추가</button>
        </div>
      </ControlPanel>

      {/* 추가 분석 지침 */}
      <ControlPanel
        title="추가 분석 지침"
        description="AI 심층 분석 시 항상 포함되는 추가 규칙입니다. '트래픽 캠페인의 전환 부재는 지적하지 않는다' 같은 업무 규칙을 자유롭게 입력하세요."
        
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          {(guidelines.customRules || []).map((rule, i) => (
            <div key={i} style={{ display: 'flex', gap: 8 }}>
              <span style={{ minWidth: 24, fontWeight: 700, color: 'var(--text-muted)', paddingTop: 8 }}>{i + 1}.</span>
              <input value={rule} onChange={e => updateCustomRule(i, e.target.value)} style={{ flex: 1 }} />
              <button className="icon-btn danger" onClick={() => removeCustomRule(i)} style={{ alignSelf: 'center' }}>×</button>
            </div>
          ))}
          {!(guidelines.customRules || []).length && <p className="ctrl-muted">아직 추가된 지침이 없습니다.</p>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={newRule} onChange={e => setNewRule(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCustomRule()} placeholder="새 지침 입력 후 Enter 또는 추가 버튼" style={{ flex: 1 }} />
          <button className="btn primary" onClick={addCustomRule}><Plus size={14} /> 추가</button>
        </div>
      </ControlPanel>

      <div >
        <button className="btn primary" onClick={save} disabled={saving}><Save size={14} /> {saving ? '저장 중...' : '지침 저장'}</button>
      </div>
    </div>
  );
}
