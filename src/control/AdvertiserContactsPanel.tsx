import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAdvertiserFilter } from '../context/AdvertiserFilterContext';
import { advertiserForFilter } from '../utils/advertiserMatch';
import { toastSaveError } from '../utils/saveToast';
import { ControlEmpty, ControlPanel, ControlStatus } from './ControlUi';
import {
  advertiserContactsApi,
  managerCandidateNote,
  type AdvertiserContact,
  type AdvertiserContactInput,
  type AdvertiserManagersResult,
} from './advertiserContactsApi';

const emptyContact: AdvertiserContactInput = { name: '', title: '', email: '', phone: '', note: '' };

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** 관리 > 광고주 > 광고주 목록 > 담당자: HOWTOM 내부 담당자(실제 팀원)와 광고주 회사 담당자(연락처). 모두 서버 저장. */
export function AdvertiserContactsPanel() {
  const [advertiserList] = useAdvertisers();
  const advertisers = useMemo(() => advertiserList.filter(a => a.id !== 'default').sort((a, b) => a.name.localeCompare(b.name, 'ko')), [advertiserList]);
  const { filterValue, setFilter } = useAdvertiserFilter();
  const fromTop = useMemo(() => advertiserForFilter(advertisers, filterValue), [advertisers, filterValue]);
  const [picked, setPicked] = useState('');
  const advertiserId = fromTop ? String(fromTop.id) : (picked || (advertisers[0] ? String(advertisers[0].id) : ''));
  const advertiserName = advertisers.find(a => String(a.id) === advertiserId)?.name || '';

  const [managers, setManagers] = useState<AdvertiserManagersResult | null>(null);
  const [managerError, setManagerError] = useState('');
  const [busyUser, setBusyUser] = useState('');
  const [notice, setNotice] = useState('');

  const [contacts, setContacts] = useState<AdvertiserContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [draft, setDraft] = useState<AdvertiserContactInput>(emptyContact);
  const [editingId, setEditingId] = useState('');
  const [editDraft, setEditDraft] = useState<AdvertiserContactInput>(emptyContact);
  const [formError, setFormError] = useState('');

  const loadManagers = useCallback(async (id: string) => {
    if (!id) { setManagers(null); return; }
    setManagerError('');
    try { setManagers(await advertiserContactsApi.listManagers(id)); }
    catch (error) { setManagers(null); setManagerError(errorText(error, '내부 담당자를 불러오지 못했어요.')); }
  }, []);
  const loadContacts = useCallback(async (id: string) => {
    if (!id) { setContacts([]); setContactsLoading(false); return; }
    setContactsLoading(true);
    try { setContacts((await advertiserContactsApi.listContacts(id)).items); }
    catch { setContacts([]); }
    finally { setContactsLoading(false); }
  }, []);
  useEffect(() => { setNotice(''); setEditingId(''); setFormError(''); void loadManagers(advertiserId); void loadContacts(advertiserId); }, [advertiserId, loadManagers, loadContacts]);

  const canEdit = Boolean(managers?.canEdit);
  const assigned = managers?.items.filter(m => m.assigned) ?? [];
  const others = managers?.items.filter(m => !m.assigned) ?? [];

  const toggleManager = async (userId: string, assign: boolean, isPrimary?: boolean) => {
    const member = managers?.items.find(m => m.id === userId);
    if (assign && member && !member.coversAdvertiser) {
      const ok = window.confirm(`${member.name}님은 지금 ${advertiserName}을(를) 볼 수 없어요. 담당자로 지정하면 담당 광고주 범위에도 ${advertiserName}이(가) 추가돼요. 지정할까요?`);
      if (!ok) return;
    }
    setBusyUser(userId); setNotice('');
    try {
      const result = await advertiserContactsApi.setManager(advertiserId, userId, assign, isPrimary);
      if (result.scopeWidened && member) setNotice(`${member.name}님의 담당 광고주 범위에 ${advertiserName}을(를) 추가했어요.`);
      await loadManagers(advertiserId);
    } catch (error) { toastSaveError(error, '담당자를 저장하지 못했어요.'); }
    finally { setBusyUser(''); }
  };

  const addContact = async () => {
    if (!draft.name.trim() || !advertiserId) { setFormError('이름을 입력해 주세요.'); return; }
    setFormError('');
    try { await advertiserContactsApi.addContact(advertiserId, draft); setDraft(emptyContact); await loadContacts(advertiserId); }
    catch (error) { setFormError(errorText(error, '담당자를 추가하지 못했어요.')); }
  };
  const saveEdit = async () => {
    if (!editDraft.name.trim()) { setFormError('이름을 입력해 주세요.'); return; }
    setFormError('');
    try { await advertiserContactsApi.updateContact(editingId, editDraft); setEditingId(''); await loadContacts(advertiserId); }
    catch (error) { setFormError(errorText(error, '담당자를 저장하지 못했어요.')); }
  };
  const removeContact = async (c: AdvertiserContact) => {
    if (!window.confirm(`${c.name} 담당자를 지울까요?`)) return;
    try { await advertiserContactsApi.removeContact(c.id); await loadContacts(advertiserId); }
    catch (error) { toastSaveError(error, '담당자를 지우지 못했어요.'); }
  };
  const startEdit = (c: AdvertiserContact) => { setEditingId(c.id); setFormError(''); setEditDraft({ name: c.name, title: c.title || '', email: c.email || '', phone: c.phone || '', note: c.note || '' }); };

  const contactFields = (value: AdvertiserContactInput, onChange: (v: AdvertiserContactInput) => void) => <>
    <input value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} placeholder="이름" aria-label="이름"/>
    <input value={value.title} onChange={e => onChange({ ...value, title: e.target.value })} placeholder="직책" aria-label="직책"/>
    <input value={value.phone} onChange={e => onChange({ ...value, phone: e.target.value })} placeholder="전화번호" aria-label="전화번호" inputMode="tel"/>
    <input value={value.email} onChange={e => onChange({ ...value, email: e.target.value })} placeholder="이메일" aria-label="이메일" type="email"/>
    <input className="adv-contact-note" value={value.note} onChange={e => onChange({ ...value, note: e.target.value })} placeholder="메모 (예: 세금계산서 담당)" aria-label="메모"/>
  </>;

  return <div className="ctrl-page">
    <PageHeader title="담당자" description="광고주별로 HOWTOM 내부 담당자와 광고주 회사 담당자를 관리해요. 모두 서버에 저장되어 팀 전체가 같이 봐요."/>
    <div className="ctrl-toolbar">
      {fromTop
        ? <span className="ctrl-muted">상단에서 고른 <b>{fromTop.name}</b>의 담당자예요. 다른 광고주는 상단 광고주 선택에서 바꿔 주세요.</span>
        : <select className="ctrl-select" value={advertiserId} onChange={e => { setPicked(e.target.value); const a = advertisers.find(x => String(x.id) === e.target.value); if (a) setFilter(a.name); }}>
            {advertisers.map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
          </select>}
    </div>
    <div className="ctrl-grid-2">
      <ControlPanel title="HOWTOM 내부 담당자" description="이 광고주를 맡는 팀원을 고르세요. 별표는 주 담당자예요.">
        {notice && <div className="ctrl-notice">{notice}</div>}
        {managerError && <div className="ctrl-form-error">{managerError}</div>}
        {!managers && !managerError && <p className="ctrl-muted">불러오는 중...</p>}
        {managers && <>
          <div className="ctrl-list">
            {assigned.map(m => <div className="ctrl-list-row" key={m.id}>
              <div><b>{m.name}{m.isPrimary && <ControlStatus tone="info">주 담당</ControlStatus>}</b><small>{managerCandidateNote(m)} · {m.email}</small></div>
              {canEdit && <div className="ctrl-row-actions">
                {!m.isPrimary && <button className="icon-btn" title="주 담당자로" aria-label={`${m.name} 주 담당자로`} disabled={busyUser === m.id} onClick={() => void toggleManager(m.id, true, true)}><Star size={15}/></button>}
                <button className="icon-btn danger" title="담당에서 빼기" aria-label={`${m.name} 담당에서 빼기`} disabled={busyUser === m.id} onClick={() => void toggleManager(m.id, false)}><X size={15}/></button>
              </div>}
            </div>)}
            {!assigned.length && <ControlEmpty>아직 지정된 내부 담당자가 없어요.</ControlEmpty>}
          </div>
          {canEdit && others.length > 0 && <>
            <h4 className="adv-contact-subhead">담당자로 추가</h4>
            <div className="ctrl-list">
              {others.map(m => {
                const blocked = !m.coversAdvertiser && !managers.canWidenScope;
                return <div className="ctrl-list-row" key={m.id}>
                  <div><b>{m.name}</b><small>{managerCandidateNote(m)} · {m.email}</small></div>
                  <button className="btn secondary" disabled={busyUser === m.id || blocked} title={blocked ? '팀원 관리에서 담당 광고주 범위를 먼저 넓혀 주세요.' : undefined} onClick={() => void toggleManager(m.id, true)}><Plus size={14}/> 지정</button>
                </div>;
              })}
            </div>
          </>}
          {!managers.items.length && <ControlEmpty>사용 중인 팀원이 없어요. <Link to="/settings/control/team">팀원 관리</Link>에서 먼저 초대해 주세요.</ControlEmpty>}
          {!canEdit && managers.items.length > 0 && <p className="ctrl-muted">담당자를 바꾸려면 광고주 관리 권한이 필요해요.</p>}
        </>}
      </ControlPanel>
      <ControlPanel title="광고주 회사 담당자" description="광고주 쪽 연락처예요. 로그인 계정은 광고주 계정 관리 탭에서 따로 만들어요.">
        {formError && <div className="ctrl-form-error">{formError}</div>}
        {canEdit && !editingId && <form className="ctrl-inline-form adv-contact-form" onSubmit={e => { e.preventDefault(); void addContact(); }}>
          {contactFields(draft, setDraft)}
          <button className="btn primary" type="submit"><Plus size={14}/> 추가</button>
        </form>}
        <div className="ctrl-list">
          {contactsLoading ? <p className="ctrl-muted">불러오는 중...</p> : contacts.map(c => editingId === c.id
            ? <form className="ctrl-inline-form adv-contact-form" key={c.id} onSubmit={e => { e.preventDefault(); void saveEdit(); }}>
                {contactFields(editDraft, setEditDraft)}
                <button className="btn primary" type="submit">저장</button>
                <button className="btn secondary" type="button" onClick={() => { setEditingId(''); setFormError(''); }}>취소</button>
              </form>
            : <div className="ctrl-list-row" key={c.id}>
                <div>
                  <b>{c.name}</b>
                  <small>{[c.title || '직책 미설정', c.phone, c.email].filter(Boolean).join(' · ')}</small>
                  {c.note && <small>{c.note}</small>}
                </div>
                {canEdit && <div className="ctrl-row-actions">
                  <button className="icon-btn" aria-label={`${c.name} 수정`} title="수정" onClick={() => startEdit(c)}><Pencil size={15}/></button>
                  <button className="icon-btn danger" aria-label={`${c.name} 삭제`} title="삭제" onClick={() => void removeContact(c)}><Trash2 size={15}/></button>
                </div>}
              </div>)}
          {!contactsLoading && !contacts.length && <ControlEmpty>등록된 광고주 담당자가 없어요.</ControlEmpty>}
        </div>
      </ControlPanel>
    </div>
  </div>;
}
