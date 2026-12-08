import type { ReactNode } from 'react';
import { FileText, LayoutDashboard, LineChart, Zap } from 'lucide-react';
import { HowtomBrandMark } from '../layouts/Sidebar';

const FEATURES = [
  { icon: LayoutDashboard, title: '매체 통합 대시보드', body: '광고비, 전환, CPA, ROAS를 매체별로 나눠 매일 자동으로 집계합니다.' },
  { icon: FileText, title: '자동 보고서', body: '일간·월간 보고서와 다음달 제안서를 PDF로 바로 받아볼 수 있습니다.' },
  { icon: LineChart, title: 'AI 성과 분석', body: '잘되는 점, 점검이 필요한 점, 추천 조치를 매일 정리해 드립니다.' },
  { icon: Zap, title: '운영 자동화', body: '예약 작업과 알림으로 반복되는 확인 업무를 줄여 줍니다.' },
];

const MEDIA = ['Meta', '네이버', 'Google', '카카오', '당근', 'TikTok'];

/** 로그인·회원가입·비밀번호 찾기 화면이 함께 쓰는 틀: 왼쪽 기능 소개 + 오른쪽 폼 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hx-login">
      <section className="hx-login-intro" aria-label="HOWTOM 유니버스 소개">
        <HowtomBrandMark />
        <div className="hx-login-hero">
          <span className="hx-login-eyebrow">광고주 전용 성과 관리 플랫폼</span>
          <h1>흩어진 광고 성과를<br />한 화면에서 확인하세요</h1>
          <p>메타, 네이버, 구글, 카카오 광고 데이터를 매일 자동으로 모아 대시보드와 보고서, AI 분석까지 한 번에 보여드립니다.</p>
        </div>
        <ul className="hx-login-features">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <span className="hx-login-feature-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.8} /></span>
              <strong>{title}</strong>
              <span>{body}</span>
            </li>
          ))}
        </ul>
        <div className="hx-login-media">
          <span>연동 매체</span>
          <div>{MEDIA.map(name => <span key={name}>{name}</span>)}</div>
        </div>
      </section>
      <main className="hx-login-main">{children}</main>
    </div>
  );
}
