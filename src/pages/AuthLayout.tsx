import type { ReactNode } from 'react';

const FEATURES = ['매체 통합 대시보드', '자동 보고서', 'AI 성과 분석', '운영 자동화'];

const MEDIA = ['Meta', '네이버', 'Google', '카카오', '당근', 'TikTok'];

/**
 * 로그인·회원가입·비밀번호 찾기 화면이 함께 쓰는 틀입니다.
 * 콘텐츠 제작소(Studio) 로그인과 같은 다크 화면: 왼쪽 워드마크·소개 + 오른쪽 어두운 카드.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hx-login">
      <div className="hx-login-shell">
        <section className="hx-login-intro" aria-label="HOWTOM 유니버스 소개">
          <div className="hx-login-logo">HOWTOM <span>Universe</span></div>
          <div className="hx-login-badge"><i className="hx-login-dot" aria-hidden="true" />광고 성과 플랫폼</div>
          <div className="hx-login-hero">
            <h1>흩어진 광고 성과를<br /><em>한 화면에서 확인하세요</em></h1>
            <p>메타, 네이버, 구글, 카카오 광고 데이터를 매일 자동으로 모아 대시보드와 보고서, AI 분석까지 한 번에 보여드립니다.</p>
          </div>
          <div className="hx-login-chips">
            {FEATURES.map(name => <span key={name}>{name}</span>)}
          </div>
          <div className="hx-login-media">
            <span>연동 매체</span>
            <div>{MEDIA.map(name => <span key={name}>{name}</span>)}</div>
          </div>
        </section>
        <main className="hx-login-main">
          <div className="hx-login-card">
            <div className="hx-login-eyebrow">HOWTOM Universe · 광고 성과 플랫폼</div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
