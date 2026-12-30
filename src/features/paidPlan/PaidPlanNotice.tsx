import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ModalPortal } from '../../components/ModalPortal';

/** 유료(자동화) 메뉴 안내 문구. 서버 402 응답(AUTOMATION_PLAN_REQUIRED)과 같은 말입니다. */
export const PAID_PLAN_TITLE = '자동화 규칙을 사용하려면 유료 플랜 가입이 필요해요';
export const PAID_PLAN_BODY = 'AI 광고 관리의 오늘의 조치·AI 예약 비서·예산 추천·순위 입찰과 자동화 규칙은 유료 플랜에서 쓸 수 있어요. 담당 매니저에게 문의해 주세요.';

/** 대시보드·캠페인 관리 안에서 AI 기능(조치 실행, 예약, AI 예약 비서)을 눌렀을 때 뜨는 안내(2026-12-30). */
export const AI_PRO_NOTICE = {
  title: 'AI 광고 관리(PRO)에서 쓸 수 있어요',
  body: 'AI가 찾은 점검 후보를 바로 조치하고, 켜기·끄기와 예산 변경을 예약해 자동으로 실행해요. 구독 상품을 확인하거나 담당 매니저에게 문의해 주세요.',
};

/** DB 데이터(메타 잠재고객) 잠금 안내. 서버 응답(PORTAL_LEADS_PLAN_REQUIRED)과 뜻을 맞춥니다. */
export const LEADS_PLAN_NOTICE = {
  title: '잠재고객 양식 자동 연동은 구독해야 쓸 수 있어요',
  body: '고객 DB(메타 잠재고객) 메뉴는 유니버스(AI 자동화) 플랜을 구독하면 열려요. 구독 상품을 확인하거나 담당 매니저에게 문의해 주세요.',
};

/** 부정클릭차단 잠금 안내. 서버 응답(CLICK_GUARD_PLAN_REQUIRED)과 뜻을 맞춥니다. */
export const CLICK_GUARD_PLAN_NOTICE = {
  title: '부정클릭차단은 구독해야 쓸 수 있어요',
  body: "구독 상품 '부정클릭차단'(월 10,000원)을 신청하면 네이버·구글 광고의 의심 IP를 자동으로 차단해요. 지금 쓰는 구독과 함께 쓸 수 있어요.",
};

/** 잠긴 유료 메뉴를 눌렀을 때 뜨는 안내 창 */
export function PaidPlanModal({ menuLabel, title = PAID_PLAN_TITLE, body = PAID_PLAN_BODY, onClose }: { menuLabel?: string; title?: string; body?: string; onClose: () => void }) {
  return (
    <ModalPortal onClose={onClose}>
      <div className="hx-paid-modal" role="dialog" aria-modal="true" aria-labelledby="hx-paid-modal-title">
        <span className="hx-paid-modal-icon" aria-hidden="true"><Lock size={22} /></span>
        {menuLabel && <small className="hx-paid-modal-menu">{menuLabel}</small>}
        <h3 id="hx-paid-modal-title">{title}</h3>
        <p>{body}</p>
        <div className="action-row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn secondary" onClick={onClose}>닫기</button>
          <Link to="/my-plan" className="btn primary" onClick={onClose} autoFocus>구독 상품 보기</Link>
        </div>
      </div>
    </ModalPortal>
  );
}

/** 잠긴 유료 메뉴 화면에 주소로 바로 들어왔을 때 화면 대신 보여주는 안내 */
export function PaidPlanLockedPage({ title = PAID_PLAN_TITLE, body = PAID_PLAN_BODY }: { title?: string; body?: string } = {}) {
  return (
    <section className="card ops-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
      <Lock size={32} color="#4f45e4" />
      <h3 style={{ margin: '14px 0 6px' }}>{title}</h3>
      <p style={{ color: '#64748b', margin: 0 }}>{body}</p>
      <Link to="/my-plan" className="btn primary" style={{ marginTop: 16, display: 'inline-flex' }}>구독 상품 보기</Link>
    </section>
  );
}
