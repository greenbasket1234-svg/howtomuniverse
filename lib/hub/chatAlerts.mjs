// 사이트 알림을 사내 채팅 '업무 알림방'으로 보낼 때 쓰는 글(2026-12-28).
// 네이버웍스 알림과 같은 내용을 쓰되, 주소는 사이트 안 주소만 넣어 채팅의 '자세히 보기' 버튼이 그 항목을 열어요.
import { REQUEST_KIND_LABEL } from '../adRequests.mjs';

const REQUEST_PATHS = { new: 'new', change: 'change', commission: 'commission', funds: 'funds', tax: 'tax' };
const COMPANY = { howtom: '하우투엠', greenbasket: '그린바스켓', etc: '기타' };
const won = n => (Number(n) > 0 ? `${Number(n).toLocaleString('ko-KR')}원` : '');
const openParam = id => (id ? `?open=${encodeURIComponent(String(id))}` : '');

/** 새 업무요청(세금계산서 포함) */
export function requestChatAlert(item, actorName) {
  const path = REQUEST_PATHS[item?.kind] || '';
  const kind = REQUEST_KIND_LABEL[item?.kind];
  return {
    title: `새 업무요청${kind ? ` · ${kind}` : ''} · ${item?.title || ''}`.trim(),
    lines: [actorName ? `올린 사람: ${actorName}` : ''],
    link: `/work/requests${path ? `/${path}` : ''}${openParam(item?.id)}`,
  };
}

/** 새 지출요청 */
export function expenseChatAlert(item, actorName) {
  return {
    title: ['새 지출요청', COMPANY[item?.company] || '', item?.title || '', won(item?.amount)].filter(Boolean).join(' · '),
    lines: [item?.dueOn ? `지급일: ${item.dueOn}` : '', actorName ? `올린 사람: ${actorName}` : ''],
    link: `/work/expenses${openParam(item?.id)}`,
  };
}

/** 지출요청 처리 결과(완료·반려): 신청한 사람에게만 */
export function expenseResultChatAlert(ex, status, note) {
  const done = status === 'done';
  return {
    title: `지출요청 ${done ? '완료' : '반려'} · ${ex?.title || ''}`.trim(),
    lines: [note ? `${done ? '메모' : '반려 사유'}: ${note}` : ''],
    link: `/work/expenses${openParam(ex?.id)}`,
  };
}

const LEAVE_KIND = { full: '연차', am: '오전 반차', pm: '오후 반차' };
/** 새 연차 요청(경영지원방으로 가요) */
export function leaveChatAlert(item, userName) {
  const range = `${item?.startOn || ''}${item?.endOn && item.endOn !== item.startOn ? ` ~ ${item.endOn}` : ''}`;
  return {
    title: `${LEAVE_KIND[item?.kind] || '연차'} 요청 · ${userName || ''}`.trim(),
    lines: [[range, item?.days ? `${item.days}일` : ''].filter(Boolean).join(' · '), item?.reason ? `사유: ${item.reason}` : ''],
    link: `/work/attendance/leave${item?.id ? `?open=${encodeURIComponent(String(item.id))}` : ''}`,
  };
}

/** 하우투카 새 상담(rentcarAlert 결과를 그대로 받아요. 연락처는 없고 이름은 가려져 있어요) */
export function rentcarChatAlert(alert) {
  return { title: alert?.title || '하우투카 새 상담', lines: [alert?.body || ''], link: '/howtocar/leads' };
}
