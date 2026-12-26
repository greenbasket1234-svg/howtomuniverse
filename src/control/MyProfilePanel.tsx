import { useEffect, useState } from 'react';
import { apiFetch } from '../hooks/useApi';
import { ControlPanel } from './ControlUi';

type MyProfile = {
  name: string;
  email: string;
  title: string;
  status: string;
  roleNames: string[];
  /** null이면 전체 광고주 */
  advertiserCount: number | null;
  lastLoginAt: string | null;
};

const kst = (v: string) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

/** 설정 > 내 정보: 지금 로그인한 계정의 정보를 서버에서 읽어 보여 줍니다. */
export function MyProfilePanel() {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    apiFetch<{ profile: MyProfile }>('/auth/profile')
      .then(r => { if (alive) setProfile(r.profile); })
      .catch(() => { if (alive) setError('내 정보를 불러오지 못했어요. 새로고침해 주세요.'); });
    return () => { alive = false; };
  }, []);

  const placeholder = error ? <div className="ctrl-form-error" role="alert">{error}</div> : <div className="ctrl-muted">내 정보를 불러오고 있어요.</div>;
  return (
    <>
      <ControlPanel title="프로필" description="지금 로그인한 계정의 정보예요. 이름이나 직책이 다르면 관리자에게 알려 주세요.">
        {profile ? (
          <div className="ctrl-info-list">
            <div><span>이름</span><b>{profile.name || '미설정'}</b></div>
            <div><span>이메일</span><b>{profile.email || '미설정'}</b></div>
            <div><span>직책</span><b>{profile.title || '미설정'}</b></div>
            <div><span>계정 상태</span><b>{profile.status === 'active' ? '활성' : '확인 필요'}</b></div>
          </div>
        ) : placeholder}
      </ControlPanel>
      <ControlPanel title="내 권한" description="관리자가 정한 역할과 담당 광고주 범위예요.">
        {profile ? (
          <div className="ctrl-info-list">
            <div><span>역할</span><b>{profile.roleNames.join(', ') || '미설정'}</b></div>
            <div><span>담당 광고주</span><b>{profile.advertiserCount === null ? '전체' : `${profile.advertiserCount}곳`}</b></div>
            {profile.lastLoginAt && <div><span>최근 로그인</span><b>{kst(profile.lastLoginAt)}</b></div>}
          </div>
        ) : placeholder}
      </ControlPanel>
    </>
  );
}
