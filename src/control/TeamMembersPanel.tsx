import { Fragment, useEffect, useState } from 'react';
import { Copy, LogOut, Mail, Plus, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { useAuth } from '../context/AuthContext';
import { ControlPanel, ControlStatus } from './ControlUi';
import { fullInviteUrl, passwordResetApi, teamApi, type AppRole, type InviteResult, type PasswordResetRequest, type TeamUserRow } from './teamApi';

/**
 * 설정 > 회사·팀원·권한 > 팀원 관리
 * 실제 서버 계정(app_users)을 다룹니다: 초대 링크(또는 메일)로 초대 → 초대받은 사람이 비밀번호를 정해 가입,
 * 역할·담당 광고주 범위 편집, 사용 중지(퇴사자: 즉시 모든 로그인 끊김), 로그아웃시키기, 삭제.
 * 예전 "사용자 관리" 화면의 기능(가입 승인, 비밀번호 재설정 요청함, 비밀번호로 직접 만들기)도 여기 모았습니다.
 */

function statusLabel(u: TeamUserRow) {
  if (u.status === 'active') return { text: '활성', tone: 'success' as const };
  if (u.status === 'invited') {
    const expired = u.invite_expires_at ? new Date(u.invite_expires_at).getTime() <= Date.now() : false;
    return expired ? { text: '초대 만료', tone: 'danger' as const } : { text: '초대됨', tone: 'warning' as const };
  }
  if (u.status === 'rejected') return { text: '거절됨', tone: 'danger' as const };
  if (u.status === 'pending') return { text: '승인 대기', tone: 'warning' as const };
  return { text: '사용 중지', tone: 'neutral' as const };
}

function fmt(v?: string | null) {
  return v ? new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function InviteLinkBox({ result, onClose }: { result: InviteResult; onClose: () => void }) {
  const url = fullInviteUrl(result.invitePath);
  const [copied, setCopied] = useState(false);
  return <div className="team-invite-result" role="status">
    <div><b>{result.email}</b> 초대 링크가 만들어졌어요{result.emailSent ? ' (메일도 보냈어요)' : ''}.</div>
    <small>이 링크는 지금만 볼 수 있어요. {result.validDays}일 동안 한 번만 쓸 수 있고, 링크를 연 사람이 비밀번호를 정하면 바로 로그인돼요.{!result.emailSent && ' 메신저나 메일로 직접 전달해 주세요.'}</small>
    <div className="team-invite-link-row">
      <input readOnly value={url} onFocus={e => e.currentTarget.select()} aria-label="초대 링크" />
      <button type="button" className="btn primary sm" onClick={async () => { setCopied(await copyText(url)); }}><Copy size={13} /> {copied ? '복사됨' : '링크 복사'}</button>
      <button type="button" className="btn secondary sm" onClick={onClose}>닫기</button>
    </div>
  </div>;
}

export function TeamMembersPanel() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<TeamUserRow[]>([]);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [mailOn, setMailOn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [advertisers] = useAdvertisers();
  const refresh = async () => {
    setError('');
    try {
      const [u, r] = await Promise.all([teamApi.listUsersWithMeta(), teamApi.listRoles()]);
      setUsers(u.items); setMailOn(Boolean(u.inviteMail)); setRoles(r);
    } catch (e) { setError(e instanceof Error ? e.message : '불러오기에 실패했습니다.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const internalRoles = roles.filter(r => r.scope !== 'advertiser');

  // ── 초대 폼 ──
  const [email, setEmail] = useState(''); const [name, setName] = useState(''); const [title, setTitle] = useState('');
  const [roleId, setRoleId] = useState('');
  const [scopeAll, setScopeAll] = useState(true); const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [usePassword, setUsePassword] = useState(false); const [initialPassword, setInitialPassword] = useState('');
  const [formError, setFormError] = useState(''); const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<InviteResult | null>(null);
  useEffect(() => { if (!roleId && internalRoles.length) setRoleId(internalRoles[0].id); }, [roles, roleId]);

  const submit = async () => {
    setFormError('');
    if (!email.trim() || !name.trim()) { setFormError('이메일과 이름을 입력하세요.'); return; }
    if (!roleId) { setFormError('역할을 골라 주세요.'); return; }
    if (!scopeAll && !scopeIds.length) { setFormError('담당 광고주를 하나 이상 고르거나 "전체 광고주"를 선택하세요.'); return; }
    const advertiserIds = scopeAll ? null : scopeIds;
    setBusy(true);
    try {
      if (usePassword) {
        if (initialPassword.length < 8) { setFormError('초기 비밀번호는 8자 이상이어야 합니다.'); return; }
        await teamApi.createUser({ email: email.trim(), name: name.trim(), title: title.trim() || undefined, initialPassword, roleIds: [roleId], advertiserIds });
        setInvite(null);
      } else {
        setInvite(await teamApi.inviteUser({ email: email.trim(), name: name.trim(), title: title.trim() || undefined, roleIds: [roleId], advertiserIds }));
      }
      setEmail(''); setName(''); setTitle(''); setInitialPassword(''); setScopeAll(true); setScopeIds([]);
      await refresh();
    } catch (e) { setFormError(e instanceof Error ? e.message : '초대하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  // ── 목록 동작 ──
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { alert(e instanceof Error ? e.message : '처리하지 못했습니다.'); } await refresh(); };
  const toggleStatus = (u: TeamUserRow) => {
    if (u.status !== 'disabled' && !confirm(`${u.name}(${u.email}) 계정을 사용 중지할까요?\n지금 로그인돼 있는 모든 기기에서 바로 로그아웃되고, 다시 켜기 전까지 로그인할 수 없어요.`)) return;
    void act(() => teamApi.patchUser(u.id, { status: u.status === 'disabled' ? 'active' : 'disabled' }));
  };
  const signOut = (u: TeamUserRow) => { if (!confirm(`${u.name}님을 모든 기기에서 로그아웃시킬까요? 계정은 그대로 쓸 수 있고 다시 로그인하면 돼요.`)) return; void act(() => teamApi.signOutUser(u.id)); };
  const removeUser = (u: TeamUserRow) => { if (!confirm(u.status === 'invited' ? `${u.email} 초대를 취소할까요? 보낸 링크는 더 이상 쓸 수 없어요.` : `${u.name}(${u.email}) 계정을 완전히 삭제할까요? 되돌릴 수 없습니다.`)) return; void act(() => teamApi.deleteUser(u.id)); };
  const reissue = async (u: TeamUserRow) => {
    if (!confirm(`${u.email} 초대 링크를 새로 만들까요? 이전 링크는 바로 쓸 수 없게 돼요.${mailOn ? '\n새 링크를 메일로도 보내요.' : ''}`)) return;
    try { setInvite(await teamApi.reissueInvite(u.id, mailOn)); } catch (e) { alert(e instanceof Error ? e.message : '링크를 만들지 못했습니다.'); }
    await refresh();
  };
  const approveUser = (u: TeamUserRow, rid?: string) => void act(() => teamApi.approveUser(u.id, { roleIds: rid ? [rid] : [] }));
  const rejectUser = (u: TeamUserRow) => { if (!confirm(`${u.name}(${u.email})의 가입 신청을 거절할까요?`)) return; void act(() => teamApi.rejectUser(u.id)); };
  const toggleRole = (u: TeamUserRow, rid: string) => {
    const has = (u.role_ids || []).includes(rid);
    const next = has ? (u.role_ids || []).filter(r => r !== rid) : [...(u.role_ids || []), rid];
    void act(() => teamApi.patchUser(u.id, { roleIds: next }));
  };
  const setUserScopeAll = (u: TeamUserRow) => { if (u.is_advertiser_account) return; void act(() => teamApi.patchUser(u.id, { advertiserIds: null })); };
  const toggleAdvertiserScope = (u: TeamUserRow, advertiserId: string) => {
    // 광고주 계정은 광고주 1곳만: 다른 광고주를 누르면 그 1곳으로 바꿉니다(비우거나 여럿으로 넓히지 않음).
    if (u.is_advertiser_account) {
      if ((u.advertiser_ids || [])[0] === advertiserId) return;
      if (!confirm('이 광고주 계정이 볼 광고주를 바꿀까요? 바꾸면 이전 광고주 정보는 더 이상 볼 수 없습니다.')) return;
      void act(() => teamApi.patchUser(u.id, { advertiserIds: [advertiserId] }));
      return;
    }
    const current = u.advertiser_ids || [];
    const next = current.includes(advertiserId) ? current.filter(a => a !== advertiserId) : [...current, advertiserId];
    void act(() => teamApi.patchUser(u.id, { advertiserIds: next }));
  };

  // ── 비밀번호 재설정 요청함 ──
  const [resets, setResets] = useState<PasswordResetRequest[]>([]);
  const refreshResets = async () => { try { setResets(await passwordResetApi.list()); } catch { setResets([]); } };
  useEffect(() => { void refreshResets(); }, []);
  const resolveReset = async (r: PasswordResetRequest) => {
    const pw = prompt(`${r.email} 계정의 새 비밀번호를 입력하세요(8자 이상). 입력 후 이 비밀번호를 직접 전달해주세요(이메일 발송 안 됨).`);
    if (pw === null) return;
    if (pw.length < 8) { alert('비밀번호는 8자 이상이어야 합니다.'); return; }
    try { await passwordResetApi.resolve(r.id, pw); alert('비밀번호가 재설정되었습니다. 이 계정은 모든 기기에서 로그아웃됐어요. 새 비밀번호를 전달해주세요.'); void refreshResets(); }
    catch (e) { alert(e instanceof Error ? e.message : '재설정에 실패했습니다.'); }
  };

  const pendingUsers = users.filter(u => u.status === 'pending');
  const listUsers = users.filter(u => u.status !== 'pending');
  const openResets = resets.filter(r => r.status === 'requested');
  const isMe = (u: TeamUserRow) => Boolean(me && String(me.id) === u.id);

  return <>
    {pendingUsers.length > 0 && <ControlPanel title={`가입 승인 대기 (${pendingUsers.length}건)`} description="로그인 화면에서 직접 가입 신청한 사람들이에요. 승인해야 로그인할 수 있어요.">
      <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>이름</th><th>이메일</th><th>신청일</th><th>역할 지정 후 승인</th><th></th></tr></thead><tbody>
        {pendingUsers.map(u => <tr key={u.id}>
          <td><b>{u.name}</b></td><td>{u.email}</td><td>{new Date(u.created_at).toLocaleString('ko-KR')}</td>
          <td><select id={`role-${u.id}`} defaultValue={internalRoles[0]?.id || ''}>{internalRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
          <td><button className="btn primary sm" onClick={() => { const sel = document.getElementById(`role-${u.id}`) as HTMLSelectElement | null; approveUser(u, sel?.value); }}>승인</button>{' '}<button className="btn secondary sm" onClick={() => rejectUser(u)}>거절</button></td>
        </tr>)}
      </tbody></table></div>
    </ControlPanel>}

    {openResets.length > 0 && <ControlPanel title={`비밀번호 재설정 요청함 (${openResets.length}건)`} description="새 비밀번호를 정해서 전화·메신저 등으로 직접 전달해주세요. 바꾸면 그 계정은 모든 기기에서 로그아웃돼요.">
      <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>이메일</th><th>요청일</th><th></th></tr></thead><tbody>
        {openResets.map(r => <tr key={r.id}><td>{r.email}</td><td>{new Date(r.requested_at).toLocaleString('ko-KR')}</td><td><button className="btn primary sm" onClick={() => void resolveReset(r)}>새 비밀번호 설정</button></td></tr>)}
      </tbody></table></div>
    </ControlPanel>}

    <ControlPanel title="팀원 초대" description={mailOn ? '초대하면 메일로 링크를 보내고, 아래에 링크도 보여드려요. 받은 사람이 비밀번호를 정하면 바로 로그인할 수 있어요.' : '초대하면 1회용 초대 링크가 만들어져요. 링크를 팀원에게 전달하면, 받은 사람이 비밀번호를 정하고 바로 로그인할 수 있어요.'}>
      <div className="team-invite-form">
        <label>이메일<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" /></label>
        <label>이름<input value={name} onChange={e => setName(e.target.value)} placeholder="이름" /></label>
        <label>직책 (선택)<input value={title} onChange={e => setTitle(e.target.value)} placeholder="예: 마케터" /></label>
        <label>역할<select value={roleId} onChange={e => setRoleId(e.target.value)}>{internalRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      </div>
      <div className="team-invite-scope">
        <b>담당 광고주</b>
        <div className="ctrl-chip-row">
          <button type="button" className={`ctrl-chip${scopeAll ? ' active' : ''}`} onClick={() => { setScopeAll(true); setScopeIds([]); }}>전체 광고주</button>
          {advertisers.map(a => { const on = !scopeAll && scopeIds.includes(a.id); return <button key={a.id} type="button" className={`ctrl-chip${on ? ' active' : ''}`} onClick={() => { setScopeAll(false); setScopeIds(prev => prev.includes(a.id) ? prev.filter(x => x !== a.id) : [...prev, a.id]); }}>{a.name}</button>; })}
        </div>
      </div>
      <label className="team-invite-alt"><input type="checkbox" checked={usePassword} onChange={e => setUsePassword(e.target.checked)} /> 초대 링크 대신 초기 비밀번호를 정해서 바로 만들기</label>
      {usePassword && <div className="team-invite-form"><label>초기 비밀번호<input type="text" value={initialPassword} onChange={e => setInitialPassword(e.target.value)} placeholder="8자 이상" /></label></div>}
      <div className="ctrl-action-line">
        <button className="btn primary" onClick={() => void submit()} disabled={busy}>{usePassword ? <><Plus size={14} /> 계정 만들기</> : <><UserPlus size={14} /> 초대 링크 만들기</>}</button>
        {!mailOn && !usePassword && <small className="ctrl-muted">메일 자동 발송은 아직 꺼져 있어요. 링크를 복사해서 전달해 주세요.</small>}
      </div>
      {formError && <div className="ctrl-form-error">{formError}</div>}
      {invite && <InviteLinkBox result={invite} onClose={() => setInvite(null)} />}
    </ControlPanel>

    <ControlPanel title={`팀원 (${listUsers.length}명)`} description="사용 중지하면 그 팀원은 모든 기기에서 즉시 로그아웃되고 다시 로그인할 수 없어요. 퇴사자는 사용 중지해 두면 기록은 남고 접근만 막혀요.">
      {error && <div className="ctrl-form-error">{error}</div>}
      <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>팀원</th><th>역할</th><th>담당 광고주</th><th>상태</th><th>최근 로그인</th><th>관리</th></tr></thead><tbody>
        {loading ? <tr><td colSpan={6}>불러오는 중...</td></tr> : listUsers.map(u => {
          const isEditing = editingUserId === u.id; const st = statusLabel(u);
          const advNames = (u.advertiser_ids || []).map(id => advertisers.find(a => a.id === id)?.name || '삭제된 광고주');
          return <Fragment key={u.id}>
            <tr>
              <td><b>{u.name}</b>{u.title && <small className="ctrl-cell-sub">{u.title}</small>}<small className="ctrl-cell-sub">{u.email}</small>{u.is_owner && <small className="ctrl-cell-sub">최초 관리자</small>}{u.is_advertiser_account && <small className="ctrl-cell-sub">광고주 계정</small>}{isMe(u) && <small className="ctrl-cell-sub">나</small>}</td>
              <td>{roles.filter(r => (u.role_ids || []).includes(r.id)).map(r => r.name).join(', ') || '-'}</td>
              <td>{!advNames.length ? (u.is_advertiser_account ? '-' : '전체') : advNames.join(', ')}</td>
              <td><ControlStatus tone={st.tone}>{st.text}</ControlStatus>{u.status === 'invited' && u.invite_expires_at && <small className="ctrl-cell-sub">링크 만료 {fmt(u.invite_expires_at)}</small>}</td>
              <td>{fmt(u.last_login_at)}</td>
              <td className="team-actions">
                {!u.is_owner && <>
                  <button className="btn secondary sm" onClick={() => setEditingUserId(isEditing ? null : u.id)}>{isEditing ? '닫기' : '역할·범위'}</button>
                  {u.status === 'invited' && <button className="btn secondary sm" onClick={() => void reissue(u)}><RefreshCw size={13} /> 링크 다시 만들기</button>}
                  {(u.status === 'active' || u.status === 'disabled') && !isMe(u) && <button className="btn secondary sm" onClick={() => toggleStatus(u)}>{u.status === 'disabled' ? '다시 사용' : '사용 중지'}</button>}
                  {u.status === 'active' && !isMe(u) && <button className="btn secondary sm" onClick={() => signOut(u)} title="모든 기기에서 로그아웃"><LogOut size={13} /> 로그아웃</button>}
                  {!isMe(u) && <button className="btn secondary sm" onClick={() => removeUser(u)}><Trash2 size={13} /> {u.status === 'invited' ? '초대 취소' : '삭제'}</button>}
                </>}
              </td>
            </tr>
            {isEditing && <tr className="ctrl-user-edit-row"><td colSpan={6}>
              <div className="ctrl-user-edit-panel">
                <div><b>역할 (눌러서 배정/해제)</b><div className="ctrl-chip-row">{roles.filter(r => u.is_advertiser_account || r.scope !== 'advertiser').map(r => { const has = (u.role_ids || []).includes(r.id); return <button key={r.id} type="button" className={`ctrl-chip${has ? ' active' : ''}`} onClick={() => toggleRole(u, r.id)}>{r.name}</button>; })}</div></div>
                <div><b>담당 광고주 범위</b>
                  <div className="ctrl-chip-row">
                    {!u.is_advertiser_account && <button type="button" className={`ctrl-chip${!u.advertiser_ids?.length ? ' active' : ''}`} onClick={() => setUserScopeAll(u)}>전체 광고주</button>}
                    {advertisers.map(a => { const has = (u.advertiser_ids || []).includes(a.id); return <button key={a.id} type="button" className={`ctrl-chip${has ? ' active' : ''}`} onClick={() => toggleAdvertiserScope(u, a.id)}>{a.name}</button>; })}
                  </div>
                  <small className="ctrl-cell-sub">{u.is_advertiser_account ? '광고주 계정은 광고주 1곳만 볼 수 있어요. 다른 광고주를 누르면 그 광고주로 바뀝니다.' : '개별 광고주를 하나라도 고르면 "전체 광고주"에서 그 목록으로 범위가 좁혀져요.'}</small>
                </div>
              </div>
            </td></tr>}
          </Fragment>;
        })}
        {!loading && !listUsers.length && <tr><td colSpan={6}>등록된 팀원이 없습니다.</td></tr>}
      </tbody></table></div>
      {!mailOn && <p className="ctrl-muted team-mail-hint"><Mail size={13} /> 초대 메일을 자동으로 보내려면 서버에 메일 발송 설정이 필요해요. 지금은 링크 복사로 전달하면 돼요.</p>}
    </ControlPanel>
  </>;
}
