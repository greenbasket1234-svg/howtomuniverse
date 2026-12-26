import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { hubApi, readSsoParams } from '../control/hubApi';

/**
 * 콘텐츠제작소·자사몰 관리자에서 '유니버스 계정으로 로그인'을 누르면 오는 화면입니다(/sso/authorize).
 * 로그인이 안 돼 있으면 AuthGate가 먼저 기존 로그인 화면(아이디·비밀번호, 카카오)을 보여 주고, 로그인하면 여기로 돌아옵니다.
 * 서버가 서비스·돌아갈 주소·사업 권한을 확인한 뒤 내준 주소로만 이동합니다.
 */
export function SsoAuthorizePage() {
  const [error, setError] = useState('');
  const [service, setService] = useState('');
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = readSsoParams(window.location.search);
    if (!params) { setError('로그인 요청이 올바르지 않아요. 서비스로 돌아가 다시 시도해 주세요.'); return; }
    hubApi.ssoCode(params)
      .then(r => { setService(r.service); window.location.replace(r.redirect); })
      .catch((e: unknown) => setError(e instanceof Error && e.message ? e.message : '다른 서비스로 로그인을 넘기지 못했어요.'));
  }, []);
  return (
    <AuthLayout>
      <div className="sso-authorize" style={{ display: 'grid', gap: 12, textAlign: 'center' }}>
        {error
          ? <>
            <h2 style={{ margin: 0, fontSize: 18 }}>들어갈 수 없어요</h2>
            <p className="ctrl-form-error" style={{ margin: 0 }}>{error}</p>
            <Link to="/home" className="btn secondary">유니버스 홈으로</Link>
          </>
          : <>
            <h2 style={{ margin: 0, fontSize: 18 }}>{service ? `${service}(으)로 이동하고 있어요` : '로그인을 확인하고 있어요'}</h2>
            <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>잠시만 기다려 주세요.</p>
          </>}
      </div>
    </AuthLayout>
  );
}
