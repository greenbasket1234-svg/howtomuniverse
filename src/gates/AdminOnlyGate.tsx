import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isFullScopeStaff } from '../utils/staffAccess';
import { useParams } from 'react-router-dom';
import { isAdminOnlyPath } from '../data/universeMenu';

// Sidebar에서는 관리자 메뉴를 이미 숨기고 있지만(레이아웃 차원), 그동안 /admin 라우트
// 자체에는 진입을 막는 장치가 없어서 non-admin 사용자가 주소를 직접 입력하면 화면이
// 그대로 열렸습니다. 진짜 접근 통제는 서버가 해야 하지만, 프론트엔드 단계에서도 최소한의
// UI 가드는 있는 게 맞아서 라우트 단위로 막습니다.
export function AdminOnlyGate({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

/** 관리자와 회사 직원(전체 광고주를 담당하는 내부 계정)만 여는 화면입니다. 서버도 권한을 다시 확인합니다. */
export function StaffOnlyGate({ children }: { children: ReactNode }) {
  const { isAdmin, user } = useAuth();
  if (!isAdmin && !isFullScopeStaff(user)) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

/** /admin/:sectionKey 화면: 관리자는 모두, 회사 직원은 직원에게 연 화면(구독 상품·결제 내역)만 엽니다. */
export function AdminSectionGate({ children }: { children: ReactNode }) {
  const { isAdmin, user } = useAuth();
  const { sectionKey } = useParams<{ sectionKey: string }>();
  if (isAdmin) return <>{children}</>;
  if (isFullScopeStaff(user) && !isAdminOnlyPath(`/admin/${sectionKey ?? ''}`)) return <>{children}</>;
  return <Navigate to="/home" replace />;
}
