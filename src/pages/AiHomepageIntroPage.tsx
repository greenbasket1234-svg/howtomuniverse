import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Check, MessageCircle, MonitorSmartphone, PencilRuler, ServerCog } from 'lucide-react';
import { ModalPortal } from '../components/ModalPortal';
import { useAuth } from '../context/AuthContext';
import { useAdvertisers } from '../hooks/useAdvertisers';
import { singleAdvertiserIdOf } from '../hooks/useOwnAdvertiser';
import { apiFetch } from '../hooks/useApi';
import '../styles/ai-homepage.css';

/**
 * 플러스 서비스 > AI 생성형 홈페이지 만들기
 * 제작 서비스를 소개하고(견적서처럼 구분·작업 내용, 금액은 상담 때 안내) 매니저에게 문의를 남기는 화면입니다. 여기서 홈페이지가 만들어지지는 않습니다.
 * 문의는 설정 > 홈페이지 문의에 쌓이고 담당 매니저에게 알림이 갑니다(/api/service-inquiries).
 */

const FEATURES = [
  { icon: PencilRuler, title: '업종에 맞춘 기획과 디자인', body: 'AI로 시안과 문구 초안을 빠르게 만들고, 담당자가 브랜드에 맞게 다듬어요.' },
  { icon: Bot, title: 'AI와 검색이 읽는 글', body: '이미지 속 소개를 글로 옮기고, 자주 묻는 질문과 업체 정보를 검색·AI가 읽기 쉬운 형식으로 넣어요.' },
  { icon: MonitorSmartphone, title: '휴대폰에서도 편한 화면', body: 'PC와 휴대폰 크기에 맞춰 바뀌고, 상담 신청까지 짧게 이어져요.' },
  { icon: ServerCog, title: '공개한 뒤 관리까지', body: '백업, 장애 알림, 보안 인증서 만기를 챙기고 문의 현황을 볼 화면도 붙일 수 있어요.' },
];

const SCOPE = [
  { name: '홈페이지 제작', work: '반응형 디자인과 제작(메인·서비스·문의 등), 상담 신청 폼, 약관·개인정보처리방침 페이지, 검색·AI 노출용 글' },
  { name: '문의 관리 화면', work: '채널·상태별 문의 현황 대시보드, 휴대폰에서 보는 담당자 화면' },
  { name: '서버·보안 정비', work: '정기 백업, 테스트 서버 분리, 장애 알림, 관리자 로그인 보호, 도메인·보안 인증서 만기 관리' },
];

const STEPS = [
  { title: '문의 남기기', body: '연락처와 원하는 점만 적어요.' },
  { title: '매니저 상담', body: '업종, 필요한 화면, 지금 홈페이지를 함께 살펴봐요.' },
  { title: '견적 확정', body: '범위를 정하고 금액과 일정을 확정해요.' },
  { title: '제작과 확인', body: '시안을 보고 고칠 곳을 말해 주세요.' },
  { title: '공개', body: '주소를 연결하고 문의가 잘 들어오는지 확인해요.' },
];

function InquiryModal({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { user } = useAuth();
  const ownId = singleAdvertiserIdOf(user);
  const [advertisers] = useAdvertisers();
  const [advertiserId, setAdvertiserId] = useState(ownId ?? '');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await apiFetch<{ ok: true }>('/service-inquiries', { method: 'POST', body: JSON.stringify({ service: 'ai-homepage', advertiserId, phone, message }) });
      onSent();
    } catch (err) { setError(err instanceof Error ? err.message : '문의를 보내지 못했어요.'); setBusy(false); }
  };

  return (
    <ModalPortal onClose={() => !busy && onClose()}>
      <form className="aihp-modal" role="dialog" aria-modal="true" aria-labelledby="aihp-modal-title" onSubmit={submit}>
        <h3 id="aihp-modal-title">매니저에게 문의</h3>
        <p>연락처를 남기면 담당 매니저가 확인하고 연락드려요.</p>
        {!ownId && (
          <label>광고주
            <select required value={advertiserId} onChange={e => setAdvertiserId(e.target.value)}>
              <option value="">어느 광고주의 문의인지 골라 주세요</option>
              {[...advertisers].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
            </select>
          </label>
        )}
        <label>연락받을 전화번호
          <input required type="tel" autoComplete="tel" maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} placeholder="010-0000-0000" />
        </label>
        <label>원하는 점 (선택)
          <textarea rows={4} maxLength={2000} value={message} onChange={e => setMessage(e.target.value)} placeholder="예: 지금 홈페이지를 새로 만들고 싶어요. 상담 신청이 휴대폰에서 잘 되면 좋겠어요." />
        </label>
        {error && <div className="aihp-error" role="alert">{error}</div>}
        <div className="aihp-modal-actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>닫기</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? '보내는 중...' : '문의 보내기'}</button>
        </div>
      </form>
    </ModalPortal>
  );
}

export function AiHomepageIntroPage() {
  const { user, hasPermission } = useAuth();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const canSeeInbox = Boolean(user && !user.isAdvertiserAccount && hasPermission('settings.manage'));
  const askButton = (
    <button type="button" className="btn primary aihp-ask" disabled={sent} onClick={() => setOpen(true)}>
      {sent ? <><Check size={17} aria-hidden="true" /> 문의를 보냈어요</> : <><MessageCircle size={17} aria-hidden="true" /> 매니저에게 문의</>}
    </button>
  );

  return (
    <div className="aihp">
      <section className="aihp-hero">
        <div>
          <h1>AI 생성형 홈페이지 만들기</h1>
          <p>AI로 기획과 제작 시간을 줄이고, 손님과 AI 검색이 모두 읽기 쉬운 홈페이지를 하우투엠이 만들어 드려요.</p>
          {askButton}
        </div>
      </section>

      <section className="aihp-features">
        {FEATURES.map(f => (
          <article key={f.title} className="card"><f.icon size={22} aria-hidden="true" /><h3>{f.title}</h3><p>{f.body}</p></article>
        ))}
      </section>

      <section className="card aihp-panel">
        <h2>이런 작업을 해 드려요</h2>
        <p>필요한 항목만 고를 수 있어요. 금액은 상담 때 안내해 드려요.</p>
        <div data-no-universal-filter data-no-mobile-cards>
          <table className="aihp-table">
            <thead><tr><th>구분</th><th>작업 내용</th></tr></thead>
            <tbody>
              {SCOPE.map(q => (
                <tr key={q.name}><th scope="row">{q.name}</th><td>{q.work}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="aihp-notes">
          <li>금액과 일정은 상담에서 범위를 정한 뒤 확정해요.</li>
          <li>호스팅, 도메인, 문자 발송 같은 외부 비용은 실비로 따로 들어요.</li>
          <li>문의 자동 분류, 광고 성과와 문의를 함께 보는 리포트, 월 유지보수는 따로 상의해요.</li>
        </ul>
      </section>

      <section className="card aihp-panel">
        <h2>이렇게 진행돼요</h2>
        <ol className="aihp-steps">{STEPS.map((s, i) => <li key={s.title}><b>{i + 1}</b><strong>{s.title}</strong><span>{s.body}</span></li>)}</ol>
      </section>

      <section className="card aihp-cta">
        <div><h2>우리 회사 홈페이지도 만들어 볼까요?</h2><p>구축은 담당 매니저와 상담한 뒤 시작해요.</p></div>
        <div className="aihp-cta-actions">
          {canSeeInbox && <Link to="/settings/inquiries" className="btn secondary">들어온 문의 보기</Link>}
          {askButton}
        </div>
      </section>

      {open && <InquiryModal onClose={() => setOpen(false)} onSent={() => { setOpen(false); setSent(true); }} />}
    </div>
  );
}
