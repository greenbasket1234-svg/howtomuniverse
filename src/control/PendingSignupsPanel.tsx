import { useState } from 'react';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { ControlPanel } from './ControlUi';
import { advertiserAccountApi, type PendingSignupRow } from './advertiserAccountApi';
import { teamApi, type AppRole } from './teamApi';

/**
 * 가입 승인 대기: 로그인 화면에서 직접 가입 신청한 사람을 승인합니다.
 * - 광고주 계정으로 승인: 고른 광고주 1곳만 보는 포털 계정이 돼요(광고주 > 포털 계정에서 관리).
 * - 회사 직원으로 승인(설정 > 팀원 관리에서만): 역할과 담당 광고주 범위를 직접 골라야 해요.
 *   "전체 광고주"도 직접 골라야 해서, 실수로 모든 광고주를 보게 승인되지 않아요.
 */
type Kind = 'advertiser' | 'staff';

function SignupRow({ u, staffRoles, onDone }: { u: PendingSignupRow; staffRoles?: AppRole[]; onDone: (msg: string) => void }) {
  const [advertisers] = useAdvertisers();
  const allowStaff = Boolean(staffRoles && staffRoles.length);
  const [kind, setKind] = useState<Kind>('advertiser');
  const [advertiserId, setAdvertiserId] = useState('');
  const [roleId, setRoleId] = useState(staffRoles?.[0]?.id || '');
  const [scope, setScope] = useState(''); // '' = 아직 안 고름, 'all' = 전체 광고주, 그 밖 = 광고주 1곳
  const [busy, setBusy] = useState(false);

  const advName = (id: string) => advertisers.find(a => a.id === id)?.name || '';
  const ready = kind === 'advertiser' ? Boolean(advertiserId) : Boolean(roleId && scope);

  const approve = async () => {
    if (!ready) return;
    const who = `${u.name}(${u.email})`;
    const ask = kind === 'advertiser'
      ? `${who}님을 광고주 "${advName(advertiserId)}" 계정으로 승인할까요?\n이 광고주 데이터만 볼 수 있고, 광고주 > 포털 계정에서 관리해요.`
      : `${who}님을 회사 직원으로 승인할까요?\n담당 광고주: ${scope === 'all' ? '전체 광고주(모든 광고주 데이터를 볼 수 있어요)' : advName(scope)}`;
    if (!confirm(ask)) return;
    setBusy(true);
    try {
      if (kind === 'advertiser') {
        await advertiserAccountApi.approveSignup(u.id, advertiserId);
        onDone(`${u.email}님을 "${advName(advertiserId)}" 광고주 계정으로 승인했어요. 이제 로그인할 수 있어요.`);
      } else {
        await teamApi.approveUser(u.id, scope === 'all' ? { roleIds: [roleId], allAdvertisers: true } : { roleIds: [roleId], advertiserIds: [scope] });
        onDone(`${u.email}님을 회사 직원으로 승인했어요.`);
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : '승인하지 못했습니다.');
      onDone('');
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    if (!confirm(`${u.name}(${u.email})의 가입 신청을 거절할까요?\n거절해도 이 이메일로 나중에 광고주 계정을 발급하거나 초대할 수 있어요.`)) return;
    setBusy(true);
    try { await teamApi.rejectUser(u.id); onDone(`${u.email} 가입 신청을 거절했어요.`); }
    catch (e) { alert(e instanceof Error ? e.message : '거절하지 못했습니다.'); onDone(''); }
    finally { setBusy(false); }
  };

  return <tr>
    <td><b>{u.name}</b><small className="ctrl-cell-sub">{u.email}</small></td>
    <td>{new Date(u.created_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
    <td>
      <div className="signup-approve-fields">
        {allowStaff && <select value={kind} onChange={e => setKind(e.target.value as Kind)} aria-label="승인 방식">
          <option value="advertiser">광고주 계정 (광고주 1곳만)</option>
          <option value="staff">회사 직원</option>
        </select>}
        {kind === 'advertiser'
          ? <select value={advertiserId} onChange={e => setAdvertiserId(e.target.value)} aria-label="볼 광고주">
              <option value="">광고주 선택</option>
              {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          : <>
              <select value={roleId} onChange={e => setRoleId(e.target.value)} aria-label="역할">{(staffRoles || []).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
              <select value={scope} onChange={e => setScope(e.target.value)} aria-label="담당 광고주">
                <option value="">담당 광고주 선택</option>
                <option value="all">전체 광고주</option>
                {advertisers.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </>}
      </div>
    </td>
    <td className="team-actions">
      <button className="btn primary sm" disabled={!ready || busy} onClick={() => void approve()}>{kind === 'advertiser' ? '광고주 계정으로 승인' : '직원으로 승인'}</button>
      {allowStaff && <button className="btn secondary sm" disabled={busy} onClick={() => void reject()}>거절</button>}
    </td>
  </tr>;
}

export function PendingSignupsPanel({ signups, staffRoles, onChanged }: { signups: PendingSignupRow[]; staffRoles?: AppRole[]; onChanged: () => void | Promise<void> }) {
  const [notice, setNotice] = useState('');
  if (!signups.length && !notice) return null;
  const staff = Boolean(staffRoles && staffRoles.length);
  return <ControlPanel
    title={`가입 신청 승인 대기 (${signups.length}건)`}
    description={staff
      ? '로그인 화면에서 직접 가입 신청한 사람들이에요. 광고주 쪽 사람이면 "광고주 계정"으로 승인하고 볼 광고주 1곳을 고르세요. 회사 직원으로 승인할 때는 담당 광고주를 꼭 골라야 해요.'
      : '로그인 화면에서 직접 가입 신청한 사람들이에요. 볼 광고주 1곳을 고르고 승인하면 그 광고주 데이터만 보는 계정이 돼요. 회사 직원 신청은 설정 > 팀원 관리에서 승인해요.'}>
    {notice && <div className="ctrl-notice">{notice}</div>}
    {signups.length > 0 && <div className="ctrl-table-wrap"><table className="ctrl-table"><thead><tr><th>신청자</th><th>신청일</th><th>승인 방식</th><th></th></tr></thead><tbody>
      {signups.map(u => <SignupRow key={u.id} u={u} staffRoles={staffRoles} onDone={msg => { setNotice(msg); void onChanged(); }} />)}
    </tbody></table></div>}
  </ControlPanel>;
}
