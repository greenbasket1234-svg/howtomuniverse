import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, AlertTriangle, Pencil, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { adControlRepository } from '../repositories';
import { PLATFORM_LABEL, type PlatformKey, type ScheduleSlot, type SlotStatus, type SlotType } from '../types/operations';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { matchesAdvertiserFilter } from '../utils/advertiserMatch';
import { useAuth } from '../context/AuthContext';
import { AD_TALK_PATH, adTalkApi, talkDay, TALK_KIND_LABEL, TALK_SLOT_STATUS, TALK_SLOT_TYPE, TALK_STATUS_LABEL, type TalkItem } from '../utils/adTalkApi';
import '../styles/ad-talk.css';

const statusLabel:Record<SlotStatus,string>={planned:'계획',confirmed:'확정',approval:'승인 대기',in_progress:'진행 중',completed:'완료',delayed:'지연',cancelled:'취소',conflict:'충돌'};
const typeLabel:Record<SlotType,string>={campaign:'캠페인',creative:'소재 제작',report:'보고서',promotion:'프로모션',event:'이벤트'};
const platformOptions:PlatformKey[]=['meta','naver','google','karrot','kakao','tiktok','youtube','instagram','blog'];
const pad=(n:number)=>String(n).padStart(2,'0');
// toISOString()은 UTC 기준이라 한국 시간 오전 9시 전에는 하루 전 날짜가 나옵니다. 로컬(한국) 날짜를 씁니다.
const localDate=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;

/** 달력 칸 하나. talkId가 있으면 소통방 요청이라, 누르면 그 대화로 갑니다. */
type CalendarEntry = ScheduleSlot & { talkId?: string; talkLabel?: string; talkKind?: string };
const talkEntry=(t:TalkItem):CalendarEntry=>({id:`talk-${t.id}`,talkId:t.id,talkLabel:TALK_STATUS_LABEL[t.status],advertiserId:t.advertiserId,talkKind:`${TALK_KIND_LABEL[t.kind]} 요청`,title:t.title,type:TALK_SLOT_TYPE[t.kind],platform:(t.platform||undefined) as PlatformKey|undefined,startAt:`${talkDay(t)}T09:00`,endAt:`${talkDay(t)}T09:00`,owner:t.createdByName||(t.fromAdvertiser?'광고주':'담당자'),status:TALK_SLOT_STATUS[t.status]});

type SlotDraft = Omit<ScheduleSlot,'id'> & { id?: string };
const createDraft=(date=localDate(),advertiserId='',owner=''):SlotDraft=>({
  advertiserId,
  title:'',
  type:'creative',
  platform:'meta',
  startAt:`${date}T10:00`,
  endAt:`${date}T12:00`,
  owner,
  status:'planned',
  note:'',
});

export function ScheduleSlotsPage(){
  const [advertisers,,reloadAdvertisers]=useAdvertisers();
  const { user } = useAuth();
  const navigate=useNavigate();
  // 광고주 계정은 일정을 보기만 하고, 바꾸고 싶은 것은 소통방 요청으로 남깁니다(서버도 저장·삭제를 막습니다).
  const readOnly=Boolean(user?.isAdvertiserAccount);
  const askTalk=(date='',title='')=>navigate(`${AD_TALK_PATH}?${new URLSearchParams({new:'1',date,title})}`);
  // 담당자 기본값: 지금 로그인해서 일정을 등록하는 사람의 이름
  const myName=(user?.name||user?.nickname||user?.email||'').trim();
  const [slots,setSlots]=useState<ScheduleSlot[]>([]);
  const [talks,setTalks]=useState<CalendarEntry[]>([]);
  const [viewing,setViewing]=useState<ScheduleSlot|null>(null);
  const [advertiser,setAdvertiser]=useState('all');
  const [type,setType]=useState<'all'|SlotType>('all');
  const [editorOpen,setEditorOpen]=useState(false);
  const [draft,setDraft]=useState<SlotDraft>(createDraft());
  const [saving,setSaving]=useState(false);
  const [loadError,setLoadError]=useState('');
  const { filterValue } = useAdvertiserFilter();
  const today = new Date();
  const [year,setYear]=useState(today.getFullYear());
  const [month,setMonth]=useState(today.getMonth());
  const [view,setView]=useState<'month'|'week'|'day'>('month');
  const [selectedDate,setSelectedDate]=useState(()=>localDate()); // 주간·일간 뷰 기준일

  // 이전엔 이 페이지의 광고주 드롭다운이 상단 전역 검색과 완전히 분리되어 있었습니다.
  // 전역 필터에 매칭되는 광고주가 있으면 자동으로 그 광고주를 선택합니다.
  useEffect(()=>{
    if(!filterValue.trim())return;
    const match=advertisers.find(a=>matchesAdvertiserFilter(a.name,filterValue));
    if(match)setAdvertiser(match.id);
  },[filterValue,advertisers]);

  // 서버가 잠깐 바쁠 때(DB 연결 대기 등) 한 번 실패했다고 바로 포기하지 않고 1번 더 시도합니다.
  const loadSlots=async(active:()=>boolean=()=>true)=>{
    setLoadError('');
    for(let attempt=0;attempt<2;attempt++){
      try{const rows=await adControlRepository.getScheduleSlots();if(active())setSlots(rows);return}
      catch(err){
        if(attempt===1){if(active())setLoadError(`저장소에서 일정을 불러오지 못했습니다.${err instanceof Error&&err.message?` (${err.message})`:''}`);return}
        await new Promise(r=>setTimeout(r,1500));
      }
    }
  };
  useEffect(()=>{
    let active=true;
    loadSlots(()=>active);
    // 요청을 못 읽어도 일정은 그대로 보여줍니다.
    adTalkApi.list().then(list=>{if(active)setTalks(list.filter(t=>t.status!=='cancelled').map(talkEntry))}).catch(()=>{});
    return()=>{active=false};
  },[]);

  const daysInMonth=new Date(year,month+1,0).getDate();
  const days=Array.from({length:daysInMonth},(_,i)=>i+1);
  const firstDow=new Date(year,month,1).getDay();
  const goPrevMonth=()=>{ const ny=month===0?year-1:year, nm=month===0?11:month-1; setYear(ny); setMonth(nm); setSelectedDate(`${ny}-${pad(nm+1)}-01`); };
  const goNextMonth=()=>{ const ny=month===11?year+1:year, nm=month===11?0:month+1; setYear(ny); setMonth(nm); setSelectedDate(`${ny}-${pad(nm+1)}-01`); };
  const goToday=()=>{ const t=new Date(); setYear(t.getFullYear()); setMonth(t.getMonth()); setSelectedDate(`${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`); };
  // 월간 → 주간/일간으로 전환할 때는 selectedDate(월간에서 마지막으로 고른 날짜)를 그대로
  // 기준일로 씁니다. 반대로 주간·일간에서 다른 날짜로 이동하면 그 날짜가 속한 달로 월간
  // 화면의 year/month도 함께 갱신되어야, 다시 월간으로 돌아왔을 때 같은 달이 보입니다.
  const switchView=(next:'month'|'week'|'day')=>{
    setView(next);
    const d=new Date(selectedDate+'T00:00:00');
    setYear(d.getFullYear()); setMonth(d.getMonth());
  };
  const selectDate=(ds:string)=>{
    setSelectedDate(ds);
    const d=new Date(ds+'T00:00:00');
    setYear(d.getFullYear()); setMonth(d.getMonth());
  };
  // 주간 뷰: selectedDate가 속한 주(일~토) 7일. 일간 뷰: selectedDate 하루만.
  const weekDates=useMemo(()=>{
    const base=new Date(selectedDate+'T00:00:00');
    const dow=base.getDay();
    const start=new Date(base); start.setDate(base.getDate()-dow);
    return Array.from({length:7},(_,i)=>{ const d=new Date(start); d.setDate(start.getDate()+i); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; });
  },[selectedDate]);
  const filtered=useMemo(()=>([...talks,...slots] as CalendarEntry[]).filter(s=>(advertiser==='all'||s.advertiserId===advertiser||!s.advertiserId)&&(type==='all'||s.type===type)),[slots,talks,advertiser,type]);
  const upcoming=useMemo(()=>filtered.filter(s=>(s.endAt||s.startAt).slice(0,10)>=localDate()&&s.status!=='completed').sort((a,b)=>a.startAt.localeCompare(b.startAt)).slice(0,8),[filtered]);

  // 예전엔 새 일정의 광고주가 빈 값('')으로 저장됐습니다. 모달의 광고주 드롭다운은 첫 광고주를
  // 보여주지만 실제 값은 비어 있어서, 저장은 되는데 광고주를 고른 화면(예: 땡큐파머스)에서는
  // 필터에 걸러져 "저장이 안 된 것처럼" 보였습니다. 지금 보고 있는 광고주를 기본값으로 넣습니다.
  const defaultAdvertiserId=()=>advertiser!=='all'?advertiser:(advertisers[0]?.id??'');
  function openNew(date?:string){if(readOnly){askTalk(date);return}if(advertisers.length===0)reloadAdvertisers();setDraft(createDraft(date,defaultAdvertiserId(),myName));setEditorOpen(true)}
  function openEdit(slot:CalendarEntry){if(slot.talkId){navigate(`${AD_TALK_PATH}?open=${slot.talkId}`);return}if(readOnly){setViewing(slot);return}if(advertisers.length===0)reloadAdvertisers();setDraft({...slot,advertiserId:slot.advertiserId||defaultAdvertiserId(),owner:slot.owner||myName});setEditorOpen(true)}
  // 창을 연 뒤에 광고주 목록이 도착하면, 비어 있던 광고주 칸을 채워 줍니다.
  useEffect(()=>{if(editorOpen&&!draft.advertiserId&&advertisers.length)setDraft(prev=>prev.advertiserId?prev:{...prev,advertiserId:defaultAdvertiserId()})},[editorOpen,advertisers]);
  function closeEditor(){if(!saving)setEditorOpen(false)}
  function updateDraft<K extends keyof SlotDraft>(key:K,value:SlotDraft[K]){setDraft(prev=>({...prev,[key]:value}))}

  async function saveSlot(){
    if(!draft.title.trim()){alert('일정명을 입력해주세요.');return}
    if(!draft.owner.trim()){alert('담당자를 입력해주세요.');return}
    if(draft.endAt<draft.startAt){alert('종료 일시는 시작 일시보다 빠를 수 없습니다.');return}
    if(!draft.advertiserId){alert('광고주를 선택해주세요.');return}
    const advertiserName=advertisers.find(a=>a.id===draft.advertiserId)?.name;
    // advertiserName은 DB에서 바로 알아보기 쉽도록 같이 저장합니다(화면은 advertiserId 기준으로 거릅니다).
    const slot:ScheduleSlot={...draft,...(advertiserName?{advertiserName}:{}),id:draft.id??`s${Date.now()}`,title:draft.title.trim(),owner:draft.owner.trim()} as ScheduleSlot;
    setSaving(true);
    try{
      await adControlRepository.saveScheduleSlot(slot);
      setSlots(prev=>[...prev.filter(v=>v.id!==slot.id),slot]);
      setEditorOpen(false);
    }catch(err){
      alert(`일정 저장에 실패했습니다. 잠시 후 다시 시도해주세요.${err instanceof Error&&err.message?`\n(${err.message})`:''}`);
    }finally{setSaving(false)}
  }

  async function deleteSlot(){
    if(!draft.id)return;
    if(!window.confirm(`“${draft.title}” 일정을 삭제할까요?`))return;
    setSaving(true);
    try{
      await adControlRepository.deleteScheduleSlot(draft.id);
      setSlots(prev=>prev.filter(v=>v.id!==draft.id));
      setEditorOpen(false);
    }catch{
      alert('일정 삭제에 실패했습니다. 잠시 후 다시 시도해주세요.');
    }finally{setSaving(false)}
  }

  return <div><PageHeader title="일정" description={readOnly?'담당자가 잡은 일정과 요청한 내용을 달력에서 봐요. 날짜를 누르고 +를 누르면 그날로 요청할 수 있어요.':'캠페인 실행, 소재 제작, 프로모션, 보고서 마감 일정과 광고주 요청을 한 달력에서 관리합니다. 광고주에게도 보여요.'} action={<button className="btn btn-primary" onClick={()=>openNew()}><Plus size={15}/>{readOnly?'새 요청':'새 일정 추가'}</button>}/>
    {loadError&&<div className="inline-notice warning">{loadError} <button className="btn secondary sm" onClick={()=>{loadSlots();reloadAdvertisers()}}>다시 불러오기</button></div>}
    {filterValue&&!readOnly&&<div className="footnote" style={{marginBottom:8}}>광고주 필터: <b>{filterValue}</b> (상단 검색에서 변경) · 드롭다운에도 자동 반영됩니다</div>}
    <div className="card compact-card"><div className="filter-row">{!readOnly&&<select className="select-control" value={advertiser} onChange={e=>setAdvertiser(e.target.value)}><option value="all">전체 광고주</option>{advertisers.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>}<select className="select-control" value={type} onChange={e=>setType(e.target.value as 'all'|SlotType)}><option value="all">전체 일정</option><option value="campaign">캠페인</option><option value="creative">소재 제작</option><option value="report">보고서</option><option value="promotion">프로모션</option><option value="event">이벤트</option></select><div className="slot-legend"><span className="slot-type campaign">캠페인</span><span className="slot-type creative">소재</span><span className="slot-type report">보고서</span><span className="slot-type promotion">프로모션</span><span className="slot-type event">이벤트</span><span className="slot-type talk">소통방 요청</span></div></div></div>
    <div className="calendar-layout"><div className="card calendar-card">
      <div className="calendar-toolbar">
        <button className="icon-btn" aria-label="이전" onClick={()=>{ if(view==='month')goPrevMonth(); else{ const d=new Date(selectedDate+'T00:00:00'); d.setDate(d.getDate()-(view==='week'?7:1)); selectDate(`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`); } }}><ChevronLeft size={16}/></button>
        <strong>{view==='month' ? `${year}년 ${month+1}월` : view==='week' ? `${weekDates[0]} ~ ${weekDates[6]}` : selectedDate}</strong>
        <button className="icon-btn" aria-label="다음" onClick={()=>{ if(view==='month')goNextMonth(); else{ const d=new Date(selectedDate+'T00:00:00'); d.setDate(d.getDate()+(view==='week'?7:1)); selectDate(`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`); } }}><ChevronRight size={16}/></button>
        <button className="btn secondary sm" onClick={goToday}>오늘</button>
        <div className="view-tabs">
          <button className={view==='month'?'active':''} onClick={()=>switchView('month')}>월간</button>
          <button className={view==='week'?'active':''} onClick={()=>switchView('week')}>주간</button>
          <button className={view==='day'?'active':''} onClick={()=>switchView('day')}>일간</button>
        </div>
      </div>
      {view==='month' && <div className="month-grid">{['일','월','화','수','목','금','토'].map(w=><div className="month-dow" key={w}>{w}</div>)}{Array.from({length:firstDow}).map((_,i)=><div className="month-cell muted" key={`b${i}`}/>)}{days.map(d=>{const ds=`${year}-${pad(month+1)}-${pad(d)}`;const daySlots=filtered.filter(s=>s.startAt.slice(0,10)===ds);return <div className={`month-cell${ds===selectedDate?' selected-cell':''}`} key={d} onClick={()=>selectDate(ds)} onDoubleClick={()=>openNew(ds)}><div className="month-day-row"><span className="month-day">{d}</span><button className="day-add-btn" aria-label={`${d}일 일정 추가`} onClick={e=>{e.stopPropagation();openNew(ds)}}><Plus size={12}/></button></div>{daySlots.slice(0,3).map(s=><button key={s.id} className={`calendar-event ${s.type}${s.talkId?' talk':''} ${s.status==='conflict'?'event-conflict':''}`} title={s.title} onClick={e=>{e.stopPropagation();openEdit(s)}}>{s.status==='conflict'&&<AlertTriangle size={10}/>}<span>{s.title}</span>{!readOnly&&!s.talkId&&<Pencil size={10}/>}</button>)}{daySlots.length>3&&<div className="more-events">+{daySlots.length-3}개</div>}</div>})}</div>}
      {view==='week' && <div className="month-grid">{weekDates.map(ds=>{const d=new Date(ds+'T00:00:00');return <div className="month-dow" key={ds}>{['일','월','화','수','목','금','토'][d.getDay()]} {d.getDate()}일</div>})}{weekDates.map(ds=>{const daySlots=filtered.filter(s=>s.startAt.slice(0,10)===ds);return <div className="month-cell" key={ds} style={{minHeight:180}} onDoubleClick={()=>openNew(ds)}><div className="month-day-row"><button className="day-add-btn" aria-label="일정 추가" onClick={e=>{e.stopPropagation();openNew(ds)}}><Plus size={12}/></button></div>{daySlots.map(s=><button key={s.id} className={`calendar-event ${s.type}${s.talkId?' talk':''} ${s.status==='conflict'?'event-conflict':''}`} title={s.title} onClick={e=>{e.stopPropagation();openEdit(s)}}>{s.status==='conflict'&&<AlertTriangle size={10}/>}<span>{s.title}</span>{!readOnly&&!s.talkId&&<Pencil size={10}/>}</button>)}{daySlots.length===0&&<div className="empty-mini">일정 없음</div>}</div>})}</div>}
      {view==='day' && (()=>{const daySlots=filtered.filter(s=>s.startAt.slice(0,10)===selectedDate).sort((a,b)=>a.startAt.localeCompare(b.startAt));return <div className="slot-side" style={{padding:'12px 4px'}}>{daySlots.length===0&&<div className="empty-mini">이 날짜에 등록된 일정이 없습니다.</div>}{daySlots.map(s=><button className="slot-list-item slot-list-button" key={s.id} onClick={()=>openEdit(s)}><div className={`slot-icon ${s.type}`}>{s.startAt.slice(11,16)}</div><div className="slot-list-copy"><strong>{s.title}</strong><p>{s.talkKind??typeLabel[s.type]} · {s.platform?PLATFORM_LABEL[s.platform]:'공통'} · {s.owner}</p><span className={`slot-status ${s.status}`}>{s.talkLabel??statusLabel[s.status]}</span></div>{!readOnly&&!s.talkId&&<Pencil className="slot-edit-icon" size={14}/>}</button>)}<button className="btn secondary" style={{marginTop:10}} onClick={()=>openNew(selectedDate)}><Plus size={14}/> {readOnly?'이 날짜로 요청하기':'이 날짜에 일정 추가'}</button></div>})()}
      <div className="calendar-help">{readOnly?'일정을 누르면 내용을 보고, 요청을 누르면 대화가 열려요.':'날짜의 + 버튼을 누르면 새 일정을 추가하고, 등록된 일정을 누르면 수정·삭제할 수 있습니다. 요청을 누르면 대화가 열려요.'}</div>
    </div>
      <div className="card slot-side"><div className="card-title">다가오는 일정</div>{upcoming.length===0&&<div className="empty-mini">조건에 맞는 일정이 없습니다.</div>}{upcoming.map(s=><button className="slot-list-item slot-list-button" key={s.id} onClick={()=>openEdit(s)}><div className={`slot-icon ${s.type}`}>{new Date(s.startAt).getDate()}</div><div className="slot-list-copy"><strong>{s.title}</strong><p>{s.talkKind??typeLabel[s.type]} · {s.platform?PLATFORM_LABEL[s.platform]:'공통'} · {s.owner}</p><span className={`slot-status ${s.status}`}>{s.talkLabel??statusLabel[s.status]}</span></div>{!readOnly&&!s.talkId&&<Pencil className="slot-edit-icon" size={14}/>}</button>)}</div></div>
    {viewing&&<div className="modal-backdrop" onClick={()=>setViewing(null)}><div className="modal-card slot-view" role="dialog" aria-modal="true" aria-label={viewing.title} onClick={e=>e.stopPropagation()}><div className="modal-title-row"><div className="modal-title">{viewing.title}</div><button className="icon-btn" onClick={()=>setViewing(null)} aria-label="닫기"><X size={17}/></button></div><dl><dt>기간</dt><dd>{viewing.startAt.replace('T',' ')} ~ {viewing.endAt.replace('T',' ')}</dd><dt>유형</dt><dd>{typeLabel[viewing.type]} · {viewing.platform?PLATFORM_LABEL[viewing.platform]:'공통'}</dd><dt>상태</dt><dd>{statusLabel[viewing.status]}</dd><dt>담당자</dt><dd>{viewing.owner}</dd>{viewing.note&&<><dt>메모</dt><dd>{viewing.note}</dd></>}</dl><div className="modal-actions"><button className="btn btn-primary" onClick={()=>askTalk(viewing.startAt.slice(0,10),viewing.title)}>이 일정으로 요청하기</button></div></div></div>}
    {editorOpen&&<div className="modal-backdrop" onClick={closeEditor}><div className="modal-card schedule-editor" onClick={e=>e.stopPropagation()}><div className="modal-title-row"><div><div className="modal-title">{draft.id?'일정 수정':'새 일정 추가'}</div><p>{draft.id?'등록된 일정의 내용과 상태를 변경할 수 있습니다.':'캘린더에 표시할 일정을 등록합니다.'}</p></div><button className="icon-btn" onClick={closeEditor} aria-label="닫기"><X size={17}/></button></div><div className="form-grid"><label className="form-span-2">일정명<input value={draft.title} onChange={e=>updateDraft('title',e.target.value)} placeholder="예: Meta 여름 프로모션 캠페인 ON"/></label><label>유형<select value={draft.type} onChange={e=>updateDraft('type',e.target.value as SlotType)}><option value="creative">소재 제작</option><option value="campaign">캠페인</option><option value="report">보고서</option><option value="promotion">프로모션</option><option value="event">이벤트</option></select></label><label>상태<select value={draft.status} onChange={e=>updateDraft('status',e.target.value as SlotStatus)}>{Object.entries(statusLabel).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>광고주<select value={draft.advertiserId} onChange={e=>updateDraft('advertiserId',e.target.value)}>{!draft.advertiserId&&<option value="">{advertisers.length?'광고주 선택':'광고주 목록 불러오는 중…'}</option>}{advertisers.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>매체<select value={draft.platform??''} onChange={e=>updateDraft('platform',(e.target.value||undefined) as PlatformKey|undefined)}><option value="">공통 / 매체 없음</option>{platformOptions.map(p=><option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select></label><label>시작<input type="datetime-local" value={draft.startAt} onChange={e=>updateDraft('startAt',e.target.value)}/></label><label>종료<input type="datetime-local" value={draft.endAt} onChange={e=>updateDraft('endAt',e.target.value)}/></label><label className="form-span-2">담당자<input value={draft.owner} onChange={e=>updateDraft('owner',e.target.value)} placeholder={myName?`예: ${myName}`:'담당자 또는 팀명'}/></label><label className="form-span-2">메모<textarea rows={3} value={draft.note??''} onChange={e=>updateDraft('note',e.target.value)} placeholder="승인 일정, 준비물, 충돌 사유 등을 입력하세요."/></label></div><div className="modal-actions split-actions"><div>{draft.id&&<button className="btn btn-danger" onClick={deleteSlot} disabled={saving}><Trash2 size={14}/>삭제</button>}</div><div className="action-group"><button className="btn" onClick={closeEditor} disabled={saving}>취소</button><button className="btn btn-primary" onClick={saveSlot} disabled={saving}>{saving?'저장 중…':draft.id?'수정 저장':'일정 등록'}</button></div></div></div></div>}
  </div>
}
