import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ModalPortal } from '../../components/ModalPortal';

/** 유료(자동화) 메뉴 안내 문구. 서버 402 응답(AUTOMATION_PLAN_REQUIRED)과 같은 말입니다. */
export const PAID_PLAN_TITLE = '자동화 규칙을 사용하려면 유료 플랜 가입이 필요해요';
export const PAID_PLAN_BODY = 'AI 추천·조치와 자동화 메뉴는 유료 플랜에서 쓸 수 있어요. 담당 매니저에게 문의해 주세요.';

/** 잠긴 유료 메뉴를 눌렀을 때 뜨는 안내 창 */
export function PaidPlanModal({ menuLabel, onClose }: { menuLabel?: string; onClose: () => void }) {
  return (
    <ModalPortal onClose={onClose}>
      <div className="hx-paid-modal" role="dialog" aria-modal="true" aria-labelledby="hx-paid-modal-title">
        <span className="hx-paid-modal-icon" aria-hidden="true"><Lock size={22} /></span>
        {menuLabel && <small className="hx-paid-modal-menu">{menuLabel}</small>}
        <h3 id="hx-paid-modal-title">{PAID_PLAN_TITLE}</h3>
        <p>{PAID_PLAN_BODY}</p>
        <div className="action-row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn secondary" onClick={onClose}>닫기</button>
          <Link to="/my-plan" className="btn primary" onClick={onClose} autoFocus>구독 상품 보기</Link>
        </div>
      </div>
    </ModalPortal>
  );
}

/** 잠긴 유료 메뉴 화면에 주소로 바로 들어왔을 때 화면 대신 보여주는 안내 */
export function PaidPlanLockedPage() {
  return (
    <section className="card ops-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
      <Lock size={32} color="#4f45e4" />
      <h3 style={{ margin: '14px 0 6px' }}>{PAID_PLAN_TITLE}</h3>
      <p style={{ color: '#64748b', margin: 0 }}>{PAID_PLAN_BODY}</p>
      <Link to="/my-plan" className="btn primary" style={{ marginTop: 16, display: 'inline-flex' }}>구독 상품 보기</Link>
    </section>
  );
}
