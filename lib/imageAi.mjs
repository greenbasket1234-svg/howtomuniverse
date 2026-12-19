// 이미지 제작 화면(AI 이미지 생성)에 쓰는 순수 함수들.
// 기본 연결은 Cloudflare Workers AI의 FLUX.1 [schnell] 모델입니다.
// - 무료 계정은 하루 10,000 뉴런까지 무료이고, 1024x1024 한 장(4스텝)이 약 58 뉴런이라 하루 약 170장입니다.
// - 무료 한도는 매일 00:00 UTC(한국 시간 오전 9시)에 다시 채워집니다.
// - 이 모델은 1024x1024 정사각형만 만들고, 한국어 문장은 잘 못 알아들어서
//   입력한 한국어는 같은 Cloudflare 계정의 번역 모델(m2m100)로 영어로 바꿔서 보냅니다.

export const CLOUDFLARE_FLUX_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const CLOUDFLARE_TRANSLATE_MODEL = '@cf/meta/m2m100-1.2b';
export const FLUX_STEPS = 4;
export const FLUX_PROMPT_MAX = 2048;

/** 환경변수에서 Cloudflare 설정을 꺼냅니다. 둘 다 있어야 연결된 것으로 봅니다. */
export function cloudflareImageConfig(env = {}) {
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const token = String(env.CLOUDFLARE_AI_TOKEN || env.CLOUDFLARE_API_TOKEN || '').trim();
  return { accountId, token, configured: Boolean(accountId && token) };
}

/**
 * 어떤 연결로 이미지를 만들지 정합니다.
 * - Cloudflare 값이 있으면 Cloudflare(무료)가 우선입니다.
 * - 'custom'은 IMAGE_AI_API_URL이 있을 때만.
 * - 'openai'(유료)는 IMAGE_AI_MODEL을 직접 적은 경우에만 씁니다.
 *   (dall-e-3가 내려간 뒤로 모델을 비워 두면 항상 실패하므로, 비어 있으면 연결 안 됨으로 봅니다.)
 */
export function resolveImageProvider(env = {}) {
  if (cloudflareImageConfig(env).configured) return 'cloudflare';
  const provider = String(env.IMAGE_AI_PROVIDER || '').trim().toLowerCase();
  if (provider === 'custom' && String(env.IMAGE_AI_API_URL || '').trim()) return 'custom';
  if (provider === 'openai' && String(env.IMAGE_AI_API_KEY || '').trim() && String(env.IMAGE_AI_MODEL || '').trim()) return 'openai';
  return null;
}

export const IMAGE_NOT_CONNECTED_MESSAGE = '무료 이미지 연결(Cloudflare)이 아직 설정되지 않았어요. Railway에 CLOUDFLARE_ACCOUNT_ID와 CLOUDFLARE_AI_TOKEN을 넣어 주세요.';

const VISUAL_TYPE_EN = {
  '제품 단독컷': 'clean product-only commercial photo',
  '모델 착용컷': 'commercial photo of a model using or wearing the product',
  '라이프스타일': 'lifestyle advertising photo in a natural everyday scene',
  '비교·후기형': 'review-style advertising image with a before/after or comparison feel',
  '인포그래픽': 'simple infographic-style advertising visual',
  '일러스트': 'flat illustration advertising visual',
};

const RATIO_HINT_EN = {
  '9:16': 'vertical composition with the subject centered so it can be cropped to 9:16',
  '16:9': 'wide composition with the subject centered so it can be cropped to 16:9',
};

/** 한글이 들어 있는지 */
export function hasKorean(text) {
  return /[\u3131-\u318E\uAC00-\uD7A3]/.test(String(text ?? ''));
}

/**
 * 기획값을 FLUX용 영어 프롬프트로 만듭니다.
 * translated: { subject, background, extraPrompt } 번역 결과(없으면 원문 사용).
 * 메인 문구는 FLUX가 한글 글자를 못 그려서 영문/숫자일 때만 넣습니다.
 */
export function buildFluxPrompt(plan = {}, translated = {}) {
  const pick = (key) => String(translated[key] || plan[key] || '').trim();
  const parts = [];
  parts.push(VISUAL_TYPE_EN[plan.visualType] || (plan.visualType ? String(plan.visualType) : 'high quality advertising photo'));
  const subject = pick('subject');
  if (subject) parts.push(`main subject: ${subject}`);
  const background = pick('background');
  if (background) parts.push(`background: ${background}`);
  if (RATIO_HINT_EN[plan.ratio]) parts.push(RATIO_HINT_EN[plan.ratio]);
  const mainText = String(plan.mainText || '').trim();
  if (mainText && !hasKorean(mainText)) parts.push(`with the text "${mainText}" clearly visible`);
  else parts.push('no text, no letters, no watermark');
  parts.push('professional lighting, sharp focus, high detail');
  const extra = pick('extraPrompt');
  let prompt = parts.join(', ');
  if (extra) prompt += `. ${extra}`;
  return prompt.slice(0, FLUX_PROMPT_MAX);
}

/** Cloudflare 오류를 한국어 안내로 바꿉니다. */
export function cloudflareErrorMessage(status, data) {
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  const text = errors.map(e => `${e?.code ?? ''} ${e?.message ?? ''}`).join(' ').toLowerCase();
  if (status === 429 || text.includes('neuron') || text.includes('allocation') || text.includes('4006')) {
    return '오늘 무료 이미지 사용량(하루 약 170장)을 다 썼어요. 한국 시간 오전 9시에 다시 쓸 수 있어요.';
  }
  if (status === 401 || status === 403 || text.includes('authentication') || text.includes('unauthorized')) {
    return 'Cloudflare 연결 정보가 맞지 않아요. 계정 ID와 Workers AI 권한이 있는 API 토큰을 확인해 주세요.';
  }
  if (text.includes('nsfw') || text.includes('safety') || text.includes('flagged')) {
    return '요청 내용이 이미지 안전 기준에 걸렸어요. 표현을 바꿔서 다시 시도해 주세요.';
  }
  return `이미지를 만들지 못했어요(Cloudflare 오류 ${status || '연결 실패'}). 잠시 뒤 다시 시도해 주세요.`;
}

async function runCloudflare(fetchImpl, config, model, payload) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/ai/run/${model}`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    const err = new Error('Cloudflare 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    err.status = 502;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    const err = new Error(cloudflareErrorMessage(res.status, data));
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  return data?.result ?? {};
}

/** 한국어 한 줄을 영어로. 실패하면 null(원문을 그대로 씀). */
export async function translateKoToEn(fetchImpl, config, text) {
  const s = String(text ?? '').trim();
  if (!s || !hasKorean(s)) return null;
  try {
    const result = await runCloudflare(fetchImpl, config, CLOUDFLARE_TRANSLATE_MODEL, { text: s, source_lang: 'ko', target_lang: 'en' });
    const out = String(result?.translated_text ?? '').trim();
    return out || null;
  } catch {
    return null;
  }
}

/**
 * Cloudflare FLUX로 이미지 한 장을 만듭니다.
 * 반환: { images: [{ url: null, base64, mimeType, revisedPrompt }], prompt }
 */
export async function generateCloudflareImage(plan, config, fetchImpl = fetch) {
  if (!config?.configured) {
    const err = new Error(IMAGE_NOT_CONNECTED_MESSAGE);
    err.status = 400;
    throw err;
  }
  const [subject, background, extraPrompt] = await Promise.all([
    translateKoToEn(fetchImpl, config, plan.subject),
    translateKoToEn(fetchImpl, config, plan.background),
    translateKoToEn(fetchImpl, config, plan.extraPrompt),
  ]);
  const prompt = buildFluxPrompt(plan, { subject, background, extraPrompt });
  const result = await runCloudflare(fetchImpl, config, CLOUDFLARE_FLUX_MODEL, { prompt, steps: FLUX_STEPS });
  const base64 = typeof result?.image === 'string' ? result.image : '';
  if (!base64) {
    const err = new Error('AI가 이미지를 돌려주지 않았어요. 다시 시도해 주세요.');
    err.status = 502;
    throw err;
  }
  return { images: [{ url: null, base64, mimeType: 'image/jpeg', revisedPrompt: prompt }], prompt };
}
