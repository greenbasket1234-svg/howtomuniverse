/**
 * howtoPlayInquiries.mjs – HOWTO PLAY(play.howtom.co.kr) 문의를 유니버스에서 보는 화면용 순수 함수
 *
 * HOWTO PLAY는 저장소와 DB가 따로 있습니다(greenbasket1234-svg/howto-play). 문의를 유니버스로 복사하지 않고
 * HOWTO_PLAY_DATABASE_URL로 그 DB를 직접 읽고, 처리 상태와 메모만 바꿉니다.
 * 표 이름과 처리 상태 값은 howto-play의 db/schema.sql, lib/options.ts와 같아야 합니다.
 */
const labels = list => list.map(([value, label]) => ({ value, label }));

export const HOWTO_PLAY_KINDS = {
  lesson: {
    label: '레슨 문의', table: 'inquiries', touch: ', updated_at = now()',
    select: 'SELECT t.*, c.display_name AS coach_name FROM inquiries t LEFT JOIN coaches c ON c.id = t.coach_id',
    statuses: labels([['new', '신규'], ['contacting', '보호자 연락 중'], ['sent_to_coach', '코치 전달'], ['trial', '체험 레슨'], ['enrolled', '정규 등록'], ['closed', '종료']]),
  },
  coach: {
    label: '코치 등록 신청', table: 'coach_applications', touch: '',
    select: 'SELECT t.* FROM coach_applications t',
    statuses: labels([['new', '신규'], ['call_scheduled', '통화 예정'], ['docs_check', '서류 확인 중'], ['paid', '결제 완료'], ['rejected', '보류·거절'], ['closed', '종료']]),
  },
  marketing: {
    label: '홍보·제휴 문의', table: 'marketing_leads', touch: '',
    select: 'SELECT t.* FROM marketing_leads t',
    statuses: labels([['new', '신규'], ['consulting', '상담 중'], ['quoted', '견적 발송'], ['won', '계약'], ['lost', '종료']]),
  },
};

const MARKETING_TYPES = { coach_promo: '코치 홍보', team_recruit: '팀·클럽 회원 모집 홍보', player_highlight: '선수 하이라이트 영상', brand: '브랜드 협업·제휴' };

export const howtoPlayKind = key => (Object.hasOwn(HOWTO_PLAY_KINDS, key) ? HOWTO_PLAY_KINDS[key] : null);

const line = (label, value) => {
  const text = Array.isArray(value) ? value.join(', ') : String(value ?? '').trim();
  return text ? [{ label, value: text }] : [];
};

function detailsOf(kind, r) {
  if (kind === 'lesson') return [
    ...line('코치', r.coach_name || '추천 요청'), ...line('학년', r.child_grade), ...line('목표', r.goal), ...line('지역', r.region),
    ...line('일정', r.schedule), ...line('형태', r.lesson_type), ...line('예산', r.budget), ...line('경험', r.experience),
  ];
  if (kind === 'coach') return [
    ...line('지역', r.regions), ...line('대상', r.age_groups), ...line('형태', r.lesson_types), ...line('경력', r.career),
    ...line('자격', r.licenses), ...line('채널', r.channel_url),
  ];
  return [
    ...line('유형', MARKETING_TYPES[r.lead_type] || r.lead_type), ...line('소속', r.org_name), ...line('서비스', r.services),
    ...line('지역', r.region), ...line('시기', r.timing), ...line('예산', r.budget),
    ...(r.minor_included ? line('확인', '미성년자 촬영 포함, 보호자 동의서 필요') : []),
  ];
}

/** 화면에 보내는 문의 한 건. 세 종류를 같은 모양으로 맞춥니다. */
export function howtoPlayView(kind, r) {
  return {
    id: String(r.id), createdAt: r.created_at,
    name: r.guardian_name || r.contact_name || r.name || '', phone: r.guardian_phone || r.phone || '',
    email: r.email || null, contactPref: r.contact_pref || null,
    details: detailsOf(kind, r), message: r.message || null,
    source: r.utm_source || (r.ref_code ? `코치 공유 ${r.ref_code}` : r.referrer) || '직접 방문', campaign: r.utm_campaign || null,
    status: r.status, memo: r.admin_note || null,
  };
}

/** 처리 상태·메모 변경 검사. 보낸 칸만 바꿉니다. */
export function planHowtoPlayUpdate(kindKey, body) {
  const kind = howtoPlayKind(kindKey);
  if (!kind) return { error: '알 수 없는 문의 종류예요.' };
  const { status, memo } = body && typeof body === 'object' ? body : {};
  if (status === undefined && memo === undefined) return { error: '바꿀 내용이 없어요.' };
  if (status !== undefined && !kind.statuses.some(s => s.value === status)) return { error: '알 수 없는 처리 상태예요.' };
  if (memo !== undefined && typeof memo !== 'string') return { error: '메모를 확인해 주세요.' };
  return { value: { status: status ?? null, setMemo: memo !== undefined, memo: memo === undefined ? null : memo.trim().slice(0, 2000) || null } };
}
