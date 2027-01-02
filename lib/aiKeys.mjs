/**
 * 광고주 AI 키 연결 - 광고주(또는 담당 직원이 광고주 대신)가 자기 ChatGPT(OpenAI)·Claude(Anthropic)
 * API 키를 넣으면, 그 광고주의 AI 분석·광고 문구·콘텐츠 생성이 그 키로 돌아갑니다.
 *
 * 이 파일은 DB·네트워크 없이 시험할 수 있는 순수 함수만 둡니다. 저장(암호화)·호출은 server.mjs가 합니다.
 *  - 키 원문은 브라우저로 절대 돌려보내지 않습니다. 화면에는 앞부분 + 끝 4자리(keyHint)만 보입니다.
 *  - 광고주 키로 부른 AI가 실패하면 회사 키로 몰래 바꿔 부르지 않습니다(회사가 비용을 대신 내지 않게).
 */

export const AI_KEY_PROVIDERS = ['openai', 'anthropic'];
export const AI_KEY_PROVIDER_LABEL = { openai: 'ChatGPT (OpenAI)', anthropic: 'Claude (Anthropic)' };
/** 키를 저장하기 전 시험 호출에 쓰는 아주 짧은 요청의 최대 출력 토큰 수. */
export const AI_KEY_TEST_MAX_TOKENS = 16;
export const AI_USAGE_DEFAULT_DAYS = 30;
export const AI_USAGE_MAX_DAYS = 180;

/** 광고주 키가 연결돼 있으면 그 키로 도는 기능(화면 이름). 그 밖의 AI 기능은 회사 키로 돕니다. */
export const AI_FEATURE_LABEL = {
  'ai-analysis': 'AI 심층 분석',
  'report-insights': '보고서 인사이트',
  'ad-copy': '광고 문구 생성',
  'content-ad': '광고 제작',
  'content-video-script': '영상 대본',
  'content-document': '문서 초안',
  'ai-schedule': 'AI 채팅 예약',
  'ai-off-recommend': 'AI OFF 추천',
  backlink: '백링크 글',
  'competitor-board': '경쟁사 광고 AI 정리',
  'ad-plan': '운영 기획안 초안',
  'ai-call': '기타 AI 호출',
};

export function normalizeAiProvider(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'chatgpt' || v === 'gpt') return 'openai';
  if (v === 'claude') return 'anthropic';
  return AI_KEY_PROVIDERS.includes(v) ? v : '';
}

/** 모델 이름은 영문·숫자·점·하이픈·밑줄·콜론만 받습니다(빈 값 = 기본 모델). */
export function normalizeAiModel(value) {
  const v = String(value ?? '').trim();
  return /^[A-Za-z0-9._:-]{1,80}$/.test(v) ? v : '';
}

/**
 * 키 모양만 먼저 봅니다(실제로 되는지는 시험 호출로 확인). 문제가 있으면 한국어 안내 문장을, 없으면 ''를 돌려줍니다.
 */
export function aiKeyFormatError(provider, key) {
  const k = String(key ?? '').trim();
  if (!k) return 'API 키를 입력해 주세요.';
  if (k.length > 400) return 'API 키가 너무 깁니다. 키만 정확히 붙여 넣어 주세요.';
  if (/\s/.test(k)) return 'API 키에 띄어쓰기나 줄바꿈이 들어 있어요. 키만 정확히 붙여 넣어 주세요.';
  if (provider === 'anthropic') {
    if (!k.startsWith('sk-ant-')) return 'Claude API 키는 보통 sk-ant- 로 시작해요. Claude 콘솔(console.anthropic.com)에서 만든 키인지 확인해 주세요.';
  } else if (provider === 'openai') {
    if (k.startsWith('sk-ant-')) return '이 키는 Claude(Anthropic) 키 같아요. AI 종류를 Claude로 바꿔 주세요.';
    if (!k.startsWith('sk-')) return 'ChatGPT API 키는 보통 sk- 로 시작해요. OpenAI 플랫폼(platform.openai.com)에서 만든 키인지 확인해 주세요.';
  } else {
    return 'AI 종류를 골라 주세요.';
  }
  if (k.length < 20) return 'API 키가 너무 짧아요. 끝까지 복사됐는지 확인해 주세요.';
  return '';
}

/** 화면에 보여줄 키 힌트: 앞 접두어 + 끝 4자리. 원문은 절대 내보내지 않습니다. */
export function aiKeyHint(key) {
  const k = String(key ?? '').trim();
  if (!k) return '';
  const prefix = k.startsWith('sk-ant-') ? 'sk-ant-' : k.startsWith('sk-proj-') ? 'sk-proj-' : k.startsWith('sk-') ? 'sk-' : '';
  return `${prefix}…${k.slice(-4)}`;
}

/**
 * 이번 AI 호출이 어느 광고주 것인지 정합니다. 못 정하면 null(회사 키 사용).
 *  1) 요청에 광고주 ID가 있고 볼 수 있는 광고주면 그 광고주
 *  2) 광고주 계정처럼 담당 광고주가 딱 1곳으로 정해진 사람이면 그 광고주
 *  3) 광고주 이름이 볼 수 있는 광고주 중 정확히 1곳과 같으면 그 광고주
 * @param {{ advertiserId?: string, advertiserName?: string, accessible: {id:string,name:string}[], scoped: boolean }} input
 *   accessible: 요청자가 볼 수 있는 광고주 목록, scoped: 요청자의 담당 광고주가 정해져 있는지(전체 담당이면 false)
 */
export function resolveAiAdvertiser({ advertiserId, advertiserName, accessible, scoped }) {
  const list = Array.isArray(accessible) ? accessible : [];
  const id = String(advertiserId ?? '').trim();
  if (id) {
    const hit = list.find(a => String(a.id) === id);
    if (hit) return String(hit.id);
  }
  if (scoped && list.length === 1) return String(list[0].id);
  const name = String(advertiserName ?? '').trim().toLowerCase();
  if (name) {
    const hits = list.filter(a => String(a.name ?? '').trim().toLowerCase() === name);
    if (hits.length === 1) return String(hits[0].id);
  }
  return null;
}

/** 공급사 응답에서 입력·출력 토큰 수를 꺼냅니다(없으면 null). */
export function aiUsageFromResponse(provider, data) {
  const u = data?.usage || {};
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : null);
  if (provider === 'openai') return { inputTokens: num(u.prompt_tokens), outputTokens: num(u.completion_tokens) };
  const input = [u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens].reduce((s, v) => (v != null && Number.isFinite(Number(v)) ? (s ?? 0) + Number(v) : s), null);
  return { inputTokens: num(input), outputTokens: num(u.output_tokens) };
}

/** 공급사 오류를 사람이 이해할 수 있는 한국어로 바꿉니다. */
export function aiKeyErrorMessage(provider, status, rawMessage) {
  const label = AI_KEY_PROVIDER_LABEL[provider] || 'AI';
  const raw = String(rawMessage ?? '').slice(0, 200);
  const lower = raw.toLowerCase();
  if (status === 401 || lower.includes('invalid x-api-key') || lower.includes('incorrect api key') || lower.includes('invalid api key')) {
    return `${label} 키가 맞지 않아요. 키를 다시 복사해 넣어 주세요.`;
  }
  if (status === 403) return `${label} 키에 이 기능을 쓸 권한이 없어요. 키의 권한(프로젝트·조직 설정)을 확인해 주세요.`;
  if (status === 404 || lower.includes('model_not_found') || (lower.includes('model') && lower.includes('not'))) {
    return `${label}에서 지정한 모델을 찾지 못했어요. 모델 이름을 비우면 기본 모델로 연결해요.`;
  }
  if (status === 429 || lower.includes('quota') || lower.includes('credit') || lower.includes('billing') || lower.includes('rate limit')) {
    return `${label} 계정의 사용 한도나 잔액이 부족해요. 결제·한도 설정을 확인해 주세요.`;
  }
  if (status >= 500) return `${label} 서버가 잠시 응답하지 않아요. 잠시 뒤 다시 시도해 주세요.`;
  if (!status && (lower.includes('fetch failed') || lower.includes('timeout') || lower.includes('aborted') || lower.includes('econn') || lower.includes('enotfound'))) {
    return `${label} 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.`;
  }
  return raw ? `${label} 호출 실패: ${raw}` : `${label} 호출에 실패했어요.`;
}

/** 사용량 조회 기간(일). */
export function normalizeUsageDays(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return AI_USAGE_DEFAULT_DAYS;
  return Math.min(n, AI_USAGE_MAX_DAYS);
}

/**
 * ai_call_logs 집계 행([{advertiser_id, key_source, provider, feature, calls, failures, input_tokens, output_tokens}])을
 * 광고주별 한 줄로 묶습니다. advertiser_id가 없는 행(여러 광고주·내부 작업)은 '광고주 지정 없음'으로 모읍니다.
 */
export function summarizeAiCalls(rows, advertiserNames = {}) {
  const byAdvertiser = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const key = r.advertiser_id ? String(r.advertiser_id) : '';
    if (!byAdvertiser.has(key)) {
      byAdvertiser.set(key, {
        advertiserId: key || null,
        advertiserName: key ? (advertiserNames[key] || '삭제된 광고주') : '광고주 지정 없음(회사 공통)',
        calls: 0, failures: 0, inputTokens: 0, outputTokens: 0,
        advertiserKeyCalls: 0, companyKeyCalls: 0, providers: [], features: [],
      });
    }
    const s = byAdvertiser.get(key);
    const calls = Number(r.calls) || 0;
    s.calls += calls;
    s.failures += Number(r.failures) || 0;
    s.inputTokens += Number(r.input_tokens) || 0;
    s.outputTokens += Number(r.output_tokens) || 0;
    if (r.key_source === 'advertiser') s.advertiserKeyCalls += calls; else s.companyKeyCalls += calls;
    if (r.provider && !s.providers.includes(r.provider)) s.providers.push(r.provider);
    const feature = AI_FEATURE_LABEL[r.feature] || r.feature || '기타';
    const existing = s.features.find(f => f.label === feature);
    if (existing) existing.calls += calls; else s.features.push({ label: feature, calls });
  }
  return [...byAdvertiser.values()]
    .map(s => ({ ...s, features: s.features.sort((a, b) => b.calls - a.calls) }))
    .sort((a, b) => (a.advertiserId ? 0 : 1) - (b.advertiserId ? 0 : 1) || b.calls - a.calls);
}
