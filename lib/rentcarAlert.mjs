// 하우투카 새 상담 알림. 유니버스가 1분마다 새 신청을 찾아 네이버웍스 대화방이나 웹 알림으로 보냅니다.
// 잠금 화면에도 보일 수 있어서 연락처는 넣지 않고 이름은 가운데를 가립니다.
// RENTCAR_ALERT: works(네이버웍스), push(웹 알림), both, off. 'off'가 아니면 사내 채팅 업무 알림방에도 보내요. 네이버웍스는 NAVERWORKS_RENTCAR_CHANNEL_ID가 있어야 보냅니다.
export const RENTCAR_ALERT_DEFAULT = 'both';

export function rentcarAlertMode(env = process.env) {
  const v = String(env.RENTCAR_ALERT || RENTCAR_ALERT_DEFAULT).trim().toLowerCase();
  // 사내 채팅 업무 알림방은 'off'가 아니면 늘 보내요(사내 채팅이 꺼져 있으면 채팅 쪽에서 아무것도 안 해요).
  return { works: v === 'works' || v === 'both', push: v === 'push' || v === 'both', chat: v !== 'off' };
}

/** 홍길동 → 홍*동, 김수 → 김* */
export const maskName = name => {
  const s = [...String(name || '').trim()];
  if (!s.length) return '이름 없음';
  if (s.length === 1) return s[0];
  if (s.length === 2) return `${s[0]}*`;
  return `${s[0]}${'*'.repeat(s.length - 2)}${s.at(-1)}`;
};

const MEDIA = { naver: '네이버', meta: '메타', google: '구글', tiktok: '틱톡', kakao: '카카오', daangn: '당근', direct: '직접 방문', referral: '소개', etc: '기타' };
const ENTRY = { ai: 'AI 상담', quote: '견적 화면', check: '견적서 점검', finder: '첫 화면 추천' };

/** 알림 한 건 { title, body, url } */
export function rentcarAlert(lead, appUrl = 'https://app.howtom.co.kr') {
  const base = String(appUrl || 'https://app.howtom.co.kr').replace(/\/+$/, '');
  const car = [lead.car, lead.trim].filter(Boolean).join(' ').trim() || '차종 상담';
  const m = String(lead.media || ''); const media = MEDIA[m] || (m.endsWith('_organic') ? `${MEDIA[m.slice(0, -8)] || m.slice(0, -8)} 검색` : m === 'search' ? '검색' : m);
  const body = [car, lead.entry && ENTRY[lead.entry], media && `유입 ${media}`, lead.duplicate ? '최근에 신청한 번호' : ''].filter(Boolean).join(' · ');
  return { title: `하우투카 새 상담 · ${maskName(lead.name)}`, body, url: `${base}/howtocar/leads` };
}

export const rentcarAlertText = a => [`[하우투카] ${a.title.replace(/^하우투카 /, '')}`, a.body, a.url].filter(Boolean).join('\n');
